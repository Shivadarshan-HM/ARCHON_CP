import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState } from 'react'
import { Braces, Search, ArrowRight, ArrowLeft, ArrowUpRight, GitBranch } from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { symbolGraph, findSymbols, label, type Entry } from './model'

type Reveal = (path: string, line: number) => void
type Props = {
  graph: ReturnType<typeof symbolGraph>
  showImpact: (entry: Entry) => void
  trace: (entry: Entry) => void
  snapshot: BrowserSnapshot
  scope: string
  clear: () => void
  reveal: Reveal
}
import { Pages } from './Pages'
function Inspector({
  entry,
  showImpact,
  trace,
  open,
  reveal,
}: {
  entry: Entry
  showImpact: Props['showImpact']
  trace: Props['trace']
  open: (entry: Entry) => void
  reveal: Reveal
}) {
  const [tab, choose] = useState<'Calls' | 'Callers' | 'Members'>(
    entry.children.length
      ? 'Members'
      : entry.outgoing.length || !entry.incoming.length
        ? 'Calls'
        : 'Callers',
  )
  const [page, move] = useState(0)
  const groups = { Calls: entry.outgoing, Callers: entry.incoming, Members: entry.children }
  const links = tab === 'Calls' ? entry.outgoing : entry.incoming
  return (
    <div className="symbol-inspector">
      <div className="symbol-card">
        <small>
          {entry.kind.toUpperCase()} · L{entry.line}–{entry.info.end}
          {entry.info.exported && ' · Direct export'}
        </small>
        <h4>{label(entry)}</h4>
        <button className="symbol-cite" onClick={() => reveal(entry.path, entry.line)}>
          {entry.path}:{entry.line}
          <ArrowUpRight size={14} />
        </button>
        <div className="symbol-actions">
          {['function', 'method'].includes(entry.kind) && (
            <button onClick={() => trace(entry)}>
              Trace workflow <GitBranch size={14} />
            </button>
          )}
          {entry.kind !== 'interface' && (
            <button onClick={() => showImpact(entry)}>Check symbol impact</button>
          )}
          {entry.parent && (
            <button onClick={() => open(entry.parent!)}>Parent · {label(entry.parent)}</button>
          )}
        </div>
        {!!entry.info.params.length && (
          <>
            <small>Parameter names</small>
            <div className="symbol-params">
              {entry.info.params.map((param, i) => (
                <code key={i}>{param}</code>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="symbol-relations">
        <div className="symbol-tabs">
          {(['Calls', 'Callers', 'Members'] as const).map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                choose(t)
                move(0)
              }}
            >
              {t} {groups[t].length}
            </button>
          ))}
        </div>
        {!groups[tab].length && (
          <p>
            No{' '}
            {tab === 'Members'
              ? 'nested definitions'
              : tab === 'Calls'
                ? 'supported direct calls'
                : 'candidate callers'}{' '}
            detected.
          </p>
        )}
        {tab === 'Members'
          ? entry.children.slice(page * 4, page * 4 + 4).map((child, i) => (
              <button className="symbol-child" key={i} onClick={() => open(child)}>
                {child.name} · {child.kind} · L{child.line}
                <ArrowRight size={14} />
              </button>
            ))
          : links.slice(page * 4, page * 4 + 4).map(({ source, site, target }, i) => {
              const next = tab === 'Calls' ? target : source
              const callee = (site.receiver ? site.receiver + '.' : '') + site.name
              return (
                <div key={i} className="symbol-edge">
                  <div>
                    <code>{label(source)}</code>
                    <ArrowRight size={14} />
                    <code>{callee}()</code>
                  </div>
                  <p>
                    {!target
                      ? 'Unresolved'
                      : source === target
                        ? 'Possible recursion'
                        : site.binding
                          ? 'Named import candidate'
                          : site.receiver
                            ? 'Class method candidate'
                            : 'Same-file candidate'}
                  </p>
                  {next && next !== entry && (
                    <button onClick={() => open(next)}>
                      Explore {label(next)}
                      <ArrowRight size={14} />
                    </button>
                  )}
                  <button className="symbol-cite" onClick={() => reveal(source.path, site.line)}>
                    {source.path}:{site.line}
                    <ArrowUpRight size={14} />
                  </button>
                </div>
              )
            })}
        <Pages name="symbol links" count={groups[tab].length} size={4} page={page} move={move} />
      </div>
    </div>
  )
}

export function SymbolMap({ snapshot, scope, clear, reveal, graph, trace, showImpact }: Props) {
  const [query, search] = useState('')
  const [kind, filter] = useState('')
  const [page, move] = useState(0)
  const [trail, visit] = useState<Entry[]>([])
  const matches = useMemo(() => findSymbols(graph.entries, scope, query, ''), [graph, scope, query])
  const kinds = useMemo(() => Array.from(new Set(matches.map((e) => e.kind))).sort(), [matches])
  const rows = kind ? matches.filter((e) => e.kind === kind) : matches
  const shown = rows.slice(page * 6, page * 6 + 6)
  const entry = trail.at(-1) ?? shown[0]
  function reset() {
    move(0)
    visit([])
  }
  return (
    <section
      className="symbol-map evidence-view code-browser"
      aria-label="Code symbols"
      tabIndex={-1}
    >
      <div className="symbol-head">
        <h3>
          <Braces size={20} />
          Code symbols
        </h3>
        {scope && <button onClick={clear}>All symbol sources ×</button>}
        <small>
          Repository · {graph.entries.length} definitions · {graph.sites} call sites ·{' '}
          {graph.matched} candidates
        </small>
      </div>
      {scope && (
        <p>
          Source scope · <code>{scope}</code>
        </p>
      )}
      {(snapshot.coverage.partial || snapshot.evidence.codeLimited) && (
        <p className="symbol-warning">
          Partial coverage. Some definitions, parameters or calls may be missing.
        </p>
      )}
      {!graph.entries.length ? (
        <Feedback tone="empty">No supported named definitions detected in parsed files.</Feedback>
      ) : (
        <>
          <div className="symbol-grid code-grid">
            <div className="symbol-index evidence-results code-index">
              <label className="search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Search symbols"
                  placeholder="Name or path"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    filter('')
                    reset()
                  }}
                />
              </label>
              <select
                aria-label="Symbol kind"
                value={kind}
                onChange={(e) => {
                  filter(e.target.value)
                  reset()
                }}
              >
                <option value="">All kinds ({matches.length})</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {k} ({matches.filter((n) => n.kind === k).length})
                  </option>
                ))}
              </select>
              {shown.map((e, i) => (
                <button
                  aria-label={'Inspect ' + label(e) + ' at ' + e.path + ':' + e.line}
                  key={i}
                  aria-pressed={entry === e}
                  data-origin={trail[0] === e}
                  onClick={(event) => {
                    visit([e])
                    showDetails(event.currentTarget)
                  }}
                >
                  <span>
                    <Braces size={15} aria-hidden="true" />
                    {label(e)}
                  </span>
                  <b>{e.kind}</b>
                  <em>
                    {e.path}:{e.line}
                  </em>
                </button>
              ))}
              <Pages
                name="symbols"
                count={rows.length}
                size={6}
                page={page}
                move={(n) => {
                  move(n)
                  visit([])
                }}
              />
            </div>
            {entry ? (
              <aside className="code-detail" aria-label="Selected definition">
                <BackToResults />
                <div className="symbol-trail">
                  {trail.length > 1 && (
                    <button onClick={() => visit(trail.slice(0, -1))}>
                      <ArrowLeft size={14} />
                      Back to {label(trail.at(-2)!)}
                    </button>
                  )}
                  {!rows.includes(entry) && <span>Outside list filters</span>}
                </div>
                <Inspector
                  key={JSON.stringify([
                    entry.path,
                    entry.line,
                    entry.name,
                    graph.entries.indexOf(entry),
                  ])}
                  entry={entry}
                  trace={trace}
                  showImpact={showImpact}
                  reveal={reveal}
                  open={(n) => visit([...(trail.length ? trail.slice(-31) : [entry]), n])}
                />
              </aside>
            ) : (
              <div role="status" className="feedback-filter">
                <p>No matching definitions.</p>
                {query && (
                  <button
                    className="reset-query"
                    onClick={() => {
                      search('')
                      filter('')
                      reset()
                    }}
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}
          </div>
          <details className="evidence-notes">
            <summary>How ARCHON links symbols</summary>
            <p>
              Calls go from this definition to another symbol. Callers point back to this
              definition. Members are nested definitions. Links are static candidates. Runtime
              dispatch and execution order are unknown.
            </p>
          </details>
        </>
      )}
    </section>
  )
}
