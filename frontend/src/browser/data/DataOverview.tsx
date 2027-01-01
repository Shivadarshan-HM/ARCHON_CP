import { useState, useMemo, useRef, useEffect } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Database,
  KeyRound,
  Search,
  User,
  ShoppingBag,
  Star,
  IdCard,
  Table2,
} from 'lucide-react'
import { MapFrame } from '../files/FileMap'
import { Pager } from '../MapPager'
import type { BrowserSnapshot } from '../engine/types'
import type { Target } from '../impact/model'
import type { symbolGraph } from '../symbols/model'
import { findTables, type Entity, type schemaGraph } from './model'
import { meta, relationship, usageIndex, type Match } from './usage'

type Props = {
  snapshot: BrowserSnapshot
  nodes: Entity[]
  node: Entity
  graph: ReturnType<typeof schemaGraph>
  symbols: ReturnType<typeof symbolGraph>
  choose: (n: Entity) => void
  inspect: (path: string, line: number) => void
  impact: (target: Target) => void
  details: () => void
  partial: boolean
  cylinder: React.ReactNode
}
const base = (path: string) => path.split('/').at(-1)
function ModelNode({
  entity,
  choose,
  cylinder,
  position,
}: {
  entity: Entity
  choose: Props['choose']
  cylinder: React.ReactNode
  position: number
}) {
  const Icon = /profile/i.test(entity.name)
    ? IdCard
    : /user|account/i.test(entity.name)
      ? User
      : /order|cart/i.test(entity.name)
        ? ShoppingBag
        : /review/i.test(entity.name)
          ? Star
          : Table2
  return (
    <button
      className="dm-node"
      data-position={position}
      onClick={() => choose(entity)}
      title={entity.path + ':' + entity.line}
    >
      <span className="dm-object">
        <span>{cylinder}</span>
        <Icon />
      </span>
      <b>{entity.name}</b>
    </button>
  )
}
function ModelMap({ node, graph, snapshot, choose, cylinder, details }: Props) {
  const [offset, move] = useState(0)
  const edges = useMemo(
    () => [
      ...graph.incoming.get(node)!,
      ...graph.outgoing.get(node)!.filter((e) => e.target && e.target !== node),
    ],
    [node, graph],
  )
  const links = edges.slice(offset, offset + 3)
  return (
    <MapFrame
      title="How is it connected?"
      pager={
        <Pager what="relationships" total={edges.length} size={3} index={offset} move={move} />
      }
      legend={
        <div className="dm-key">
          <span>
            <b>1:1</b> One to one
          </span>
          <span>
            <b>1:N</b> One to many
          </span>
          <small>Declared keys</small>
        </div>
      }
    >
      <svg
        className="walk-lines"
        viewBox="0 0 600 500"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {links.map((_, i) => {
          const d = ['M300 238 Q108 238 108 120', 'M300 238 Q492 238 492 120', 'M300 240 V400'][i]
          return (
            <g key={i}>
              <path className="lit" d={d} />
              <path className="spark" d={d} pathLength={100} />
            </g>
          )
        })}
      </svg>
      <ModelNode entity={node} choose={details} cylinder={cylinder} position={0} />
      {links.map((edge, i) => {
        const other = edge.source === node ? edge.target! : edge.source
        const tag = relationship(edge, snapshot.dataFacts)
        return (
          <div key={i}>
            <ModelNode
              entity={other}
              choose={other === node ? details : choose}
              cylinder={cylinder}
              position={i + 1}
            />
            <button
              className="dm-cardinality"
              data-position={i + 1}
              title={
                edge.source.name + '.' + edge.column.name + ' → ' + edge.column.reference?.target
              }
              onClick={details}
            >
              {tag === '1:N' && edge.source === node ? 'N:1' : tag}
            </button>
          </div>
        )
      })}
      {!links.length && <div className="dm-empty">No resolved key relationships</div>}
    </MapFrame>
  )
}
function Panels(props: Props & { uses: Match[]; pane: string }) {
  const { snapshot, node, inspect, impact, graph, uses, details, pane } = props
  const [field, pick] = useState(() => {
    const touched = new Set(uses.flatMap((m) => m.usage.fields))
    return Math.max(
      0,
      node.schema.columns.findIndex((c) => !c.primary && touched.has(c.name)),
    )
  })
  const [page, turn] = useState(0)
  const [refPage, move] = useState(0)
  const columns = node.schema.columns
  const first = Math.floor(field / 5) * 5
  const selected = columns[field]
  const matches = useMemo(() => {
    if (!selected) return []
    const seen = new Set()
    return uses.filter((m) => {
      if (seen.has(m.usage) || !m.usage.fields.includes(selected.name)) return false
      seen.add(m.usage)
      return true
    })
  }, [uses, selected])
  const sources = useMemo(
    () =>
      Array.from(
        new Set([
          ...graph.incoming.get(node)!.map((e) => e.source.name),
          ...graph.outgoing.get(node)!.flatMap((e) => (e.target ? [e.target.name] : [])),
        ]),
      ),
    [node, graph],
  )
  const unread = graph.outgoing.get(node)!.filter((e) => !e.target).length
  const available = snapshot.capabilities.sourceExcerpts
  const current = matches[refPage]
  const framework = node.basis?.replace(/ declaration$| declarative base and table name$/, '')
  const source = (path: string, line: number) => available && inspect(path, line)
  function select(n: number) {
    pick(n)
    move(0)
  }
  return (
    <div className="api-board" data-pane={pane}>
      <div className="dm-left">
        <ModelMap {...props} />
        <section className="dm-impact">
          <h3>
            <i>5</i>What could a change affect?
            {!!columns.length && (
              <select
                aria-label="Impact field"
                value={field}
                onChange={(e) => select(Number(e.target.value))}
              >
                {columns.map((c, i) => (
                  <option key={i} value={i}>
                    {node.name}.{c.name}
                  </option>
                ))}
              </select>
            )}
          </h3>
          <div className="ri-body">
            {current ? (
              <>
                <div>
                  Renaming {selected.name} may affect {matches.length} detected{' '}
                  {matches.length === 1 ? 'operation' : 'operations'}.
                </div>
                <div className="dm-links">
                  {matches.slice(refPage, refPage + 2).map(({ usage: u }, i) => (
                    <button
                      disabled={!available}
                      title={u.path}
                      key={i}
                      onClick={() => source(u.path, u.line)}
                    >
                      {base(u.path)}:{u.line}
                      <ArrowUpRight />
                    </button>
                  ))}
                  <button
                    title={'Trace dependents of ' + (current.owner?.name ?? current.usage.path)}
                    onClick={() => impact(current.owner ?? current.usage.path)}
                  >
                    Explore change impact <ArrowRight />
                  </button>
                </div>
                <Pager
                  what="field matches"
                  index={refPage}
                  size={2}
                  total={matches.length}
                  move={move}
                />
              </>
            ) : (
              <>
                <span>
                  {selected
                    ? 'No matching operations detected for this field.'
                    : 'No fields detected.'}{' '}
                </span>
                <button onClick={() => impact(node.path)}>
                  Explore file impact <ArrowRight />
                </button>
              </>
            )}
          </div>
        </section>
      </div>
      <div className="api-details ri-details">
        <section>
          <h3>
            <i>1</i>What does this model represent?
          </h3>
          <div className="ri-body">
            <div className="ri-actions">
              <button
                disabled={!available}
                title={node.path}
                onClick={() => source(node.path, node.line!)}
              >
                {base(node.path)}:{node.line}
                <ArrowUpRight />
              </button>
              <button onClick={details} aria-label="Schema explorer">
                <Database />
                {framework} · Explorer
              </button>
            </div>
            <div>
              {node.name} has {columns.length} detected {columns.length === 1 ? 'field' : 'fields'}
              {columns.length
                ? ' including ' +
                  columns
                    .slice(0, 3)
                    .map((c) => c.name)
                    .join(', ')
                : ''}
              .
              {sources.length
                ? ' Linked to ' +
                  sources.slice(0, 3).join(', ') +
                  (sources.length > 3 ? ' and ' + (sources.length - 3) + ' more' : '') +
                  '.'
                : ''}{' '}
              {unread > 0 && <button onClick={details}>{unread} unresolved</button>}
            </div>
          </div>
        </section>
        <section>
          <h3>
            <i>2</i>What information does it store?
          </h3>
          <div className="ri-body">
            {columns.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Type</th>
                    <th>Constraints</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.slice(first, first + 5).map((c, i) => {
                    const extra = meta(snapshot.dataFacts, node, c)
                    const flags = [
                      c.primary ? 'Primary key' : '',
                      c.reference ? 'Foreign key' : '',
                      ...(extra?.flags ?? []),
                    ].filter(Boolean)
                    return (
                      <tr
                        key={i}
                        aria-selected={first + i === field}
                        onClick={() => select(first + i)}
                      >
                        <td>
                          <button
                            title={'Select ' + c.name + ' · Line ' + c.line}
                            onClick={() => select(first + i)}
                          >
                            {c.name}
                          </button>
                        </td>
                        <td>
                          <em>{extra?.type ?? c.type ?? 'Unknown'}</em>
                        </td>
                        <td>
                          {c.primary && <KeyRound />}
                          {flags.join(' · ') || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            ) : (
              <p>No supported fields detected.</p>
            )}
            <Pager what="fields" total={columns.length} size={5} index={first} move={select} />
          </div>
        </section>
        <section>
          <h3>
            <i>4</i>Where is this data used?
          </h3>
          <div className="ri-body">
            {!uses.length ? (
              <p>
                {snapshot.repository.origin === 'portable'
                  ? 'Reanalyze the repository to trace operations.'
                  : 'No supported database operations matched this model.'}
              </p>
            ) : (
              <>
                {uses.slice(page, page + 4).map(({ usage: u, route, owner, indirect }, i) => {
                  const [method, ...url] = (route?.label ?? '').split(' ')
                  return (
                    <div key={i} className="dm-op">
                      <b>{u.operation}</b>
                      {route ? (
                        <button
                          title={
                            (indirect ? 'Possible route via calls · ' : '') +
                            route.path +
                            ':' +
                            route.line
                          }
                          disabled={!available}
                          onClick={() => source(route.path, route.line!)}
                        >
                          <span data-method={method} className="api-badge">
                            {method}
                          </span>
                          {url.join(' ')}
                          {indirect ? ' · via calls' : ''}
                        </button>
                      ) : (
                        <small>No linked route</small>
                      )}
                      <button
                        title={u.path + ':' + u.line}
                        disabled={!available}
                        onClick={() => source(u.path, u.line)}
                      >
                        {owner ? owner.name + '()' : base(u.path) + ':' + u.line}
                        <ArrowUpRight />
                      </button>
                    </div>
                  )
                })}
                <small>Inferred from source</small>
                <Pager what="operations" total={uses.length} index={page} size={4} move={turn} />
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
export function DataOverview(props: Props) {
  const { snapshot, node, nodes, symbols, details, choose, partial } = props
  const [query, search] = useState('')
  const [pane, view] = useState('Map')
  const [offset, move] = useState(0)
  const [open, toggle] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) toggle(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  const index = useMemo(
    () => usageIndex(nodes, snapshot.evidence.findings, symbols, snapshot.dataFacts),
    [nodes, snapshot, symbols],
  )
  const rows = useMemo(() => findTables(nodes, '', query), [nodes, query])
  return (
    <div className="api-screen review-screen dm-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Data models</h2>
          <div className="studio-crumb">
            <span>
              {snapshot.repository.name} / {node.path}
            </span>
            {partial && ' · Partial coverage'}
          </div>
        </div>
        <div
          className="review-picker"
          ref={picker}
          onKeyDown={(e) => {
            if (e.key === 'Escape') toggle(false)
          }}
        >
          <button
            className="review-trigger"
            aria-label="Choose model"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <Search />
            <Database />
            <b>{node.name}</b>
            <ChevronDown />
          </button>
          {open && (
            <div className="review-menu">
              <div className="api-tools">
                <label>
                  <Search />
                  <input
                    autoFocus
                    aria-label="Search models"
                    type="search"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value)
                      move(0)
                    }}
                    placeholder="Search tables, fields or files"
                  />
                </label>
              </div>
              <div className="api-list">
                <div className="api-rows">
                  {rows.slice(offset, offset + 40).map((n, i) => (
                    <button
                      key={i}
                      aria-pressed={n === node}
                      onClick={() => {
                        choose(n)
                        toggle(false)
                      }}
                    >
                      {n.name}
                      <small>
                        {n.path}:{n.line}
                      </small>
                    </button>
                  ))}
                  {!rows.length && <p>No matching models.</p>}
                </div>
              </div>
              <Pager what="models" total={rows.length} index={offset} size={40} move={move} />
              <button onClick={details}>
                Schema explorer <ArrowUpRight />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="api-tabs">
        {['Map', 'Details'].map((v) => (
          <button key={v} onClick={() => view(v)} aria-pressed={pane === v}>
            {v}
          </button>
        ))}
      </div>
      <Panels
        key={JSON.stringify([node.path, node.line, node.name])}
        {...props}
        uses={index.get(node) ?? []}
        pane={pane}
      />
    </div>
  )
}
