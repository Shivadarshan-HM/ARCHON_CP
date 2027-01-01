import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Compass,
  Search,
  ChevronDown,
  FileCode2,
  Route,
  FlaskConical,
} from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { label, type Entry, type symbolGraph } from '../symbols/model'
import { Pages } from '../symbols/Pages'
import { contributorIndex, guideTargets, rationale, resources, testing, traceStart } from './model'

export function focusGuide() {
  requestAnimationFrame(() => {
    const guide = document.querySelector<HTMLElement>('.contributor')
    guide?.focus({ preventScroll: true })
    guide?.scrollIntoView()
  })
}
type Props = {
  snapshot: BrowserSnapshot
  graph: ReturnType<typeof symbolGraph>
  scope: string
  reset: () => void
  locate: (path: string) => void
  reveal: (path: string, line: number) => void
  trace: (entry: Entry) => void
  impact: (path: string) => void
  symbols: (path: string) => void
  http: (path: string) => void
  environment: (path: string) => void
  data: (path: string) => void
}
export function ContributorGuide({
  snapshot,
  graph,
  scope,
  reset,
  locate,
  reveal,
  trace,
  impact,
  symbols,
  http,
  environment,
  data,
}: Props) {
  const index = useMemo(() => contributorIndex(snapshot), [snapshot])
  const targets = useMemo(() => guideTargets(index.ranked, scope), [index, scope])
  const [category, filter] = useState('All')
  const [collapsed, fold] = useState(0)
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [chosen, pick] = useState(targets[0])
  const brief = useMemo(() => {
    if (!chosen) return
    const path = chosen.path
    const importers = new Set(
      snapshot.dependencies.filter((e) => e.target === path).map((e) => e.source),
    )
    const declarations = snapshot.evidence.findings.filter((f) => f.path === path)
    const setup = Array.from(
      new Set(declarations.filter((f) => f.kind === 'variable').map((f) => f.label)),
    )
    const routes = declarations.filter((f) => f.kind === 'route')
    const tables = declarations.filter((f) => f.schema)
    const candidates = declarations.filter((f) => f.kind === 'insight')
    const callers = graph.byFile.get(path)?.reduce((n, e) => n + e.incoming.length, 0) ?? 0
    return { importers, setup, routes, tables, candidates, callers }
  }, [chosen, graph, snapshot])
  const [checks, check] = useState(0)
  const [docsPage, docsMove] = useState(0)
  const [testsPage, testsMove] = useState(0)
  const docs = useMemo(() => resources(index.files, chosen?.path), [index, chosen])
  const q = query.trim().toLowerCase()
  const rows = targets.filter(
    (t) =>
      (category === 'All' || (category === 'Routes' ? t.route : t.test)) &&
      (!q || t.path.toLowerCase().includes(q) || t.route?.label.toLowerCase().includes(q)),
  )
  const start = chosen && traceStart(chosen, graph)
  const total = chosen ? 4 : 1
  const progress = Array.from({ length: total }, (_, i) => checks & (1 << i)).filter(Boolean).length
  const allSteps = (1 << total) - 1
  function task(n: number, title: string, content: ReactNode) {
    const bit = 1 << n
    const open = !(collapsed & bit)
    const id = 'guide-step-' + n
    return (
      <div className="guide-step" data-reviewed={!!(checks & bit)}>
        <div className="guide-step-head">
          <label className="guide-check">
            <input
              type="checkbox"
              aria-label={n + 1 + '. ' + title}
              checked={!!(checks & bit)}
              onChange={() => check((v) => v ^ bit)}
            />
          </label>
          <button aria-controls={id} aria-expanded={open} onClick={() => fold((v) => v ^ bit)}>
            {n + 1}. {title}
            <ChevronDown size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="guide-content" id={id} hidden={!open}>
          {content}
        </div>
      </div>
    )
  }
  return (
    <section
      className="contributor evidence-view code-browser"
      tabIndex={-1}
      aria-label="Contributor guide"
    >
      <div className="symbol-head">
        <h3>
          <Compass size={20} /> Contributor guide
        </h3>
        {scope && <button onClick={reset}>All guide files ×</button>}
        <small>Choose a file or route to plan your change.</small>
      </div>
      {scope && <p>Guide scope · {scope}</p>}
      {(snapshot.coverage.partial ||
        snapshot.evidence.limited ||
        snapshot.evidence.codeLimited) && (
        <p className="symbol-warning">
          Partial analysis. Relevant files or relationships may be missing.
        </p>
      )}
      {!snapshot.capabilities.sourceExcerpts && (
        <p>
          Only metadata and line references are available. Inspect the original files in your
          checkout.
        </p>
      )}
      <div className="symbol-grid code-grid">
        <div className="symbol-index code-index evidence-results">
          {targets.length ? (
            <>
              <div className="symbol-tabs" role="group" aria-label="Guide filters">
                {['All', 'Routes', 'Tests'].map((type) => (
                  <button
                    key={type}
                    aria-pressed={category === type}
                    onClick={() => {
                      filter(type)
                      move(0)
                    }}
                  >
                    {type}
                  </button>
                ))}
              </div>
              <label className="search">
                <Search size={14} />
                <input
                  type="search"
                  aria-label="Search guide files"
                  placeholder="Search files or routes"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    move(0)
                  }}
                />
              </label>
              {rows.slice(page * 5, page * 5 + 5).map((t, i) => (
                <button
                  key={i}
                  aria-pressed={chosen === t}
                  onClick={(event) => {
                    showDetails(event.currentTarget)
                    if (t !== chosen) {
                      fold(0)
                      pick(t)
                      check(0)
                      docsMove(0)
                      testsMove(0)
                    }
                  }}
                >
                  <span>
                    {t.test ? (
                      <FlaskConical size={15} />
                    ) : t.route ? (
                      <Route size={15} />
                    ) : (
                      <FileCode2 size={15} />
                    )}
                    {t.path}
                  </span>
                  <em>
                    {t.test
                      ? 'Test candidate'
                      : t.route
                        ? t.route.label + ' · L' + t.route.line
                        : t.entryName
                          ? 'Possible entry'
                          : 'Source'}
                  </em>
                </button>
              ))}
              {!rows.length && (
                <div role="status" className="feedback-filter">
                  <p>No matching files. Current guide stays open.</p>
                  <button
                    className="reset-query"
                    onClick={() => {
                      filter('All')
                      search('')
                      move(0)
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
              <Pages count={rows.length} size={5} name="guide files" page={page} move={move} />
            </>
          ) : (
            <Feedback tone="empty">
              No parsed sources in this scope. Check the project instructions manually.
            </Feedback>
          )}
        </div>
        <aside className="guide-main code-detail" aria-label="Contribution checklist">
          {targets.length > 0 && <BackToResults />}
          <div className="guide-overview">
            <div>
              <h4>{chosen?.path ?? 'Project instructions'}</h4>
              {chosen && <p>{rationale(chosen)}</p>}
            </div>
            <div className="guide-meter">
              <small role="status">
                {progress} of {total} reviewed
              </small>
              <progress value={progress} max={total} aria-label="Review progress" />
            </div>
          </div>
          {brief && chosen && (
            <details className="evidence-notes change-brief">
              <summary>
                Before changing this file · {brief.importers.size} direct importers ·{' '}
                {brief.callers} resolved calls into definitions
              </summary>
              {brief.candidates.slice(0, 3).map((f, i) => (
                <p key={i}>
                  {f.label} · {f.basis}
                </p>
              ))}
              {brief.routes.length > 0 && (
                <p>
                  Check the request and response contract for {brief.routes[0].label}
                  {brief.routes.length > 1
                    ? ' and ' + (brief.routes.length - 1) + ' other routes'
                    : ''}
                  .
                </p>
              )}
              {brief.tables.length > 0 && (
                <p>
                  Check schema compatibility and migrations for{' '}
                  {brief.tables.map((f) => f.label).join(', ')}.
                </p>
              )}
              {brief.setup.length > 0 && (
                <p>
                  Review local configuration for {brief.setup.join(', ')}. Keep actual values out of
                  the patch.
                </p>
              )}
              <p>
                {chosen.tests.length
                  ? 'Review the linked test candidates below and run the relevant suite before and after editing.'
                  : 'No linked test candidate was detected. Check the project instructions and add a regression test for the behavior you change.'}
              </p>
              <button className="symbol-cite" onClick={() => impact(chosen.path)}>
                Inspect possible dependents
              </button>
            </details>
          )}
          <div className="guide-options">
            <p>
              {chosen
                ? 'Checks reset when you switch files or routes.'
                : 'Checks last for this session.'}
            </p>
            {chosen && (
              <button onClick={() => fold(collapsed === allSteps ? 0 : allSteps)}>
                {collapsed === allSteps ? 'Expand all' : 'Collapse all'}
              </button>
            )}
          </div>
          <div className="guide-steps">
            {task(
              0,
              'Check project instructions',
              <>
                <p>Check prerequisites and setup commands in the project files.</p>
                {docs.slice(docsPage * 3, docsPage * 3 + 3).map((d) => (
                  <button className="symbol-cite" key={d.path} onClick={() => locate(d.path)}>
                    Locate {d.path}
                    <ArrowUpRight size={13} />
                  </button>
                ))}
                {!docs.length && <p>No conventional guide or manifest found for this location.</p>}
                <Pages
                  count={docs.length}
                  size={3}
                  name="guide resources"
                  page={docsPage}
                  move={docsMove}
                />
                {chosen?.environment && (
                  <button onClick={() => environment(chosen.path)}>Review environment reads</button>
                )}
              </>,
            )}
            {chosen && (
              <>
                {task(
                  1,
                  'Trace the behavior',
                  <>
                    <p>
                      {chosen.route
                        ? 'Check the registration and confirm the handler.'
                        : 'Inspect the definition and its callers before editing.'}
                    </p>
                    <button
                      className="symbol-cite"
                      onClick={() => reveal(chosen.path, chosen.route?.line ?? start?.line ?? 1)}
                    >
                      Inspect {chosen.path} · L{chosen.route?.line ?? start?.line ?? 1}
                      <ArrowUpRight size={13} />
                    </button>
                    {start && <button onClick={() => trace(start)}>Trace {label(start)}</button>}
                    {chosen.route && !start && (
                      <p>Handler unknown. Inspect the registration manually.</p>
                    )}
                    {!!graph.byFile.get(chosen.path)?.length && (
                      <button onClick={() => symbols(chosen.path)}>Browse definitions</button>
                    )}
                    {(chosen.route || chosen.request) && (
                      <button onClick={() => http(chosen.path)}>Review HTTP evidence</button>
                    )}
                    {chosen.model && (
                      <button onClick={() => data(chosen.path)}>Review table evidence</button>
                    )}
                  </>,
                )}
                {task(
                  2,
                  'Review the change scope',
                  <>
                    <p>
                      {chosen.importers.size} other parsed{' '}
                      {chosen.importers.size === 1 ? 'file imports' : 'files import'} this file.
                      Check indirect dependents and keep the change focused.
                    </p>
                    <button onClick={() => impact(chosen.path)}>Inspect file impact</button>
                  </>,
                )}
                {task(
                  3,
                  'Verify and explain',
                  <>
                    <p>{testing(chosen)}</p>
                    {chosen.tests.slice(testsPage * 2, testsPage * 2 + 2).map((t) => (
                      <button
                        key={t.path}
                        className="symbol-cite"
                        onClick={() => reveal(t.path, t.line)}
                      >
                        Inspect {t.path} · L{t.line}
                        <ArrowUpRight size={13} />
                      </button>
                    ))}
                    <Pages
                      count={chosen.tests.length}
                      size={2}
                      page={testsPage}
                      name="guide tests"
                      move={testsMove}
                    />
                    <p>
                      Describe what you verified in the pull request. ARCHON has not run these
                      tests.
                    </p>
                  </>,
                )}
              </>
            )}
          </div>
        </aside>
      </div>
      <details className="evidence-notes">
        <summary>How ARCHON suggests starting points</summary>
        <p>
          Suggestions use file paths, route registrations and resolved imports. Locate links open
          the repository index. Review the original instructions before running commands.
        </p>
      </details>
    </section>
  )
}
