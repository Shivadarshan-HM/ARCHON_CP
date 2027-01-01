import { Tools } from '../productivity/Tools'
import { Feedback } from '../Feedback'
import { useRef, useState, useEffect } from 'react'
import {
  Download,
  X,
  Copy,
  Archive,
  Save,
  ChevronRight,
  ShieldCheck,
  FileText,
  Check,
} from 'lucide-react'
import { zipSync, strToU8 } from '../../../../phase1/node_modules/fflate/esm/browser.js'
import { ArchiveModel, ImportPreview } from './ExportVisuals'
import { documents } from './documents'
import type { BrowserSnapshot, Session } from '../engine/types'
import type { symbolGraph } from '../symbols/model'
function download(name: string, content: Blob) {
  const url = URL.createObjectURL(content)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
// Only style the headings, bullets and code spans emitted by documents().
// Repository text is always rendered as text, never as HTML.
function ReadingView({ markdown }: { markdown: string }) {
  return markdown.split(/(?<=\n)/).map((line, index) => {
    const prefix = line.match(/^(##? |- )/)?.[0] ?? ''
    const level = prefix === '# ' ? 1 : prefix === '## ' ? 2 : undefined
    return (
      <span
        key={index}
        role={level ? 'heading' : undefined}
        aria-level={level}
        className={prefix === '- ' ? 'export-bullet' : undefined}
      >
        {prefix && <span hidden>{prefix}</span>}
        {line
          .slice(prefix.length)
          .split(/(`[^`\n]*`)/g)
          .map((part, i) =>
            i % 2 ? (
              <code key={i}>
                <span hidden>`</span>
                {part.slice(1, -1)}
                <span hidden>`</span>
              </code>
            ) : (
              part
            ),
          )}
      </span>
    )
  })
}

type Props = {
  session: Session
  snapshot: BrowserSnapshot
  graph: ReturnType<typeof symbolGraph>
  close: () => void
  architecture: () => void
}
export function ExportPanel({ session, snapshot, graph, close, architecture }: Props) {
  const [docs] = useState(() => documents(snapshot, graph))
  const [page, choose] = useState(() =>
    Math.max(
      0,
      docs.findIndex((d) => d.name === 'ARCHITECTURE.md'),
    ),
  )
  const [portable, switchMode] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    document.querySelector('.analysis-shell')?.scrollTo(0, 0)
  }, [])
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [close])
  function pick(i: number) {
    choose(i)
    message('')
  }
  const [status, message] = useState('')
  const [failed, setFailed] = useState(false)
  const [raw, setRaw] = useState(false)
  const active = docs[page]
  function save(kind: 'zip' | 'markdown' | 'session') {
    try {
      if (kind === 'session')
        download(
          'analysis.archon.json',
          new Blob([session.exportPortable()], { type: 'application/json' }),
        )
      else if (kind === 'markdown')
        download(active.name, new Blob([active.markdown], { type: 'text/markdown;charset=utf-8' }))
      else {
        const archive = zipSync(
          Object.fromEntries(docs.map((d) => [d.name, strToU8(d.markdown)])),
          { level: 1 },
        )
        download(
          'archon-docs.zip',
          new Blob([new Uint8Array(archive)], { type: 'application/zip' }),
        )
      }
      setFailed(false)
      message(
        'Download requested for ' +
          (kind === 'zip'
            ? 'archon-docs.zip'
            : kind === 'session'
              ? 'analysis.archon.json'
              : active.name),
      )
    } catch (error) {
      setFailed(true)
      message(
        kind === 'session' && error instanceof Error
          ? error.message
          : 'Download failed. Try copying the Markdown.',
      )
    }
  }

  return (
    <section className="api-screen xp-screen" aria-labelledby="export-title">
      <div className="studio-heading">
        <div>
          <h2 id="export-title" ref={heading} tabIndex={-1}>
            Export analysis
          </h2>
          <div className="studio-crumb">
            <span>
              {snapshot.repository.name} / {portable ? 'Portable session' : 'Documentation'}
            </span>
          </div>
        </div>
        <div className="xp-modes">
          <Tools s={snapshot} download={download} />
          <div className="studio-switch">
            {['Documentation', 'Portable session'].map((name, i) => (
              <button
                key={name}
                aria-pressed={portable === !!i}
                onClick={() => {
                  switchMode(!!i)
                  message('')
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <button aria-label="Close exports" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="xp-grid" data-portable={portable}>
        <div className="xp-library">
          <div className="xp-head">
            <FileText />
            <strong>{portable ? 'Portable session' : 'Documents'}</strong>
            <span>{portable ? 'JSON' : docs.length + ' files'}</span>
          </div>
          <ArchiveModel
            names={portable ? ['analysis.archon.json'] : docs.map((d) => d.name)}
            selected={portable ? 0 : page}
            pick={pick}
            portable={portable}
          />
          {portable ? (
            <button className="xp-primary" onClick={() => save('session')}>
              <Save />
              Save portable session
            </button>
          ) : (
            active && (
              <>
                <div className="xp-list">
                  {docs.map((d, i) => (
                    <button key={d.name} aria-pressed={i === page} onClick={() => pick(i)}>
                      <FileText />
                      {d.name}
                      <ChevronRight />
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Choose document"
                  value={page}
                  onChange={(e) => pick(Number(e.target.value))}
                >
                  {docs.map((d, i) => (
                    <option key={d.name} value={i}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <button
                  className="xp-primary"
                  aria-label={'Download ZIP (' + docs.length + ')'}
                  onClick={() => save('zip')}
                >
                  <Archive />
                  Download ZIP ({docs.length} files)
                </button>
              </>
            )
          )}
        </div>
        <div className="xp-reader">
          {portable ? (
            <div className="xp-session">
              <h3>Resume your analysis</h3>
              <p>
                Save <code>analysis.archon.json</code> and choose “Open saved session” in ARCHON to
                reopen this snapshot.
              </p>
              <h4>Included</h4>
              <p>
                {snapshot.index.files.length} indexed files · {snapshot.coverage.parsed} parsed
                files
              </p>
              <p>Repository metadata, file paths, analysis findings and relationships.</p>
              <h4>Excluded</h4>
              <p>
                Original source files, environment values and navigation history. Analyze the
                original project again to view its source.
              </p>
            </div>
          ) : active ? (
            <>
              <div className="xp-head">
                <FileText />
                <strong>{active.name}</strong>
                <div className="studio-switch">
                  <button aria-pressed={!raw} onClick={() => setRaw(false)}>
                    Preview
                  </button>
                  <button aria-pressed={raw} onClick={() => setRaw(true)}>
                    Markdown
                  </button>
                </div>
              </div>
              <div className="xp-scroll" key={page + '-' + raw}>
                {!raw && active.name === 'ARCHITECTURE.md' && (
                  <ImportPreview snapshot={snapshot} architecture={architecture} />
                )}
                <pre
                  tabIndex={0}
                  aria-label={active.name}
                  className={raw ? 'export-raw' : 'export-read'}
                >
                  {raw ? active.markdown : <ReadingView markdown={active.markdown} />}
                </pre>
              </div>
              <div className="xp-actions">
                <button
                  aria-label="Copy Markdown"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(active.markdown)
                      setFailed(false)
                      message('Markdown copied.')
                    } catch {
                      setFailed(true)
                      message('Clipboard unavailable. Select the preview or download Markdown.')
                      setRaw(true)
                    }
                  }}
                >
                  {status === 'Markdown copied.' ? <Check size={15} /> : <Copy size={15} />} Copy
                  Markdown
                </button>
                <button onClick={() => save('markdown')}>
                  <Download size={15} />
                  Download Markdown
                </button>
              </div>
            </>
          ) : (
            <div className="xp-session">
              No source files were parsed. Markdown and ZIP require source evidence. You can still
              save a portable session.
            </div>
          )}
        </div>
      </div>
      {status ? (
        <div className="export-feedback">
          <Feedback tone={failed ? 'error' : 'success'} dismiss={() => message('')}>
            {status}
          </Feedback>
        </div>
      ) : (
        <div className="xp-privacy">
          <ShieldCheck />
          Generated in your browser. Review paths, identifiers, routes and environment names before
          sharing.
        </div>
      )}
    </section>
  )
}
