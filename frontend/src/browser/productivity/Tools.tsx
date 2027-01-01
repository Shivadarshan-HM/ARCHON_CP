import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Wrench } from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { Privacy } from './Privacy'
import { githubRepo } from '../issues/model'
import { reverse } from '../review/model'
import { imports, context, tasks } from './model'
import { diagram, formats, render } from './diagram'

type Props = { s: BrowserSnapshot; download: (name: string, blob: Blob) => void }
export function Tools(props: Props) {
  const [open, set] = useState(false)
  return (
    <>
      <button
        className="pd-launch"
        aria-label="Developer tools"
        title="AI context, diagrams, sharing and privacy"
        onClick={() => set(true)}
      >
        <Wrench />
        <span>Developer tools</span>
      </button>
      {open && createPortal(<Panel {...props} close={() => set(false)} />, document.body)}
    </>
  )
}
function Panel({ s, download, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)

  const [tab, select] = useState('AI context')
  const [task, choose] = useState<keyof typeof tasks>('Understand code')
  const [path, focus] = useState('')
  const [page, go] = useState(0)
  const [name, saveAs] = useState('PROJECT_CONTEXT.md')
  const [notice, tell] = useState('')
  const [pin, toggle] = useState(true)
  const [query, filter] = useState('')
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const links = useMemo(() => imports(s), [s])
  const graph = useMemo(() => reverse(s), [s])
  const markdown = useMemo(
    () => context(s, task, path, links, graph),
    [task, path, s, links, graph],
  )
  const options = useMemo(
    () => s.source_analysis.filter((f) => f.path.toLowerCase().includes(query.toLowerCase())),
    [s, query],
  )
  const edges = useMemo(
    () => (path ? links.filter((e) => e.source === path || e.target === path) : links),
    [links, path],
  )
  const shown = edges.slice(page * 4, page * 4 + 4)
  const repo = githubRepo(s.repository)
  const sha = s.repository.commit_sha
  const canPin = sha && /^[a-f0-9]{40}$/i.test(sha)
  const url =
    new URL('./index.html', location.href).href + '#repo=' + repo + (canPin && pin ? '@' + sha : '')
  const badge =
    '[![Explore in ARCHON](' + new URL('./badge.svg', location.href).href + ')](' + url + ')'
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      tell('Copied')
    } catch {
      tell('Clipboard unavailable. Select the text to copy manually.')
    }
  }
  async function save(format: string) {
    try {
      const ext: Record<string, string> = { Mermaid: 'mmd', Markdown: 'md', 'Animated SVG': 'svg' }
      download(
        'imports-' + (page + 1) + '.' + (ext[format] ?? format.toLowerCase()),
        await diagram(s.repository.name, shown, format),
      )
      tell('Download requested')
    } catch {
      tell('Could not prepare this file. Try SVG.')
    }
  }
  return (
    <dialog className="un-panel pd-panel" ref={ref} onCancel={close} aria-label="Developer tools">
      <div className="un-shell">
        <header>
          <Wrench />
          <strong>Developer tools</strong>
          <button onClick={close} aria-label="Close developer tools">
            <X />
          </button>
        </header>
        <nav>
          {['AI context', 'Diagrams', 'Share', 'Privacy'].map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                select(t)
                tell('')
              }}
            >
              {t}
            </button>
          ))}
        </nav>
        <div className="un-body" key={tab} onChange={() => tell('')}>
          {(tab === 'AI context' || tab === 'Diagrams') && (
            <div className="pd-controls">
              {tab === 'AI context' && (
                <select
                  aria-label="Task"
                  value={task}
                  onChange={(e) => choose(e.target.value as keyof typeof tasks)}
                >
                  {Object.keys(tasks).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              )}
              <input
                placeholder="Filter files"
                aria-label="Filter files"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
              <select
                aria-label="Focus file"
                value={path}
                onChange={(e) => {
                  focus(e.target.value)
                  go(0)
                }}
              >
                <option value="">Whole repository</option>
                {path && <option value={path}>{path}</option>}
                {options
                  .slice(0, 100)
                  .filter((f) => f.path !== path)
                  .map((f) => (
                    <option key={f.path}>{f.path}</option>
                  ))}
              </select>
            </div>
          )}
          {(tab === 'AI context' || tab === 'Diagrams') &&
            (options.length > 100 || !options.length) && (
              <small>
                {options.length
                  ? 'First 100 matches shown. Filter to narrow the list.'
                  : 'No matching files.'}
              </small>
            )}
          {tab === 'AI context' && (
            <>
              <p>Metadata only. Review names and paths before sharing with an AI assistant.</p>
              <textarea aria-label="Context preview" readOnly value={markdown} />
              <div className="un-actions">
                <select
                  aria-label="Context filename"
                  value={name}
                  onChange={(e) => saveAs(e.target.value)}
                >
                  {['PROJECT_CONTEXT.md', 'AGENTS.md', 'CLAUDE.md', 'TASK.md'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <button onClick={() => copy(markdown)}>Copy context</button>
                <button
                  className="pd-save"
                  onClick={() => download(name, new Blob([markdown], { type: 'text/markdown' }))}
                >
                  Download
                </button>
              </div>
            </>
          )}
          {tab === 'Diagrams' &&
            (shown.length ? (
              <>
                <div className="un-actions">
                  <strong>Resolved imports</strong>
                  <button
                    disabled={!page}
                    onClick={() => {
                      go(page - 1)
                      tell('')
                    }}
                  >
                    Previous
                  </button>
                  {page * 4 + 1}–{page * 4 + shown.length} of {edges.length}
                  <button
                    disabled={(page + 1) * 4 >= edges.length}
                    onClick={() => {
                      go(page + 1)
                      tell('')
                    }}
                  >
                    Next
                  </button>
                </div>
                <canvas
                  width="1600"
                  height="880"
                  aria-label="Import diagram"
                  ref={(el) => {
                    const c = el?.getContext('2d')
                    if (c) {
                      c.setTransform(2, 0, 0, 2, 0, 0)
                      render(s.repository.name, shown, false, c)
                    }
                  }}
                />
                <div className="un-actions" aria-label="Download visible imports">
                  {formats.map((f) => (
                    <button key={f} onClick={() => save(f)}>
                      {f}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p>
                No resolved imports for this selection. Try another file or the whole repository.
              </p>
            ))}
          {tab === 'Share' && (
            <>
              {repo ? (
                <>
                  <h2>Share a public repository</h2>
                  <p>
                    Recipients analyze the full repository again. No source files or results travel
                    in the link.
                  </p>
                  {canPin && (
                    <button
                      aria-pressed={pin}
                      onClick={() => {
                        toggle(!pin)
                        tell('')
                      }}
                    >
                      {pin ? 'Pinned to ' + sha.slice(0, 8) : 'Latest default branch'}
                    </button>
                  )}
                  <p>
                    <input readOnly aria-label="Repository link" value={url} />
                  </p>
                  <button onClick={() => copy(url)}>Copy link</button>
                  <h3>README badge</h3>
                  <textarea aria-label="Badge Markdown" readOnly value={badge} />
                  <button onClick={() => copy(badge)}>Copy badge</button>
                  {location.protocol !== 'https:' ||
                  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? (
                    <p>
                      Local preview only. Links require ARCHON at this address. Public badges need a
                      publicly accessible HTTPS build.
                    </p>
                  ) : null}
                </>
              ) : (
                <p>
                  Sharing is available only for repositories opened from public GitHub URLs. Local
                  files and imported sessions stay private.
                </p>
              )}
              <h3>Visualize with ARCHON</h3>
              <p>
                Load unpacked in Chromium developer mode. The optional ZIP helper uses GitHub’s archive host and local ARCHON. With ARCHON running at
                127.0.0.1:5173, click the extension on a public GitHub repository homepage.
              </p>
              <a download href="./archon-extension.zip">
                Download extension
              </a>
            </>
          )}
          {tab === 'Privacy' && <Privacy s={s} close={close} />}
          <div role="status">{notice}</div>
        </div>
      </div>
    </dialog>
  )
}
