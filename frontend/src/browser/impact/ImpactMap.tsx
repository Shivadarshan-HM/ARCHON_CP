import { useImpact } from './useImpact'
import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState } from 'react'
import { ArrowUpRight, Network, Search } from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import type { symbolGraph } from '../symbols/model'
import { Pages } from '../symbols/Pages'
import { type impactIndex, roots, reasons, type Target } from './model'

export function focusImpact() {
  requestAnimationFrame(() => {
    const panel = document.querySelector<HTMLElement>('.impact')
    panel?.focus({ preventScroll: true })
    panel?.scrollIntoView()
  })
}
type Props = {
  snapshot: BrowserSnapshot
  index: ReturnType<typeof impactIndex>
  graph: ReturnType<typeof symbolGraph>
  seed?: Target
  reveal: (path: string, line: number) => void
}
export function ImpactMap({ snapshot, graph, index, seed, reveal }: Props) {
  const [target, choose] = useState<Target | undefined>(
    () =>
      seed ??
      Array.from(index.files.values()).find((n) => n.incoming.length)?.path ??
      snapshot.source_analysis[0]?.path,
  )
  const [mode, switchMode] = useState(typeof target === 'object' ? 'Symbols' : 'Files')
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [depth, setDepth] = useState(3)
  const [offset, show] = useState(0)
  const [selected, select] = useState(0)
  const starts = useMemo(() => (target ? roots(index, target) : []), [index, target])
  const { ready, results, deeper, tests } = useImpact(starts, depth)
  const evidence = useMemo(() => {
    const paths = new Set([...starts, ...results.map((r) => r.item)].map((item) => item.path))
    return snapshot.evidence.findings.filter(
      (f) => paths.has(f.path) && (f.schema || f.kind === 'route'),
    )
  }, [starts, results, snapshot])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = mode === 'Files' ? [...index.files] : [...index.symbols]
    return rows.filter(
      ([, node]) =>
        !q || node.title.toLowerCase().includes(q) || node.path.toLowerCase().includes(q),
    )
  }, [mode, query, index])
  const [distance, setDistance] = useState('All')
  const filtered =
    distance === 'All'
      ? results
      : results.filter((r) => (distance === 'Direct' ? r.depth === 1 : r.depth > 1))
  const active = filtered[selected]
  const direct = results.filter((s) => s.depth === 1).length
  const folder = typeof target === 'string' && target.endsWith('/')
  function resultPage(n: number) {
    show(n)
    select(n * 5)
  }
  function reset() {
    move(0)
    search('')
  }
  const symbol = typeof target === 'object'
  const missing = symbol ? graph.sites - graph.matched : snapshot.coverage.unknown
  return (
    <section className="impact evidence-view code-browser" aria-label="Change impact" tabIndex={-1}>
      <div className="symbol-head">
        <h3>
          <Network size={18} /> Change impact
        </h3>
        <small>Static analysis · potential dependents</small>
      </div>

      {!starts.length ? (
        <Feedback tone="empty">No parsed files available for impact analysis.</Feedback>
      ) : (
        <div className="symbol-grid code-grid">
          <div className="symbol-index evidence-results code-index">
            <div className="symbol-tabs">
              {['Files', 'Symbols'].map((m) => (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => {
                    switchMode(m)
                    reset()
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
            <label className="search">
              <Search size={14} />
              <input
                type="search"
                placeholder="Find a change target"
                aria-label="Search impact targets"
                value={query}
                onChange={(e) => {
                  move(0)
                  search(e.target.value)
                }}
              />
            </label>
            {matches.slice(page * 5, page * 5 + 5).map(([key, node], i) => (
              <button
                key={i}
                aria-pressed={target === key}
                onClick={(event) => {
                  showDetails(event.currentTarget)
                  setDistance('All')
                  choose(key)
                  resultPage(0)
                }}
              >
                <span>{node.title}</span>
                {node.kind === 'symbol' && (
                  <em>
                    {node.path} · L{node.line}
                  </em>
                )}
              </button>
            ))}
            {!matches.length && (
              <Feedback
                tone="search"
                action={
                  <button
                    onClick={() => {
                      search('')
                      switchMode('Files')
                      move(0)
                    }}
                  >
                    Clear filters
                  </button>
                }
              >
                No matching targets. Current results remain visible.
              </Feedback>
            )}
            <Pages name="impact targets" page={page} count={matches.length} move={move} size={5} />
          </div>
          <aside className="impact-main code-detail" aria-label="Potential dependents">
            <BackToResults />
            <div className="symbol-head">
              <div>
                <small>
                  {folder
                    ? 'MODULE · ' + starts.length + (starts.length === 1 ? ' file' : ' files')
                    : symbol
                      ? 'SYMBOL'
                      : 'FILE'}
                </small>
                <h4>{folder ? target : starts[0].title}</h4>
                {!folder && (
                  <button
                    className="symbol-cite"
                    onClick={() => reveal(starts[0].path, starts[0].line)}
                  >
                    Open {symbol ? starts[0].path + ' · L' + starts[0].line : 'file'}{' '}
                    <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
              <label>
                Depth
                <select
                  aria-label="Impact depth"
                  value={depth}
                  onChange={(e) => {
                    setDistance('All')
                    setDepth(Number(e.target.value))
                    resultPage(0)
                  }}
                >
                  {Array.from({ length: 5 }, (_, i) => (
                    <option value={i + 1} key={i}>
                      {i + 1} {i ? 'hops' : 'hop'}
                    </option>
                  ))}
                  <option value={Number.MAX_SAFE_INTEGER}>All reachable</option>
                </select>
              </label>
            </div>
            <div className="impact-summary" role="status">
              <button
                aria-pressed={distance === 'All'}
                onClick={() => {
                  setDistance('All')
                  resultPage(0)
                }}
              >
                All {results.length}
              </button>
              {['Direct', 'Indirect'].map((group) => (
                <button
                  key={group}
                  aria-pressed={distance === group}
                  onClick={() => {
                    setDistance(distance === group ? 'All' : group)
                    resultPage(0)
                  }}
                >
                  {group === 'Direct' ? direct : results.length - direct} {group.toLowerCase()}
                </button>
              ))}
              <span>{symbol ? 'Callers and routes' : 'Importing files'}</span>
            </div>
            {results.length > 0 && (
              <svg className="impact-distribution" width="100%" height="5" aria-hidden="true">
                <rect width="100%" height="5" fill="#b29bea" />
                <rect width={(100 * direct) / results.length + '%'} height="5" fill="#80c5ff" />
              </svg>
            )}
            {(snapshot.coverage.partial ||
              (symbol && (snapshot.evidence.limited || snapshot.evidence.codeLimited))) && (
              <p className="symbol-warning">Partial coverage. Some dependents may be missing.</p>
            )}
            {!!missing && (
              <p>
                Repository-wide exclusions · {missing} unresolved {symbol ? 'call' : 'import'}
                {missing === 1 ? '' : 's'}.
              </p>
            )}
            {deeper && (
              <p className="symbol-warning">
                More dependents beyond {depth} {depth === 1 ? 'hop' : 'hops'}.{' '}
                <button
                  onClick={() => {
                    setDepth(Number.MAX_SAFE_INTEGER)
                    resultPage(0)
                  }}
                >
                  Explore all levels
                </button>
              </p>
            )}
            {ready && (tests.size > 0 || evidence.length > 0) && (
              <details className="evidence-notes">
                <summary>
                  Related files · {tests.size} tests · {evidence.length} routes and models
                </summary>
                <p>
                  These declarations share a file with a target or dependent. Check them before
                  changing the code.
                </p>
                <Related
                  key={String(target) + depth}
                  items={[
                    ...Array.from(tests, (path) => ({ label: 'Test', path, line: 1 })),
                    ...evidence,
                  ]}
                  reveal={reveal}
                />
              </details>
            )}
            {!ready ? (
              <p role="status">Tracing dependents…</p>
            ) : !active ? (
              <p>
                {results.length
                  ? 'No ' + distance.toLowerCase() + ' dependents at this depth.'
                  : 'No dependents found within the analyzed links. Other uses may exist.'}
              </p>
            ) : (
              <div className="impact-columns">
                <div>
                  {filtered.slice(offset * 5, offset * 5 + 5).map(({ item, depth }, i) => (
                    <button
                      className="impact-row"
                      key={i}
                      aria-pressed={selected === offset * 5 + i}
                      onClick={() => select(offset * 5 + i)}
                    >
                      <small>
                        {depth === 1 ? 'Direct' : depth + ' hops'} · {item.kind}
                      </small>
                      <span>{item.title}</span>
                      {item.kind !== 'file' && (
                        <em>
                          {item.path} · L{item.line}
                        </em>
                      )}
                    </button>
                  ))}
                  <Pages
                    name="impact results"
                    count={filtered.length}
                    page={offset}
                    move={resultPage}
                    size={5}
                  />
                </div>
                <div className="impact-chain">
                  <small>Shortest path to the change</small>
                  {reasons(active).map(({ from, line, relation, to }, i) => (
                    <div key={i} className="impact-step">
                      <strong>{from.title}</strong>
                      <p>
                        {relation} <code>{to.title}</code>
                      </p>
                      <button className="symbol-cite" onClick={() => reveal(from.path, line)}>
                        Source · {from.path}:{line}
                        <ArrowUpRight size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
      <details className="evidence-notes">
        <summary>How ARCHON estimates impact</summary>
        <p>
          Choose what you plan to edit. Follow resolved imports for files or candidate callers and
          route registrations for symbols. A link suggests where to review, without predicting a
          failure.
        </p>
      </details>
    </section>
  )
}

function Related({
  items,
  reveal,
}: {
  items: { label: string; path: string; line?: number }[]
  reveal: Props['reveal']
}) {
  const [page, move] = useState(0)
  const at = Math.min(page, Math.max(0, Math.ceil(items.length / 5) - 1))
  return (
    <>
      {items.slice(at * 5, at * 5 + 5).map((item, i) => (
        <button key={i} className="symbol-cite" onClick={() => reveal(item.path, item.line ?? 1)}>
          {item.label} · {item.path}
        </button>
      ))}
      <Pages name="related files" page={at} count={items.length} move={move} size={5} />
    </>
  )
}
