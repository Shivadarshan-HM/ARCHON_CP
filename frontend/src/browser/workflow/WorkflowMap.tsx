import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState, useLayoutEffect, useRef } from 'react'
import { ArrowRight, ArrowUpRight, GitFork, Search, Undo2 } from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { label, type Entry, type Link } from '../symbols/model'
import { Pages } from '../symbols/Pages'
import { workflows, startAt, stopReason, type Start } from './model'

type Reveal = (path: string, line: number) => void
export function focusWorkflow() {
  requestAnimationFrame(() => {
    const panel = document.querySelector<HTMLElement>('.workflow')
    panel?.focus({ preventScroll: true })
    panel?.scrollIntoView()
  })
}
export function WorkflowMap({
  snapshot,
  data,
  seed,
  showImpact,
  reveal,
}: {
  snapshot: BrowserSnapshot
  data: ReturnType<typeof workflows>
  showImpact: (entry: Entry) => void
  seed?: Entry
  reveal: Reveal
}) {
  const { starts, evidence } = data
  const pathBar = useRef<HTMLDivElement>(null)
  const [type, setType] = useState('All')
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [start, choose] = useState<Start | undefined>(() => (seed ? startAt(seed) : starts[0]))
  const [previous, remember] = useState<{ start: Start; steps: Link[] }[]>([])
  const routes = useMemo(() => {
    const exact = new Map<string, Start | null>()
    for (const s of starts)
      if (s.route && s.route.basis !== 'OpenAPI operation')
        exact.set(s.title, exact.has(s.title) ? null : s)
    return exact
  }, [starts])
  const [steps, visit] = useState<Link[]>([])
  const [branch, turn] = useState(0)
  const [detail, read] = useState(0)
  const q = query.trim().toLowerCase()
  const rows = useMemo(
    () =>
      starts.filter(
        (s) =>
          (type === 'All' || (type === 'Routes') === !!s.route) &&
          [s.title, s.path, s.entry && label(s.entry)].some((t) => t?.toLowerCase().includes(q)),
      ),
    [q, starts, type],
  )
  const path = start?.entry ? [start.entry, ...steps.map((s) => s.target!)] : []
  const active = path.at(-1)
  const facts = active ? (evidence.get(active) ?? []) : []
  useLayoutEffect(() => {
    const bar = pathBar.current
    if (!bar) return
    function revealCurrent() {
      if (!bar) return
      bar.scrollLeft = bar.scrollWidth
      bar.scrollTop = bar.scrollHeight
    }
    revealCurrent()
    const observer = new ResizeObserver(revealCurrent)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [steps, start])
  function travel(next: Link[]) {
    visit(next)
    turn(0)
    read(0)
  }
  function cite(prefix: string, path: string, line: number) {
    return (
      <button className="symbol-cite" onClick={() => reveal(path, line)}>
        {prefix} · {path}:{line}
        <ArrowUpRight size={13} />
      </button>
    )
  }
  return (
    <section
      className="workflow evidence-view code-browser"
      tabIndex={-1}
      aria-label="Workflow explorer"
    >
      <div className="symbol-head">
        <h3>
          <GitFork size={19} /> Workflow explorer
        </h3>
        <small>Static analysis · {starts.length} starting points</small>
      </div>

      {(snapshot.coverage.partial ||
        snapshot.evidence.limited ||
        snapshot.evidence.codeLimited) && (
        <p className="symbol-warning">Partial coverage. Some steps or evidence may be missing.</p>
      )}
      {!start ? (
        <Feedback tone="empty">No supported routes or named functions detected.</Feedback>
      ) : (
        <div className="symbol-grid code-grid">
          <div className="symbol-index evidence-results code-index">
            <div className="symbol-tabs" role="group" aria-label="Starting point type">
              {['All', 'Routes', 'Functions'].map((option) => (
                <button
                  key={option}
                  aria-pressed={type === option}
                  onClick={() => {
                    setType(option)
                    move(0)
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
            <label className="search">
              <Search size={15} />
              <input
                type="search"
                placeholder="Route, function or file"
                aria-label="Search workflow starts"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  move(0)
                }}
              />
            </label>
            {rows.slice(page * 5, page * 5 + 5).map((s, i) => (
              <button
                key={i}
                aria-pressed={start === s || (!start.route && !s.route && start.entry === s.entry)}
                onClick={(event) => {
                  showDetails(event.currentTarget)
                  remember([])
                  choose(s)
                  travel([])
                }}
              >
                <span>{s.title}</span>
                <b>{s.route ? 'Route' : s.entry?.kind}</b>
                <em>
                  {s.path} · L{s.line}
                </em>
              </button>
            ))}
            {!rows.length && (
              <Feedback
                tone="search"
                action={
                  <button
                    onClick={() => {
                      search('')
                      setType('All')
                      move(0)
                    }}
                  >
                    Clear filters
                  </button>
                }
              >
                No matching starts. Your path is still open.
              </Feedback>
            )}
            <Pages name="workflow starts" count={rows.length} size={5} page={page} move={move} />
          </div>
          <aside className="flow-body code-detail" aria-label="Workflow steps">
            <BackToResults />
            {previous.length > 0 && (
              <button
                className="flow-match"
                onClick={() => {
                  const prior = previous.at(-1)!
                  remember(previous.slice(0, -1))
                  choose(prior.start)
                  travel(prior.steps)
                }}
              >
                Return to request
              </button>
            )}
            <div className="symbol-head">
              <small aria-live="polite">
                {active ? 'Step ' + path.length + ' · ' + label(active) : 'Handler unknown'}
              </small>
              <button disabled={!steps.length} onClick={() => travel(steps.slice(0, -1))}>
                <Undo2 size={14} />
                Back one step
              </button>
              <button disabled={!steps.length} onClick={() => travel([])}>
                Reset path
              </button>
            </div>
            <div className="flow-path" ref={pathBar} role="group" aria-label="Selected call path">
              {start.route && (
                <div>
                  <strong>{start.title}</strong>
                  {cite('Registration', start.path, start.line)}
                </div>
              )}
              {path.map((entry, i) => (
                <div key={i}>
                  {!!(i || start.route) && <ArrowRight size={16} />}
                  <button
                    aria-current={entry === active ? 'step' : undefined}
                    onClick={() => travel(steps.slice(0, i))}
                  >
                    {i + 1} · {label(entry)}
                  </button>
                </div>
              ))}
            </div>
            {!active ? (
              <p>
                Handler unknown. Inspect the registration for inline, imported or dynamic handlers.
              </p>
            ) : (
              <div className="flow-columns">
                <div className="step-info">
                  <small>
                    {steps.length
                      ? 'CALL TARGET'
                      : start.route
                        ? 'HANDLER CANDIDATE'
                        : 'STARTING FUNCTION'}
                  </small>
                  <h4>{label(active)}</h4>
                  {cite('Definition', active.path, active.line)}
                  <button className="step-impact" onClick={() => showImpact(active)}>
                    Check step impact <ArrowRight size={14} />
                  </button>
                  {!!steps.length &&
                    cite('Called from', steps.at(-1)!.source.path, steps.at(-1)!.site.line)}
                  {snapshot.evidence.findings
                    .filter(
                      (f) =>
                        f.schema &&
                        f.path === active.path &&
                        f.line &&
                        f.line >= active.line &&
                        f.line <= active.info.end,
                    )
                    .map((f, i) => (
                      <div key={i}>{cite('Model ' + f.label, f.path, f.line!)}</div>
                    ))}
                  <small className="fact-count">
                    Requests &amp; configuration · {facts.length}
                  </small>
                  {facts.slice(detail * 3, detail * 3 + 3).map((f, i) => (
                    <div key={i} className="flow-fact">
                      <code>{f.label}</code>
                      {f.kind === 'request' &&
                        start &&
                        routes.get(f.label) &&
                        !previous.some((p) => p.start === routes.get(f.label)) &&
                        routes.get(f.label) !== start && (
                          <button
                            className="flow-match"
                            onClick={() => {
                              remember([...previous, { start, steps }])
                              choose(routes.get(f.label)!)
                              travel([])
                            }}
                          >
                            Inspect possible route
                          </button>
                        )}
                      {cite(
                        f.kind === 'request' ? 'HTTP request' : 'Environment read',
                        f.path,
                        f.line!,
                      )}
                    </div>
                  ))}
                  <Pages
                    name="step details"
                    count={facts.length}
                    size={3}
                    page={detail}
                    move={read}
                  />
                </div>
                <div className="flow-fork">
                  <small>Possible calls · {active.outgoing.length}</small>
                  {!active.outgoing.length && <p>No further supported direct calls found.</p>}
                  {active.outgoing.slice(branch * 3, branch * 3 + 3).map((link, i) => {
                    const { target, site } = link
                    const stop = stopReason(path, target)
                    return (
                      <div key={i} className="flow-edge">
                        <code>
                          {site.receiver && site.receiver + '.'}
                          {site.name}()
                        </code>
                        {stop ? (
                          <p className="symbol-warning">{stop}</p>
                        ) : (
                          <button onClick={() => travel([...steps, link])}>
                            Follow {label(target!)}
                            <ArrowRight size={14} />
                          </button>
                        )}
                        {cite('Call', active.path, site.line)}
                      </div>
                    )
                  })}
                  <Pages
                    name="workflow branches"
                    count={active.outgoing.length}
                    size={3}
                    page={branch}
                    move={turn}
                  />
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
      <details className="evidence-notes">
        <summary>How to read a workflow</summary>
        <p>
          Choose a route or function and follow a possible call path. Branches appear in source
          order. Execution order and runtime values are unknown.
        </p>
      </details>
    </section>
  )
}
