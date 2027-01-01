import { useMemo, useState, useLayoutEffect, useRef } from 'react'
import type { SourceExcerpt } from '../../types/api'
import { Reader } from '../SourceTools'
import type { Session } from '../engine/types'
import type { Evidence } from '../engine/types'

import { highlight } from './highlight'

// A line-based redaction could leak multiline defaults and nearby literals.
// In protected mode render only validated metadata, never raw source text.
export function SourcePreview({
  session,
  excerpt,
  wrap,
  language,
  line,
  evidence,
}: {
  session: Session
  wrap: boolean
  language: string
  excerpt: SourceExcerpt
  line?: number
  evidence: Evidence
}) {
  const pane = useRef<HTMLPreElement>(null)
  const [continuous, read] = useState(false)
  const [raw, show] = useState(false)
  const reads = useMemo(() => {
    const map = new Map<number, string[]>()
    for (const f of evidence.findings) {
      if (f.kind !== 'variable' || f.path !== excerpt.path || !f.line) continue
      const names = map.get(f.line) ?? []
      names.push(f.label)
      map.set(f.line, names)
    }
    return map
  }, [excerpt.path, evidence])
  const protect = reads.size > 0 || evidence.limited
  const hidden = protect && !raw
  useLayoutEffect(() => {
    const box = pane.current
    const focus = box?.querySelector<HTMLElement>('.focus')
    if (!box) return
    box.scrollTop = focus ? Math.max(0, focus.offsetTop - box.clientHeight / 3) : 0
  }, [excerpt, line, wrap, hidden])
  const lines = hidden
    ? Array.from({ length: excerpt.line_end - excerpt.line_start + 1 }, (_, i) => {
        const names = reads.get(excerpt.line_start + i)
        return names ? 'Environment read · ' + names.join(', ') : '…'
      })
    : excerpt.content.split('\n')
  return (
    <>
      {protect && (
        <div className="env-protect">
          <p>
            {hidden
              ? 'Protected preview shows environment names only. Original source may contain private values.'
              : 'Original local source is visible.'}
          </p>
          <button
            aria-pressed={raw}
            onClick={() => {
              read(false)
              show(!raw)
            }}
          >
            {hidden ? 'Show original source' : 'Hide original source'}
          </button>
        </div>
      )}
      {!hidden && (
        <button
          className="reader-toggle"
          aria-pressed={continuous}
          onClick={() => read(!continuous)}
        >
          {continuous ? 'Back to excerpt' : 'Continuous view'}
        </button>
      )}
      {continuous && !hidden ? (
        <Reader session={session} path={excerpt.path} language={language} line={line ?? 1} />
      ) : (
        <pre
          ref={pane}
          className={wrap ? 'source-code wrapped' : 'source-code'}
          tabIndex={0}
          aria-label="Source excerpt"
        >
          {lines.map((text, i) => {
            const n = excerpt.line_start + i
            return (
              <span className={line === n ? 'focus' : ''} key={n}>
                <b>{n}</b>
                <code>
                  {hidden ? text : highlight(text, language.toLowerCase() === 'python')}
                  {'\n'}
                </code>
              </span>
            )
          })}
        </pre>
      )}
    </>
  )
}
