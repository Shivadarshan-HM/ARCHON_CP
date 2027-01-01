import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState } from 'react'
import { KeyRound, Search, ChevronRight, ChevronLeft, FileCode2, ShieldCheck } from 'lucide-react'
import type { Evidence, Finding } from '../engine/types'
import { categories, variables, filterVariables, type Variable, type Category } from './model'

function Pages({
  page,
  total,
  size,
  what,
  move,
}: {
  page: number
  total: number
  size: number
  what: string
  move: (p: number) => void
}) {
  if (total <= size) return null
  return (
    <div className="env-pages">
      <button aria-label={'Previous ' + what} disabled={!page} onClick={() => move(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      {page + 1} / {Math.ceil(total / size)}
      <button
        aria-label={'Next ' + what}
        disabled={(page + 1) * size >= total}
        onClick={() => move(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
function Usage({ item, reveal }: { item: Variable; reveal: (f: Finding) => void }) {
  const [page, move] = useState(0)
  const sites = useMemo(
    () =>
      [...item.files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).flatMap(([, rows]) => rows),
    [item],
  )
  return (
    <aside aria-label="Variable usage">
      <BackToResults />
      <small>Variable usage</small>
      <h4>{item.name}</h4>
      <p>
        {item.reads}{' '}
        {sites.some((s) => s.basis === 'Example key only')
          ? 'configuration references'
          : item.reads === 1
            ? 'read'
            : 'reads'}{' '}
        in {item.files.size} {item.files.size === 1 ? 'file' : 'files'}
      </p>
      <div className="env-flow">
        {sites.slice(page * 5, page * 5 + 5).map((site, i) => (
          <button key={i} disabled={site.basis === 'Example key only'} onClick={() => reveal(site)}>
            <FileCode2 size={16} />
            <span>
              {site.path}:{site.line}
              <em>{site.basis}</em>
            </span>
            {site.basis !== 'Example key only' && <ChevronRight size={14} />}
          </button>
        ))}
      </div>
      <Pages page={page} total={sites.length} size={5} what="variable reads" move={move} />
      {item.clientHint && (
        <p className="env-alert">
          Potential client exposure. Check the build configuration before assigning any secret.
        </p>
      )}
      <details className="evidence-notes">
        <summary>Setup guidance</summary>
        <p>
          {item.category === 'API keys' || item.category === 'Credentials'
            ? 'Check the project setup guide for the provider and permissions. Keep private credentials outside client code.'
            : item.category === 'Connections'
              ? 'Confirm the service and local connection settings in the project documentation.'
              : 'Check the cited code for accepted settings and defaults.'}
        </p>
        <p>
          {sites.some((s) => s.basis === 'Required lookup')
            ? 'A lookup may fail if this key is missing. Set it before running the cited code path.'
            : sites.some((s) => /fallback supplied/i.test(s.basis))
              ? 'A fallback is supplied at one or more reads. Check the other references before omitting this key.'
              : sites.every((s) => s.basis === 'Example key only')
                ? 'Listed in the example configuration. Confirm whether your setup needs this key.'
                : 'Required status and configured value unknown.'}
        </p>
      </details>
    </aside>
  )
}
type Props = {
  evidence: Evidence
  partial: boolean
  scope: string
  clear: () => void
  reveal: (site: Finding) => void
}
export function EnvironmentMap({ evidence, partial, scope, clear, reveal }: Props) {
  const all = useMemo(() => variables(evidence.findings, scope), [evidence, scope])
  const [query, search] = useState('')
  const [category, choose] = useState<Category | null>(null)
  const [page, move] = useState(0)
  const [name, pick] = useState('')
  const matches = useMemo(() => filterVariables(all, query), [all, query])
  const rows = category ? matches.filter((v) => v.category === category) : matches
  const visible = rows.slice(page * 8, page * 8 + 8)
  const active = visible.find((v) => v.name === name) ?? visible[0]
  const peak = rows[0]?.files.size ?? 1
  function reset(c: Category | null) {
    choose(c)
    move(0)
    pick('')
  }
  return (
    <section className="env-map evidence-view" aria-label="Environment variables" tabIndex={-1}>
      <div className="env-header">
        <h3>
          <KeyRound size={19} />
          API keys &amp; environment variables
        </h3>
        {scope && <button onClick={clear}>All sources ×</button>}
        <small>
          <ShieldCheck size={15} /> Names only
        </small>
      </div>
      {scope && (
        <p>
          Source scope · <code>{scope}</code>
        </p>
      )}
      {(partial || evidence.limited) && (
        <p className="env-alert">Partial evidence. Some references may be missing.</p>
      )}
      {!all.length ? (
        <Feedback tone="empty">No supported environment reads found in parsed files.</Feedback>
      ) : (
        <>
          <div className="env-body evidence-body">
            <div>
              <label className="search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Search environment"
                  placeholder="Find a name or source path"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    reset(null)
                  }}
                />
              </label>
              <div
                className="env-filters evidence-filters"
                role="group"
                aria-label="Filter by category"
              >
                <button aria-pressed={!category} onClick={() => reset(null)}>
                  All {matches.length}
                </button>
                {categories.map((c, i) => {
                  const count = matches.filter((v) => v.category === c).length
                  return count ? (
                    <button
                      key={c}
                      data-tone={i}
                      aria-pressed={category === c}
                      onClick={() => reset(category === c ? null : c)}
                    >
                      {c} {count}
                    </button>
                  ) : null
                })}
              </div>
              <div className="evidence-columns">
                <span>Variable</span>
                <span>Inferred category</span>
                <span>Files</span>
              </div>
              <div className="env-list evidence-results">
                {visible.map((v) => (
                  <button
                    key={v.name}
                    aria-label={'Inspect ' + v.name}
                    data-tone={categories.indexOf(v.category)}
                    aria-pressed={v === active}
                    onClick={(event) => {
                      pick(v.name)
                      showDetails(event.currentTarget)
                    }}
                  >
                    <span>{v.name}</span>
                    <span className="env-category">{v.category}</span>
                    <svg height="6" width="100%" aria-hidden="true">
                      <rect width="100%" height="6" rx="3" fill="currentColor" opacity=".14" />
                      <rect
                        width={(100 * v.files.size) / peak + '%'}
                        height="6"
                        rx="3"
                        fill="currentColor"
                      />
                    </svg>
                    <b>
                      {v.files.size} {v.files.size === 1 ? 'file' : 'files'}
                    </b>
                  </button>
                ))}
                {!visible.length && (
                  <p role="status" className="feedback-filter">
                    No matching variables.
                    <button
                      className="reset-query"
                      onClick={() => {
                        search('')
                        reset(null)
                      }}
                    >
                      Clear search
                    </button>
                  </p>
                )}
              </div>
              <Pages
                page={page}
                total={rows.length}
                size={8}
                what="variables"
                move={(p) => {
                  move(p)
                  pick('')
                }}
              />
            </div>
            {active && <Usage key={active.name} item={active} reveal={reveal} />}
          </div>
        </>
      )}
      <details className="evidence-notes">
        <summary>How ARCHON identifies variables</summary>
        <p>
          Categories are inferred from names. Bars compare the number of files reading each
          variable.
        </p>
        <p>
          ARCHON detects direct environment lookups and example key names. Values are excluded.
          ARCHON does not check your machine’s environment.
        </p>
      </details>
    </section>
  )
}
