import { Feedback } from './Feedback'
import { useMemo, useState } from 'react'
import { Search, ScanSearch, ArrowUpRight, ChevronRight, ChevronDown } from 'lucide-react'
import type { Evidence, Finding } from './engine/types'
export const evidenceLabels = {
  tech: 'Technology',
  insight: 'Project structure',
  route: 'Route',
  request: 'Request',
  model: 'Model',
  variable: 'Environment',
  cycle: 'Import cycle',
  unresolved: 'Unresolved import',
}
const perPage = 20
export function EvidencePanel({
  evidence,
  select,
}: {
  evidence: Evidence
  select: (path: string, line?: number) => void
}) {
  const { findings, manifestsRead, manifestsSkipped, limited } = evidence
  const [expanded, toggle] = useState(true)
  const [filter, change] = useState('all')
  const [page, move] = useState(0)
  const [technology, setTechnology] = useState('')
  const [showAllTech, setShowAllTech] = useState(false)
  const [query, setQuery] = useState('')
  const matches = useMemo(() => {
    if (technology) return findings.filter((f) => f.kind === 'tech' && f.label === technology)
    const q = query.trim().toLowerCase()
    return q
      ? findings.filter((f) => [f.path, f.label, f.basis].some((v) => v.toLowerCase().includes(q)))
      : findings
  }, [query, findings, technology])
  const rows = useMemo(
    () => (filter === 'all' ? matches : matches.filter((row) => row.kind === filter)),
    [filter, matches],
  )
  const counts = useMemo(() => {
    const totals = new Map<Finding['kind'], number>()
    for (const f of matches) totals.set(f.kind, (totals.get(f.kind) ?? 0) + 1)
    return totals
  }, [matches])
  const tech = useMemo(
    () => [...new Set(findings.filter((f) => f.kind === 'tech').map((f) => f.label))],
    [findings],
  )
  function updateSearch(value: string, exact = '') {
    setQuery(value)
    setTechnology(exact)
    move(0)
    change('all')
  }
  const Arrow = expanded ? ChevronDown : ChevronRight
  return (
    <section className="evidence evidence-view audit-view" aria-label="Analysis evidence">
      <button
        className="evidence-toggle"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        <ScanSearch size={20} />
        <span>Analysis evidence</span>
        <small>
          {findings.length} {findings.length === 1 ? 'finding' : 'findings'}
        </small>
        <Arrow size={16} />
      </button>
      {tech.length > 0 && (
        <div className="tech-list">
          {(showAllTech ? tech : tech.slice(0, 6)).map((t) => (
            <button
              key={t}
              aria-pressed={expanded && technology === t}
              onClick={() => {
                if (expanded && technology === t) updateSearch('')
                else updateSearch(t, t)
                toggle(true)
              }}
            >
              {t}
            </button>
          ))}
          {tech.length > 6 && (
            <button aria-expanded={showAllTech} onClick={() => setShowAllTech(!showAllTech)}>
              {showAllTech ? 'Show fewer' : '+' + (tech.length - 6) + ' more'}
            </button>
          )}
        </div>
      )}
      {(limited || manifestsSkipped > 0) && (
        <p className="caution">
          {limited && 'Finding limit reached. '}
          {manifestsSkipped > 0 &&
            `${manifestsSkipped} manifest${manifestsSkipped === 1 ? '' : 's'} skipped due to access or format.`}
        </p>
      )}
      {expanded && (
        <div className="facts">
          <div className="audit-tools">
            <label className="search">
              <Search size={15} />
              <input
                type="search"
                aria-label="Search evidence"
                placeholder="Filter by file, finding or reason"
                value={query}
                onChange={(e) => {
                  updateSearch(e.target.value)
                }}
              />
            </label>
            <small aria-live="polite">
              {rows.length ? page * perPage + 1 : 0}–{Math.min((page + 1) * perPage, rows.length)}{' '}
              of {rows.length} {rows.length === 1 ? 'finding' : 'findings'}
            </small>
            {query && <button onClick={() => updateSearch('')}>Clear search</button>}
          </div>
          <div className="kinds evidence-filters" role="group" aria-label="Finding type">
            <button
              aria-pressed={filter === 'all'}
              onClick={() => {
                change('all')
                move(0)
              }}
            >
              All · {matches.length}
            </button>
            {Array.from(counts, ([kind, count]) => (
              <button
                key={kind}
                aria-pressed={filter === kind}
                onClick={() => {
                  change(kind)
                  move(0)
                }}
              >
                {evidenceLabels[kind]} · {count}
              </button>
            ))}
          </div>
          {!rows.length && <Feedback tone={findings.length ? 'search' : 'empty'}>{findings.length ? 'No matching evidence. Try another file or clear the search.' : 'No supported evidence was found in the analyzed files.'}</Feedback>}
          {rows.length > 0 && (
            <div className="audit-head" aria-hidden="true">
              <span>Category</span>
              <span>Finding and basis</span>
              <span>Source</span>
            </div>
          )}
          <ul key={JSON.stringify([query, technology, filter, page])}>
            {rows.slice(page * perPage, (page + 1) * perPage).map((row, i) => {
              const cite = row.path + (row.line ? ':' + row.line : '')
              return (
                <li key={i} data-kind={row.kind}>
                  <small>{evidenceLabels[row.kind]}</small>
                  <div>
                    <strong>{row.label}</strong>
                    <p>{row.basis}</p>
                  </div>
                  {row.kind !== 'tech' && row.line && row.basis !== 'Example key only' ? (
                    <button
                      onClick={() => {
                        select(row.path, row.line)
                        toggle(false)
                      }}
                    >
                      {cite} <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  ) : (
                    <code>{cite}</code>
                  )}
                </li>
              )
            })}
          </ul>
          {rows.length > perPage && (
            <div className="pages">
              <button disabled={!page} onClick={() => move(page - 1)}>
                Previous
              </button>
              {page + 1} / {Math.ceil(rows.length / perPage)}
              <button disabled={(page + 1) * perPage >= rows.length} onClick={() => move(page + 1)}>
                Next
              </button>
            </div>
          )}
          <p className="audit-help">
            Manifests read · {manifestsRead}. Findings come from source patterns and dependency
            declarations. Runtime behavior is unverified.
          </p>
        </div>
      )}
    </section>
  )
}
