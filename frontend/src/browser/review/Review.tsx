import { ChangeGraph } from './ChangeGraph'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ArrowRight, GitPullRequest, GitCompareArrows, Copy, ArrowLeftRight } from 'lucide-react'
import { createBrowserEngine } from '../engine/browserAnalysis'
import { AnalysisSession } from '../engine/AnalysisSession'
import { githubAddress } from '../engine/loadRepository'
import type { Input, Session, BrowserSnapshot as Snapshot } from '../engine/types'
import { restore } from '../exports/portable'
import type { Issue, Point } from '../issues/model'
import { compare, drift, health, plan, type Row } from './model'
import { setupRows } from '../understand/setup'
import { parseGuide } from '../guide/documents'

type Props = {
  session: Session
  inspect: (path: string, line: number) => void
  issue?: Issue
  paths?: string[]
  points?: (issue: Issue, path: string) => Point[]
  target?: string
}
const tools = ['Compare', 'Docs', 'Health', 'Pull request'] as const
type Tab = (typeof tools)[number] | 'Roadmap'
export function Review(props: Props) {
  const [show, toggle] = useState(false)
  return (
    <>
      <button
        className="rv-trigger"
        disabled={!!props.points && !props.issue}
        onClick={() => toggle(true)}
      >
        {props.points ? <GitPullRequest /> : <GitCompareArrows />}
        {props.points ? 'Contribution plan' : 'Review changes'}
      </button>
      {show && createPortal(<Workspace {...props} close={() => toggle(false)} />, document.body)}
    </>
  )
}
const loc = (p: string, line?: number) => p + (line ? ':' + line : '')
function Workspace({
  session,
  issue,
  paths = [],
  points,
  inspect,
  target,
  close,
}: Props & { close: () => void }) {
  const s = session.getRepositorySnapshot()
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, select] = useState<Tab>(issue ? 'Roadmap' : 'Compare')
  const [candidate, choose] = useState(paths[0])
  const [other, setOther] = useState<Snapshot>()
  const [swap, flip] = useState(false)
  const [progress, status] = useState('')
  const [error, fail] = useState('')
  const [url, type] = useState('')
  const pending = useRef<AbortController | undefined>(undefined)
  const [query, search] = useState('')
  const [limit, more] = useState(30)
  const [filter, setFilter] = useState('changes')
  const [picked, pick] = useState('')
  const [copied, notify] = useState('')
  const [checked, tick] = useState<string[]>([])
  const [summary, write] = useState('')
  const [policy, policyList] = useState<Row[]>([])
  const [docTotal, docs] = useState(0)
  const docRequest = useRef(0)
  const [excerpt, read] = useState('')
  const [selectedDoc, openDoc] = useState('')
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => {
      pending.current?.abort()
      el.close()
    }
  }, [])
  useEffect(() => {
    if (!issue) return
    let alive = true
    async function load() {
      const list: Row[] = []
      for (const [path, file] of s.guideFiles ?? []) {
        if (!file || !/(?:readme|contributing|pull_request_template)/i.test(path)) continue
        try {
          const sections = parseGuide(path, await file.text())
          if (!alive) return
          for (const part of sections)
            list.push({
              title: part.title,
              path,
              line: part.start + 1,
              kind: 'guide',
              note: 'Repository guidelines',
            })
        } catch {
          continue
        }
      }
      if (alive) policyList(list)
    }
    void load()
    return () => {
      alive = false
    }
  }, [s, issue])
  useEffect(() => {
    more(30)
    dialog.current?.querySelector('.un-body')?.scrollTo(0, 0)
  }, [tab, query, filter])
  function cancel() {
    pending.current?.abort()
    pending.current = undefined
    status('')
  }
  async function analyze(input: Input | { kind: 'portable'; file: File }) {
    if (pending.current) return
    const job = (pending.current = new AbortController())
    fail('')
    status('Checking input')
    try {
      const engine = createBrowserEngine()
      if (input.kind === 'github') githubAddress(input.url)
      const report =
        input.kind === 'portable'
          ? await restore(input.file)
          : await engine.analyzeRepository(input, job.signal, (p) => {
              if (!job.signal.aborted)
                status(p.stage + (p.total ? ' · ' + p.done + '/' + p.total : ''))
            })
      if (job.signal.aborted) return
      const next = new AnalysisSession(engine, input, report)
      const snap = next.getRepositorySnapshot()
      // Keep only the comparison metadata, never the second source archive.
      setOther({ ...snap, guideFiles: undefined })
      next.dispose()
      flip(false)
      write('')
      setFilter('changes')
      pick('')
      search('')
      tick([])
      notify('')
    } catch {
      if (!job.signal.aborted)
        fail('Could not analyze this version. Check the input or use a local ZIP.')
    } finally {
      if (pending.current === job) cancel()
    }
  }
  const comparison = useMemo(
    () => (other ? compare(swap ? other : s, swap ? s : other) : undefined),
    [other, s, swap],
  )
  const changes = useMemo(
    () =>
      comparison?.changes.filter((c) => ['added', 'removed', 'modified'].includes(c.kind)) ?? [],
    [comparison],
  )
  const downstream = comparison?.downstream ?? []
  const findings = useMemo(() => (tab === 'Docs' ? drift(s) : []), [tab, s])
  const reportText = findings
    .map(
      (f) =>
        loc(f.path, f.line) +
        ' · ' +
        f.title +
        ' — ' +
        f.note +
        (f.other ? ' (' + loc(f.other, f.otherLine) + ')' : ''),
    )
    .join('\n')
  function saveReport() {
    const url = URL.createObjectURL(new Blob([reportText], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'archon-documentation-review.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const heat = useMemo(() => (tab === 'Health' ? health(s) : []), [tab, s])
  const steps = useMemo(
    () => (issue && candidate && points ? points(issue, candidate) : []),
    [points, issue, candidate],
  )
  const route = useMemo(() => (issue ? plan(s, issue, steps) : undefined), [s, issue, steps])
  const tests = (comparison ? downstream : (route?.downstream ?? [])).filter(
    (r) => r.kind === 'test',
  )
  const commands = useMemo(
    () => route?.commands ?? setupRows(s).filter((r) => r.command && /\btest\b/.test(r.command)),
    [s, route],
  )
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  function open(path: string, line = 1) {
    dialog.current?.close()
    close()
    inspect(path, line)
  }
  const readable = (path: string) => s.capabilities.sourceExcerpts && !!session.getSourceFile(path)
  async function showDoc(row: Row) {
    const file = s.guideFiles?.get(row.path)
    if (!file) return
    const requested = ++docRequest.current
    const key = loc(row.path, row.line)
    openDoc(key)
    read('')
    try {
      const lines = (await file.text()).split(/\r\n?|\n/)
      const start = (row.line ?? 1) - 1
      const text = lines
        .slice(start, start + 8)
        .map((l, i) => String(start + i + 1) + '  ' + l)
        .join('\n')
      if (requested === docRequest.current) read(text)
    } catch {
      if (requested === docRequest.current) read('Document unavailable.')
    }
  }
  function row(r: Row, i: number) {
    const can = readable(r.path)
    return (
      <div key={i} className="rv-row">
        <small>{r.kind}</small>
        <div>
          <strong>{r.title}</strong>
          <em>{r.note}</em>
          {r.correction && (
            <button className="rv-source" onClick={() => copy(r.correction!)}>
              Copy suggestion · {r.correction}
            </button>
          )}
          {can ? (
            <button className="rv-source" onClick={() => open(r.path, r.line)}>
              {loc(r.path, r.line)}
            </button>
          ) : (
            <em>{loc(r.path, r.line)}</em>
          )}
          {r.other &&
            (readable(r.other) ? (
              <button className="rv-source" onClick={() => open(r.other!, r.otherLine)}>
                {loc(r.other, r.otherLine)}
              </button>
            ) : (
              <em>{r.other}</em>
            ))}
        </div>
      </div>
    )
  }
  function rows(list: Row[]) {
    return (
      <>
        {list.slice(0, limit).map(row)}
        {list.length > limit && <button onClick={() => more(limit + 30)}>Show more</button>}
      </>
    )
  }
  const checklist = [
    'Review contribution guidelines',
    'Confirm the changed behavior',
    'Check affected files',
    'Run relevant tests',
    'Update documentation if needed',
  ]
  const body =
    tab !== 'Pull request'
      ? ''
      : [
          '## Summary',
          summary.trim() || 'Describe the change.',
          issue
            ? 'Related issue ' + (issue.number ? '#' + issue.number + ' ' : '') + issue.title
            : '',
          '## Review scope',
          ...(comparison
            ? changes.map((c) => '- ' + c.kind + ' · ' + c.path)
            : [candidate || target || 'Confirm changed paths.']),
          ...tests.map((t) => '- Check ' + t.path),
          '## Checklist',
          ...checklist.map((label) => '- [' + (checked.includes(label) ? 'x' : ' ') + '] ' + label),
        ]
          .filter(Boolean)
          .join('\n')
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      notify('Copied')
    } catch {
      notify('Clipboard unavailable. Select the text instead.')
    }
  }
  const list =
    comparison?.changes.filter(
      (c) =>
        (filter === 'changes'
          ? ['added', 'removed', 'modified'].includes(c.kind)
          : filter === c.kind) && matches(c.path),
    ) ?? []
  const visible = heat.filter(([p, rs]) => matches(p + ' ' + rs.map((r) => r.kind).join(' ')))
  const focus = visible.find(([p]) => p === picked) ?? visible[0]
  const version = (snap: Snapshot) =>
    snap.repository.name +
    (snap.repository.commit_sha ? ' @ ' + snap.repository.commit_sha.slice(0, 8) : '')
  const partial = (snap: Snapshot) =>
    snap.coverage.partial ||
    snap.evidence.limited ||
    snap.evidence.codeLimited ||
    snap.repository.origin === 'portable'
  return (
    <dialog
      ref={dialog}
      className="un-panel rv-panel"
      aria-label="Contribution and change review"
      onCancel={close}
    >
      <div className="un-shell">
        <header>
          <strong>{issue ? 'Contribution plan' : 'Review changes'}</strong>
          <button onClick={close} aria-label="Close review">
            <X />
          </button>
        </header>
        <nav aria-label="Review tools">
          {(issue ? (['Roadmap', ...tools] as const) : tools).map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                select(t)
                search('')
                pick('')
                notify('')
              }}
            >
              {t}
            </button>
          ))}
        </nav>
        {(partial(s) || (tab === 'Compare' && other && partial(other))) && (
          <p>Partial or saved analysis · Verify missing results.</p>
        )}
        <div className="un-body">
          {tab === 'Roadmap' && issue && route && (
            <>
              <h2>{issue.title}</h2>
              {paths.length ? (
                <>
                  <p>
                    {route.scope} review · {route.downstream.length} possible dependents by import
                    or HTTP match
                  </p>
                  <select
                    aria-label="Suggested starting file"
                    value={candidate}
                    onChange={(e) => {
                      choose(e.target.value)
                      tick([])
                    }}
                  >
                    {paths.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                  <h3>1 · Suggested reading order</h3>
                  <div className="un-path">{steps.map((step, i) => row({ ...step }, i))}</div>
                  <h3>2 · Potential impact</h3>
                  {rows(route.downstream)}
                  {!route.downstream.length && <p>No further linked files detected.</p>}
                </>
              ) : (
                <p>No matching file detected. Add a path or symbol to the issue.</p>
              )}
              <h3>Repository guidelines</h3>
              {policy.length ? (
                policy.slice(0, docTotal + 4).map((r, i) => (
                  <button key={i} className="rv-source" onClick={() => showDoc(r)}>
                    {r.title} · {loc(r.path, r.line)}
                  </button>
                ))
              ) : (
                <p>No readable contribution sections found.</p>
              )}
              {policy.length > docTotal + 4 && (
                <button onClick={() => docs(docTotal + 10)}>More guidelines</button>
              )}
              {selectedDoc && <pre>{excerpt}</pre>}
              <h3>Suggested branch</h3>
              <code>{route.branch}</code>
              <p>
                {s.review?.branches.length
                  ? 'Prefix seen in CONTRIBUTING'
                  : 'Suggested naming only'}
              </p>
              {commands.map((c, i) => (
                <p key={i}>
                  {c.command} · {c.path}
                </p>
              ))}
              <button className="un-primary" onClick={() => select('Pull request')}>
                Prepare pull request <ArrowRight />
              </button>
            </>
          )}
          {tab === 'Compare' && (
            <>
              <div className="rv-version">
                <b>{version(swap && other ? other : s)}</b>
                <button
                  disabled={!other}
                  aria-label="Reverse comparison"
                  onClick={() => {
                    flip(!swap)
                    tick([])
                    pick('')
                  }}
                >
                  <ArrowLeftRight />
                </button>
                <b>{other ? version(swap ? s : other) : 'Choose another version'}</b>
              </div>
              <div className="un-actions rv-input">
                {(['zip', 'folder', 'portable'] as const).map((kind) => (
                  <label key={kind}>
                    {kind === 'zip' ? 'ZIP' : kind === 'folder' ? 'Folder' : 'Saved analysis'}
                    <input
                      type="file"
                      disabled={!!progress}
                      aria-label={'Compare ' + kind}
                      accept={kind === 'zip' ? '.zip' : kind === 'portable' ? '.json' : undefined}
                      ref={(el) => {
                        if (kind === 'folder') el?.setAttribute('webkitdirectory', '')
                      }}
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? [])
                        e.target.value = ''
                        if (files.length)
                          void analyze(
                            kind === 'folder'
                              ? {
                                  kind,
                                  items: files.map((file) => ({
                                    file,
                                    relativePath: file.webkitRelativePath,
                                  })),
                                }
                              : { kind, file: files[0] },
                          )
                      }}
                    />
                  </label>
                ))}
              </div>
              <form
                className="rv-url"
                onSubmit={(e) => {
                  e.preventDefault()
                  void analyze({ kind: 'github', url: url.trim() })
                }}
              >
                <input
                  aria-label="GitHub comparison URL"
                  placeholder="Public GitHub URL, branch or commit link"
                  type="url"
                  autoComplete="off"
                  required
                  value={url}
                  onChange={(e) => type(e.target.value)}
                />
                <button disabled={!!progress} className="un-primary">
                  Compare
                </button>
              </form>
              {progress && (
                <div className="un-actions" role="status">
                  {progress}
                  <button onClick={cancel}>Cancel</button>
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              {comparison && other ? (
                <>
                  <p>
                    Files changed · {changes.length}　 Possible breaks ·{' '}
                    {changes.filter((c) => c.risk).length}　 Tests · {tests.length}
                  </p>
                  <ChangeGraph
                    key={String(swap)}
                    changes={changes}
                    before={swap ? other : s}
                    after={swap ? s : other}
                  />
                  <div className="rv-filters">
                    {[
                      'changes',
                      'added',
                      'removed',
                      'modified',
                      'unchanged',
                      'unverified',
                      'coverage',
                      'impact',
                    ].map((k) => (
                      <button
                        key={k}
                        data-kind={k}
                        aria-pressed={filter === k}
                        onClick={() => setFilter(k)}
                      >
                        {k}{' '}
                        {k === 'impact'
                          ? downstream.length
                          : k === 'changes'
                            ? changes.length
                            : comparison.changes.filter((c) => c.kind === k).length}
                      </button>
                    ))}
                  </div>
                  <input
                    className="rv-search"
                    aria-label="Filter comparison paths"
                    placeholder="Filter files"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {filter === 'impact' && !downstream.length && (
                    <p>No further dependents detected.</p>
                  )}
                  {filter === 'impact' ? (
                    rows(downstream.filter((d) => matches(d.path)))
                  ) : (
                    <>
                      {!list.length && <p>No matching files.</p>}
                      {list.slice(0, limit).map((c) => (
                        <details key={c.path} data-kind={c.kind}>
                          <summary>
                            {c.path} · {c.kind}
                            {c.risk ? ' · Review removals' : ''}
                          </summary>
                          {c.details.length ? (
                            c.details.map((d, i) => (
                              <p key={i}>
                                {d.note} · {d.kind} · {d.title} {d.line ? ' · L' + d.line : ''}
                              </p>
                            ))
                          ) : (
                            <p>
                              {c.kind === 'unverified'
                                ? 'No comparable source fingerprint.'
                                : 'No additional structural differences detected.'}
                            </p>
                          )}
                          {readable(c.path) && (
                            <button className="rv-source" onClick={() => open(c.path)}>
                              Open current source
                            </button>
                          )}
                        </details>
                      ))}
                      {list.length > limit && (
                        <button onClick={() => more(limit + 30)}>Show more</button>
                      )}
                    </>
                  )}
                </>
              ) : (
                <p>Current analysis is the baseline. Compare a second copy without replacing it.</p>
              )}
            </>
          )}
          {tab === 'Docs' && (
            <>
              <h2>Documentation drift</h2>
              <p>
                {s.review?.refs.length || s.setupDocs?.length
                  ? findings.length + ' references to verify · README and contribution files'
                  : 'No supported documentation references available.'}
              </p>
              {rows(findings)}
              {findings.length > 0 && (
                <div className="un-actions">
                  <button onClick={() => copy(reportText)}>Copy findings</button>
                  <button onClick={saveReport}>Download report</button>
                </div>
              )}
              <span role="status">{copied}</span>
            </>
          )}
          {tab === 'Health' && (
            <>
              <h2>Maintenance map</h2>
              <p>Color shows the number of review hints per file.</p>
              <input
                className="rv-search"
                aria-label="Filter maintenance hints"
                value={query}
                placeholder="File or hint"
                onChange={(e) => search(e.target.value)}
              />
              <div className="rv-heat">
                {visible.slice(0, limit).map(([path, items]) => (
                  <button
                    key={path}
                    data-heat={Math.min(items.length, 3)}
                    aria-pressed={focus?.[0] === path}
                    onClick={() => pick(path)}
                    title={path}
                  >
                    {path.split('/').at(-1)} · {items.length}
                  </button>
                ))}
              </div>
              {visible.length > limit && (
                <button onClick={() => more(limit + 30)}>Show more files</button>
              )}
              {focus ? rows(focus[1]) : <p>No matching hints in analyzed files.</p>}
            </>
          )}
          {tab === 'Pull request' && (
            <>
              <textarea
                aria-label="Change summary"
                placeholder="What changed and why?"
                value={summary}
                onChange={(e) => write(e.target.value)}
              />
              {commands.map((r, i) => (
                <p key={i}>
                  {r.command} · {r.path}
                </p>
              ))}
              {checklist.map((label) => (
                <label className="rv-check" key={label}>
                  <input
                    type="checkbox"
                    checked={checked.includes(label)}
                    onChange={() =>
                      tick(
                        checked.includes(label)
                          ? checked.filter((v) => v !== label)
                          : [...checked, label],
                      )
                    }
                  />
                  {label}
                </label>
              ))}
              <pre>{body}</pre>
              <div className="un-actions">
                <button className="un-primary" onClick={() => copy(body)}>
                  <Copy />
                  Copy PR draft
                </button>
                <span role="status">{copied}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
