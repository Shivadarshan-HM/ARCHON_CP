import { DataOverview } from './DataOverview'
import type { symbolGraph } from '../symbols/model'
import type { Target } from '../impact/model'
import { memo, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  FileText,
  KeyRound,
  Link2,
  PanelRight,
  RotateCcw,
  Search,
  Table2,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { Session } from '../engine/types'
import { Pager } from '../MapPager'
import { useMapModel } from '../useMapModel'
import { findTables, schemaGraph, type Entity, type Edge } from './model'

type Props = {
  initial?: import('../engine/types').Finding
  session: Session
  inspect: (path: string, line?: number) => void
  advanced: () => void
}
type Graph = ReturnType<typeof schemaGraph>
const filters = ['All tables', 'Linked', 'Unresolved'] as const
const identity = (n: Entity) => JSON.stringify([n.path, n.line, n.schema.table])
const fieldCount = (n: Entity) =>
  n.schema.columns.length +
  (n.schema.limited ? '+' : '') +
  (n.schema.columns.length === 1 ? ' field' : ' fields')

// Each band has a circular cap and a ring of vertical faces in the same 3D space as the base.
const Cylinder = memo(function Cylinder() {
  return (
    <span className="schema-cylinder" aria-hidden="true">
      {[0, 1, 2].map((level) => (
        <span
          className="schema-band"
          key={level}
          style={{ transform: 'translateZ(' + (level * 8 + 7) + 'cqh)' }}
        >
          {Array.from({ length: 48 }, (_, i) => (
            <span
              key={i}
              style={{
                transform: 'rotateZ(' + i * 7.5 + 'deg) translateY(-14cqh) rotateX(90deg)',
                filter:
                  'brightness(' +
                  (1 + 0.22 * Math.cos((i * Math.PI) / 12) + 0.09 * Math.sin((i * Math.PI) / 4)) +
                  ')',
              }}
            />
          ))}
          <b />
        </span>
      ))}
    </span>
  )
})
function TableIcon({ node }: { node: Entity }) {
  return (
    <span
      className="schema-icon"
      data-color={(node.schema.table.length + node.schema.table.charCodeAt(0)) % 4}
    >
      <Table2 />
    </span>
  )
}
function relation(edge: Edge, node: Entity) {
  const target = edge.column.reference?.target?.split('.')[1] ?? '?'
  const out = edge.source === node
  return {
    related: out ? edge.target : edge.source,
    field: out ? target : edge.column.name,
    label: out ? edge.column.name + ' \u2192 ' + target : target + ' \u2190 ' + edge.column.name,
  }
}
function Relationships({
  node,
  graph,
  list,
  choose,
  closed,
  show,
}: {
  node: Entity
  graph: Graph
  list: boolean
  choose: (n: Entity) => void
  closed: boolean
  show: () => void
}) {
  const { model, zoom, controls } = useMapModel(undefined, <Cylinder />)
  const edges = useMemo(
    () => [
      ...graph.outgoing.get(node)!,
      ...graph.incoming.get(node)!.filter((e) => e.source !== node),
    ],
    [node, graph],
  )
  const [index, move] = useState(0)
  const shown = edges.slice(index, index + 2)
  return (
    <div className="api-map">
      <div className="api-caption">
        {list ? 'Relationships' : 'Relationship map'}
        {!list && <Pager what="links" index={index} total={edges.length} size={2} move={move} />}
        {closed && (
          <button aria-label="Show table details" onClick={show}>
            <PanelRight />
          </button>
        )}
      </div>
      {list ? (
        <div className="schema-list">
          <b>{node.schema.table}</b>
          {!edges.length && <p>No declared relationships.</p>}
          {edges.slice(index, index + 2).map((edge, i) => {
            const { related } = relation(edge, node)
            return (
              <button key={i} disabled={!related} onClick={() => related && choose(related)}>
                <span>
                  {edge.source.schema.table}.{edge.column.name} &rarr;{' '}
                  {edge.column.reference?.target ?? 'Unknown target'}
                  <small>
                    {edge.reason ??
                      (edge.source === edge.target ? 'Self-reference' : related?.path)}
                  </small>
                </span>
                <ChevronRight />
              </button>
            )
          })}
          <Pager what="links" index={index} total={edges.length} size={2} move={move} />
        </div>
      ) : (
        <>
          <div className="api-stage">
            <div
              className="api-flow"
              style={{
                transform: 'scale(' + zoom / 100 + ')',
                transformOrigin: zoom > 100 ? 'left top' : 'center',
                width: zoom > 100 ? 10000 / zoom + '%' : '100%',
              }}
            >
              {model}
              <button className="api-framework" onClick={show} title={node.schema.table}>
                {node.schema.table}
              </button>
              {!shown.length ? (
                <p>No declared relationships.</p>
              ) : (
                <>
                  <svg
                    className="usage-branches"
                    key={index}
                    viewBox="0 0 300 80"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {shown.map((edge, i) => {
                      const x = ((i + 0.5) * 300) / shown.length
                      return (
                        <g key={i} className={edge.reason ? 'unmatched' : ''}>
                          <path
                            d={'M150 0 C150 53 ' + x + ' 15 ' + x + ' 74'}
                            vectorEffect="non-scaling-stroke"
                          />
                          <circle cx={x} cy="74" r="3" />
                        </g>
                      )
                    })}
                  </svg>
                  <div className="schema-targets">
                    {shown.map((edge, i) => {
                      const { related, field, label } = relation(edge, node)
                      return (
                        <div key={i}>
                          <small title={label}>{label}</small>
                          <button
                            disabled={!related}
                            title={related ? related.path + ':' + related.line : edge.reason}
                            onClick={() => related && choose(related)}
                          >
                            <b>
                              {related ? <TableIcon node={related} /> : <TriangleAlert />}
                              <span>{related?.schema.table ?? 'Unresolved'}</span>
                            </b>
                            <span>
                              {related?.schema.columns.some(
                                (c) => c.name === field && c.primary,
                              ) ? (
                                <KeyRound />
                              ) : (
                                <Link2 />
                              )}
                              <span>
                                {edge.reason ??
                                  (edge.source === edge.target ? 'Self-reference' : field)}
                              </span>
                            </span>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
          {controls}
          <small className="schema-drag">
            <RotateCcw />
            Drag to rotate
          </small>
        </>
      )}
    </div>
  )
}
function Details({
  node,
  inspect,
  available,
  close,
}: {
  node: Entity
  inspect: Props['inspect']
  available: boolean
  close: () => void
}) {
  const [keys, only] = useState(false)
  const [offset, move] = useState(0)
  const [line, focus] = useState(node.line)
  const fields = keys
    ? node.schema.columns.filter((c) => c.primary || c.reference)
    : node.schema.columns
  return (
    <div className="api-details">
      <div className="api-caption">
        Table details
        <button aria-label="Close table details" onClick={close}>
          <X />
        </button>
      </div>
      <div className="api-path">
        <TableIcon node={node} />
        {node.schema.table}
      </div>
      <dl>
        <dt>Model</dt>
        <dd>{node.name}</dd>
        <dt>Framework</dt>
        <dd>
          {node.basis?.replace(/ (declarative base and table name|declaration)$/, '') || 'Unknown'}
        </dd>
      </dl>
      <div className="api-caption">
        Fields <small>{fields.length}</small>
        <button
          className="schema-keys"
          aria-pressed={keys}
          onClick={() => {
            only(!keys)
            move(0)
            focus(node.line)
          }}
        >
          Keys only
        </button>
      </div>
      {node.schema.limited && <small>Partial field coverage</small>}
      {!fields.length && <small>No matching fields detected.</small>}
      {fields.slice(offset, offset + 5).map((c, i) => (
        <button
          className="schema-field"
          key={offset + i}
          aria-pressed={line === c.line}
          title={c.reference?.target ?? 'Line ' + c.line}
          onClick={() => focus(c.line)}
        >
          <b>{c.name}</b>
          <span>
            {c.primary && <strong>PK</strong>}
            {c.reference && <strong className="foreign">FK</strong>}
          </span>
          <span>{c.type ?? 'Unknown'}</span>
        </button>
      ))}
      <Pager what="fields" index={offset} total={fields.length} size={5} move={move} />
      <div className="api-caption">Source evidence</div>
      <button
        className="usage-site"
        aria-pressed="true"
        disabled={!available}
        onClick={() => inspect(node.path, line)}
      >
        <FileText />
        <span>{node.path}</span>
        <small>Line {line}</small>
        <ChevronRight />
      </button>
      {available ? (
        <button className="api-link" onClick={() => inspect(node.path, line)}>
          Open source <ArrowUpRight />
        </button>
      ) : (
        <p>Source unavailable in this session.</p>
      )}
      {line !== node.line && (
        <button className="schema-reset" onClick={() => focus(node.line)}>
          Model declaration
        </button>
      )}
    </div>
  )
}
export function DataDashboard({
  initial,
  session,
  inspect,
  advanced,
  symbols,
  impact,
}: Props & { symbols: ReturnType<typeof symbolGraph>; impact: (target: Target) => void }) {
  const [overview, setOverview] = useState(!initial)
  const { repository, coverage, capabilities, evidence } = session.getRepositorySnapshot()
  const graph = useMemo(() => schemaGraph(evidence.findings), [evidence])
  const nodes = useMemo(() => {
    const degree = (n: Entity) =>
      graph.incoming.get(n)!.length +
      graph.outgoing.get(n)!.filter((e) => e.target && e.target !== n).length
    const rank = new Map(graph.nodes.map((n) => [n, degree(n)]))
    return [...graph.nodes].sort((a, b) => rank.get(b)! - rank.get(a)!)
  }, [graph])
  const [query, search] = useState('')
  const [filter, setFilter] = useState<string>(filters[0])
  const [selected, select] = useState<Entity | undefined>(() => nodes.find(n => n.schema === initial?.schema))
  const [list, setList] = useState(false)
  const [closed, hide] = useState(false)
  const [pane, view] = useState('Routes')
  const [page, turn] = useState(0)
  const results = useMemo(
    () =>
      findTables(nodes, '', query).filter(
        (n) =>
          filter === 'All tables' ||
          (filter === 'Linked'
            ? graph.incoming.get(n)!.length || graph.outgoing.get(n)!.some((e) => e.target)
            : graph.outgoing.get(n)!.some((e) => !e.target)),
      ),
    [nodes, query, filter, graph],
  )
  const problems = useMemo(
    () => results.flatMap((n) => graph.outgoing.get(n)!.filter((e) => !e.target)),
    [results, graph],
  )
  const node = selected ?? results[page]
  function reset(i = 0) {
    select(undefined)
    turn(i)
    view('Routes')
    hide(false)
  }
  function choose(n: Entity) {
    let i = results.indexOf(n)
    if (i < 0) {
      search('')
      setFilter(filters[0])
      i = nodes.indexOf(n)
    }
    turn(Math.floor(i / 40) * 40)
    select(n)
    hide(false)
    view('Map')
  }
  function show() {
    hide(false)
    view('Details')
  }
  const partial =
    coverage.partial ||
    evidence.limited ||
    nodes.some((n) => n.schema.limited) ||
    evidence.findings.some((f) => f.kind === 'model' && !f.schema)
  if (overview && node)
    return (
      <DataOverview
        snapshot={session.getRepositorySnapshot()}
        node={node}
        nodes={nodes}
        symbols={symbols}
        graph={graph}
        inspect={inspect}
        choose={choose}
        partial={partial}
        details={() => {
          setOverview(false)
          view('Routes')
        }}
        impact={impact}
        cylinder={<Cylinder />}
      />
    )
  return (
    <div className="api-screen variable-screen schema-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Data models</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / Schema {partial && ' - Partial analysis'}
          </div>
        </div>
        <div className="studio-switch">
          {node && <button onClick={() => setOverview(true)}>Overview</button>}
          {['Graph', 'List'].map((label, i) => (
            <button
              key={label}
              aria-pressed={list === !!i}
              onClick={() => {
                setList(!!i)
                if (node) view('Map')
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search tables, fields or files"
            placeholder="Search tables, fields or files"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {filters.map((v, i) => (
            <button
              key={v}
              data-kind={['', 'Connections', 'Credentials'][i]}
              aria-pressed={filter === v}
              onClick={() => {
                setFilter(v)
                reset()
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!node && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? 'Tables' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">
            Tables <small>{results.length}</small>
          </div>
          <div className="api-rows" key={JSON.stringify([filter, query, page])}>
            {results.slice(page, page + 40).map((n) => (
              <button
                key={identity(n)}
                aria-pressed={node === n}
                title={n.path + ':' + n.line}
                onClick={() => choose(n)}
              >
                <TableIcon node={n} />
                <span>
                  <b>{n.schema.table}</b>
                  <small>{n.path}</small>
                </span>
                <small>{fieldCount(n)}</small>
              </button>
            ))}
            {!node && (
              <p>
                {nodes.length ? 'No matching tables.' : 'No supported table declarations detected.'}
              </p>
            )}
            {problems.length > 0 && (
              <div className="schema-issues">
                <b>Unresolved {problems.length === 1 ? 'reference' : 'references'}</b>
                {problems.slice(0, 3).map((e, i) => (
                  <button key={i} title={e.reason} onClick={() => choose(e.source)}>
                    <TriangleAlert />
                    <span>
                      <b>
                        {e.source.schema.table}.{e.column.name}
                      </b>
                      <small>&rarr; {e.column.reference?.target ?? e.reason}</small>
                    </span>
                  </button>
                ))}
                {problems.length > 3 && (
                  <button onClick={advanced}>All {problems.length} unresolved references</button>
                )}
              </div>
            )}
          </div>
          <Pager what="tables" index={page} total={results.length} size={40} move={reset} />
          <button className="api-link" onClick={advanced}>
            Model evidence <ArrowUpRight />
          </button>
        </div>
        {node ? (
          <>
            <Relationships
              key={identity(node)}
              node={node}
              graph={graph}
              list={list}
              choose={choose}
              closed={closed}
              show={show}
            />
            {!closed && (
              <Details
                key={'details' + identity(node)}
                node={node}
                inspect={inspect}
                available={capabilities.sourceExcerpts}
                close={() => {
                  hide(true)
                  view('Map')
                }}
              />
            )}
          </>
        ) : (
          <div className="api-empty">Select a detected table to explore its relationships.</div>
        )}
      </div>
    </div>
  )
}
