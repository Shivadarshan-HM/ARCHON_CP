import { Feedback } from '../Feedback'
import { BackToResults, showDetails } from '../EvidenceNavigation'
import { useMemo, useState } from 'react'
import { Database, Search, ArrowRight, ArrowLeft, ArrowUpRight, Table2 } from 'lucide-react'
import type { Evidence } from '../engine/types'
import { schemaGraph, findTables, type Entity, type Edge } from './model'

type Reveal = (path: string, line: number) => void
type Props = {
  scope: string
  clear: () => void
  partial: boolean
  evidence: Evidence
  reveal: Reveal
}
function Pager({
  label,
  page,
  count,
  size,
  move,
}: {
  label: string
  page: number
  count: number
  size: number
  move: (n: number) => void
}) {
  return count <= size ? null : (
    <div className="data-pages">
      <button aria-label={'Previous ' + label} disabled={!page} onClick={() => move(page - 1)}>
        ‹
      </button>
      {page + 1} / {Math.ceil(count / size)}
      <button
        aria-label={'Next ' + label}
        disabled={(page + 1) * size >= count}
        onClick={() => move(page + 1)}
      >
        ›
      </button>
    </div>
  )
}
function Relations({
  entity,
  links,
  follow,
  reveal,
}: {
  entity: Entity
  links: Edge[]
  follow: (n: Entity) => void
  reveal: Reveal
}) {
  const [page, move] = useState(0)
  return (
    <div className="data-links">
      <small>Foreign keys · {links.length}</small>
      {!links.length && <p>No incoming or outgoing keys detected.</p>}
      {links.slice(page * 4, page * 4 + 4).map(({ source, column, target, reason }, i) => {
        const other = source === entity ? target : source
        const ref = column.reference!
        return (
          <div key={i}>
            <div className="key-direction">{source === entity ? 'Outgoing' : 'Incoming'}</div>
            <div className="data-pair">
              <code>
                {source.schema.table}.{column.name}
              </code>
              <ArrowRight size={15} />
              <code>{ref.target ?? 'Unknown'}</code>
            </div>
            {reason ? (
              <p className="data-warning">{reason}</p>
            ) : other === entity ? (
              <p>Self-reference</p>
            ) : (
              other && (
                <button onClick={() => follow(other)}>
                  Explore {other.schema.table}
                  <ArrowRight size={13} />
                </button>
              )
            )}
            <button className="data-source" onClick={() => reveal(source.path, ref.line)}>
              {source.path}:{ref.line}
              <ArrowUpRight size={14} />
            </button>
          </div>
        )
      })}
      <Pager label="relationships" page={page} count={links.length} size={4} move={move} />
    </div>
  )
}
function ModelHeader({ entity, reveal }: { entity: Entity; reveal: Reveal }) {
  const { schema, path, name, line } = entity
  return (
    <div className="model-heading">
      <h4>
        <Table2 size={18} />
        {schema.table}
      </h4>
      <button className="data-source" onClick={() => reveal(path, line)}>
        {name} · {path}:{line}
        <ArrowUpRight size={14} />
      </button>
      <button className="data-source" onClick={() => reveal(path, schema.tableLine)}>
        Table declaration · L{schema.tableLine}
      </button>
    </div>
  )
}

function Table({ entity, reveal }: { entity: Entity; reveal: Reveal }) {
  const [page, move] = useState(0)
  const { schema, path } = entity
  const [keysOnly, setKeysOnly] = useState(false)
  const columns = keysOnly ? schema.columns.filter((c) => c.primary || c.reference) : schema.columns
  return (
    <div className="data-fields">
      <div className="column-heading">
        <small>Columns · {columns.length}</small>
        {schema.columns.length > 0 && (
          <label>
            <input
              type="checkbox"
              checked={keysOnly}
              onChange={(event) => {
                setKeysOnly(event.target.checked)
                move(0)
              }}
            />
            Keys only
          </label>
        )}
      </div>
      {keysOnly && !columns.length && <p>No key columns detected.</p>}
      {!schema.columns.length && <p>No supported columns detected.</p>}
      {columns.slice(page * 8, page * 8 + 8).map((c, i) => (
        <button
          className="data-column"
          key={i}
          onClick={() => reveal(path, c.line)}
          title={'Open ' + path + ':' + c.line}
        >
          <span>{c.name}</span>
          {c.primary && <b title="Primary key">PK</b>}
          {c.reference && (
            <b className="foreign" title="Foreign key">
              FK
            </b>
          )}
          <em>{c.type ?? 'Unknown'}</em>
          <ArrowUpRight size={13} />
        </button>
      ))}
      <Pager label="columns" page={page} count={columns.length} size={8} move={move} />
    </div>
  )
}

export function DataMap({ scope, clear, partial, evidence, reveal }: Props) {
  const graph = useMemo(() => schemaGraph(evidence.findings), [evidence])
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const rows = useMemo(() => findTables(graph.nodes, scope, query), [graph, scope, query])
  const [trail, visit] = useState<Entity[]>([])
  const shown = rows.slice(page * 7, page * 7 + 7)
  const current = trail.at(-1) ?? shown[0]
  const outgoing = current ? graph.outgoing.get(current)! : []
  const incoming = current
    ? graph.incoming.get(current)!.filter((edge) => edge.source !== current)
    : []
  const incomplete =
    partial ||
    evidence.limited ||
    graph.nodes.some((n) => n.schema.limited) ||
    evidence.findings.some((f) => f.kind === 'model' && !f.schema)
  return (
    <section className="data-map evidence-view code-browser" aria-label="Data models" tabIndex={-1}>
      <div className="data-head">
        <h3>
          <Database size={18} /> Data models
        </h3>
        {!!scope && <button onClick={clear}>All model sources ×</button>}
        {graph.nodes.length > 0 && (
          <small>
            Repository · {graph.nodes.length} tables · {graph.matched} matched · {graph.unresolved}{' '}
            unresolved
          </small>
        )}
      </div>
      {scope && (
        <p>
          Source scope · <code>{scope}</code>
        </p>
      )}
      {incomplete && (
        <p className="data-warning">
          Partial model coverage. Some declarations or references may be missing.
        </p>
      )}
      {!graph.nodes.length ? (
        <Feedback tone="empty">No supported model or table declarations found in parsed files.</Feedback>
      ) : (
        <>
          <div className="data-grid code-grid">
            <div className="data-index evidence-results code-index">
              <label className="search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Search data models"
                  placeholder="Table, class, field or path"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    move(0)
                    visit([])
                  }}
                />
              </label>
              <small>Tables · {rows.length}</small>
              {shown.map((n) => (
                <button
                  key={n.path + ':' + n.line}
                  aria-pressed={n === current}
                  data-origin={trail[0] === n}
                  onClick={(event) => {
                    visit([n])
                    showDetails(event.currentTarget)
                  }}
                >
                  <span>
                    <Table2 size={15} aria-hidden="true" />
                    {n.schema.table}
                  </span>
                  <b>
                    {n.schema.columns.length} {n.schema.columns.length === 1 ? 'column' : 'columns'}
                  </b>
                  <em>
                    {n.path}:{n.line}
                  </em>
                </button>
              ))}
              <Pager
                label="tables"
                page={page}
                count={rows.length}
                size={7}
                move={(p) => {
                  move(p)
                  visit([])
                }}
              />
            </div>
            {current ? (
              <aside className="data-focus code-detail" aria-label="Selected table">
                <BackToResults />
                {trail.length > 1 && (
                  <button onClick={() => visit(trail.slice(0, -1))}>
                    <ArrowLeft size={14} />
                    Back to {trail.at(-2)?.schema.table}
                  </button>
                )}
                {!rows.includes(current) && <p>Related table outside current list filters.</p>}
                <ModelHeader entity={current} reveal={reveal} />
                <div className="data-diagram" key={current.path + ':' + current.line}>
                  <Table entity={current} reveal={reveal} />
                  <Relations
                    entity={current}
                    links={[...outgoing, ...incoming]}
                    reveal={reveal}
                    follow={(n) => visit([...(trail.length ? trail.slice(-31) : [current]), n])}
                  />
                </div>
              </aside>
            ) : (
              <div role="status" className="feedback-filter">
                <p>No matching tables. Try another name or path.</p>
                {query && (
                  <button
                    className="reset-query"
                    onClick={() => {
                      search('')
                      move(0)
                      visit([])
                    }}
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}
          </div>
          <details className="evidence-notes">
            <summary>How to read data models</summary>
            <p>
              PK means primary key. FK means foreign key. Select a column or source link to inspect
              its declaration.
            </p>
            <p>
              Arrows point from a foreign key to its named target. ARCHON matches declared table
              and column names across parsed files. Static matches cannot confirm a deployed
              database.
            </p>
          </details>
        </>
      )}
    </section>
  )
}
