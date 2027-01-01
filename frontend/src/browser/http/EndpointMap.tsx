import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState } from 'react'
import { Route, Search, ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Evidence, Finding } from '../engine/types'
import { collect, methods, summarize, type Endpoint, type Side, type Verb } from './model'

function Pager({
  page,
  total,
  size,
  label,
  set,
}: {
  page: number
  total: number
  size: number
  label: string
  set: (page: number) => void
}) {
  if (total <= size) return null
  return (
    <div className="http-pages">
      <button aria-label={'Previous ' + label} disabled={!page} onClick={() => set(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      {page + 1} / {Math.ceil(total / size)}
      <button
        aria-label={'Next ' + label}
        disabled={(page + 1) * size >= total}
        onClick={() => set(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
function Sites({
  item,
  side,
  reveal,
}: {
  item: Endpoint
  side: Side
  reveal: (f: Finding) => void
}) {
  const [page, set] = useState(0)
  return (
    <aside aria-label="HTTP source evidence">
      <BackToResults />
      <small>{side === 'route' ? 'SERVER ROUTE' : 'CLIENT REQUEST'}</small>
      <h4>
        <span data-verb={item.method}>{item.method}</span> {item.path}
      </h4>
      <p>
        {item.sites.length} source {item.sites.length === 1 ? 'location' : 'locations'}
      </p>
      {item.sites.slice(page * 4, page * 4 + 4).map((site, i) => (
        <button className="http-cite" key={i} onClick={() => reveal(site)}>
          <span>
            {site.path}:{site.line}
            <em>{site.basis}</em>
          </span>
          <ArrowUpRight size={15} />
        </button>
      ))}
      <Pager page={page} total={item.sites.length} size={4} label="HTTP citations" set={set} />
    </aside>
  )
}
type Props = {
  evidence: Evidence
  partial: boolean
  scope: string
  clear: () => void
  reveal: (f: Finding) => void
}
export function EndpointMap({ evidence, partial, scope, clear, reveal }: Props) {
  const index = useMemo(() => collect(evidence.findings, scope), [evidence, scope])
  const [side, choose] = useState<Side>(index.route.size ? 'route' : 'request')
  const [query, search] = useState('')
  const [filter, filterBy] = useState<Verb | null>(null)
  const [page, move] = useState(0)
  const [selection, pick] = useState<Endpoint>()
  const { rows, totals, pairs } = useMemo(() => summarize(index[side], query), [index, side, query])
  const filtered = filter ? rows.filter((r) => r.entries.some((e) => e.method === filter)) : rows
  const visible = filtered.slice(page * 8, page * 8 + 8)
  const active = selection ?? visible[0]?.entries.find((e) => !filter || e.method === filter)
  function reset(verb: Verb | null = null) {
    filterBy(verb)
    move(0)
    pick(undefined)
  }
  const any = index.route.size + index.request.size > 0
  return (
    <section className="http evidence-view" aria-label="API endpoints" tabIndex={-1}>
      <div className="http-header">
        <h3>
          <Route size={19} /> API endpoints
        </h3>
        {scope && <button onClick={clear}>All files ×</button>}
        {any && (
          <div className="map-switch">
            {(['route', 'request'] as const).map((kind) => (
              <button
                key={kind}
                aria-pressed={side === kind}
                onClick={() => {
                  choose(kind)
                  search('')
                  reset()
                }}
              >
                {kind === 'route' ? 'Server routes' : 'Client requests'}
              </button>
            ))}
          </div>
        )}
      </div>
      {scope && (
        <p>
          Source scope · <code>{scope}</code>
        </p>
      )}
      {(partial || evidence.limited) && (
        <p className="caution">Partial evidence. Some HTTP sites may be missing.</p>
      )}
      {!any ? (
        <Feedback tone="empty">No supported HTTP declarations or requests detected in parsed files.</Feedback>
      ) : (
        <>
          <div className="http-body evidence-body">
            <div>
              <label className="search">
                <Search size={16} />
                <input
                  aria-label="Search HTTP evidence"
                  type="search"
                  placeholder="Search paths, methods, files or frameworks"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    reset()
                  }}
                />
              </label>
              <div className="http-bars evidence-filters" role="group" aria-label="Method distribution">
                <button aria-pressed={!filter} onClick={() => reset()}>
                  All {pairs}
                </button>
                {methods.map((method) => {
                  const n = totals.get(method)
                  if (!n) return null
                  return (
                    <button
                      key={method}
                      data-verb={method}
                      aria-pressed={filter === method}
                      onClick={() => reset(filter === method ? null : method)}
                    >
                      {method} {n}
                      <svg width="100%" height="4" aria-hidden="true">
                        <rect width="100%" height="4" fill="currentColor" opacity=".16" />
                        <rect width={(100 * n) / pairs + '%'} height="4" fill="currentColor" />
                      </svg>
                    </button>
                  )
                })}
              </div>
              <div className="evidence-columns">
                <span>Path</span><span>Methods</span>
              </div>
              <div className="http-list evidence-results">
                {visible.map((row) => (
                  <div key={row.path}>
                    <code>{row.path}</code>
                    <div>
                      {row.entries.map((e) =>
                        filter && e.method !== filter ? null : (
                          <button
                            key={e.method}
                            data-verb={e.method}
                            aria-label={e.method + ' ' + row.path}
                            aria-pressed={active === e}
                            onClick={(event) => {
                              pick(e)
                              showDetails(event.currentTarget)
                            }}
                          >
                            {e.method}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ))}
                {!visible.length && (
                  <p role="status" className="feedback-filter">
                    {query
                      ? 'No matching HTTP evidence.'
                      : side === 'route'
                        ? 'No supported server routes detected.'
                        : 'No supported client requests detected.'}
                    {query && (
                      <button className="reset-query" onClick={() => { search(''); reset() }}>
                        Clear search
                      </button>
                    )}
                  </p>
                )}
              </div>
              <Pager
                page={page}
                total={filtered.length}
                size={8}
                label="HTTP paths"
                set={(n) => {
                  move(n)
                  pick(undefined)
                }}
              />
            </div>
            {active && (
              <Sites
                key={side + active.method + active.path}
                item={active}
                side={side}
                reveal={reveal}
              />
            )}
          </div>
        </>
      )}
      <details className="evidence-notes">
        <summary>How ARCHON counts endpoints</summary>
        <p>Each method and path combination counts once. Select a method to see all its source locations.</p>
        <p>ARCHON looks for literal routes, HTTP annotations and client requests across languages.
          Router prefixes and runtime connections are unverified.</p>
      </details>
    </section>
  )
}
