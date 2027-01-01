import { useDensity } from './MapFrame'
import { Pages } from '../symbols/Pages'
import { DisplaySwitch, InspectorJump, type Display, ClusterList, colors } from './MapDisplay'
import { useMemo, useRef, useState } from 'react'
import { Boxes, Network, Search, ZoomIn, ZoomOut, ArrowUpRight } from 'lucide-react'
import { clusterLevel, createClusterIndex, type Grouping, type Range } from './clusters'
import { ClusterPlot, type Flow } from './ClusterPlot'
import { ModuleExplorer } from './ModuleExplorer'
import type { MapData } from './model'
import type { Symbols } from './moduleLevel'
import { shorten } from './Diagram'

type Step = Range & { name: string; selected: number }
type Props = {
  data: MapData
  repo: string
  symbols: Symbols
  partial: boolean
  display: Display
  setDisplay: (v: Display) => void
  reveal: (path: string, line?: number) => void
  close: () => void
}
export function ClusterMap({
  data,
  repo,
  symbols,
  partial,
  display,
  setDisplay,
  reveal,
  close,
}: Props) {
  const [flow, setFlow] = useState<Flow>('all')
  const [mode, groupBy] = useState<Grouping>('folders')
  const [stack, setStack] = useState<Step[]>([])
  const [selection, select] = useState(0)
  const density = useDensity()
  const [filesPage, turnPage] = useState(0)
  const [pair, setPair] = useState<[number, number] | 'outside'>()
  const [offset, jump] = useState(0)
  const [query, search] = useState('')
  const [module, open] = useState<string>()
  const heading = useRef<HTMLHeadingElement>(null)
  const root = useMemo(() => createClusterIndex(data, density), [data, density])
  const { order, level: overview } = root(mode)
  const scope = stack.at(-1)
  const start = scope?.start ?? 0,
    end = scope?.end ?? order.paths.length
  const level = useMemo(
    () =>
      start === 0 && end === order.paths.length
        ? overview
        : clusterLevel(data, order, { start, end }, density),
    [data, order, start, end, overview, density],
  )
  const { groups, links } = level
  const selected = Math.min(selection, groups.length - 1)
  const group = groups[selected]
  const size = group.end - group.start
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const paths: string[] = []
    for (let i = q ? start : group.start; i < (q ? end : group.end); i++) {
      const p = order.paths[i]
      if (!q || p.toLowerCase().includes(q)) paths.push(p)
    }
    return paths
  }, [order, start, end, group, query])
  function focus() {
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      if ((heading.current?.getBoundingClientRect().top ?? 0) < 0)
        heading.current?.closest('section')?.scrollIntoView()
    })
  }
  function choose(i: number) {
    turnPage(0)
    select(i)
    setPair(undefined)
    jump(0)
    search('')
  }
  function expand(i: number) {
    const g = groups[i]
    if (g.end - g.start === 1) {
      open(order.paths[g.start])
      return
    }
    setStack([...stack, { start: g.start, end: g.end, name: g.name, selected: i }])
    setFlow('all')
    choose(0)
    focus()
  }
  function up(depth: number) {
    setFlow('all')
    choose(stack[depth]?.selected ?? 0)
    setStack(stack.slice(0, depth))
    focus()
  }
  function change(next: Grouping) {
    if (next === mode) return
    groupBy(next)
    setStack([])
    setFlow('all')
    choose(0)
  }
  const filePage = Math.min(filesPage, Math.max(0, Math.ceil(results.length / 5) - 1))
  const evidence =
    pair === 'outside' ? level.boundary[selected] : pair ? (links[pair[0]]?.[pair[1]] ?? []) : []
  if (module !== undefined)
    return (
      <ModuleExplorer
        data={data}
        symbols={symbols}
        initial={module}
        repo={repo}
        partial={partial}
        display={display}
        setDisplay={setDisplay}
        reveal={reveal}
        close={() => {
          open(undefined)
          focus()
        }}
      />
    )
  return (
    <section className="architecture cluster-map" aria-label="Architecture clusters">
      <div className="map-bar">
        <h3 ref={heading} tabIndex={-1}>
          <Network size={18} />
          Architecture clusters
        </h3>
        <button className="module-open" onClick={() => open('')}>
          <Boxes size={16} />
          Explore module
        </button>
        <button className="module-close" onClick={close}>
          Standard map
        </button>
      </div>
      <div className="map-body">
        <div className="map-stage">
          <div>
            <div className="map-path">
              <div className="map-switch" role="group" aria-label="Group files by">
                <button aria-pressed={mode === 'folders'} onClick={() => change('folders')}>
                  Folders
                </button>
                <button aria-pressed={mode === 'imports'} onClick={() => change('imports')}>
                  Import proximity
                </button>
              </div>
              <DisplaySwitch display={display} setDisplay={setDisplay} />
            </div>
            <nav className="map-trail" aria-label="Cluster path">
              <button disabled={!scope} onClick={() => up(0)} title={repo}>
                {shorten(repo, 32)}
              </button>
              {stack.map((s, i) => (
                <button
                  key={i}
                  disabled={i === stack.length - 1}
                  onClick={() => up(i + 1)}
                  title={s.name}
                >
                  {shorten(s.name, 25)}
                </button>
              ))}
            </nav>
            <div className="cluster-stats" aria-live="polite">
              <span>
                <b>{end - start}</b> {end - start === 1 ? 'file' : 'files'}
              </span>
              <span>
                <b>{level.between}</b> imports between groups
              </span>
              <span>
                <b>{level.inside}</b> imports within groups
              </span>
              {!!scope && (
                <span>
                  <b>{level.outside}</b> outside this level
                </span>
              )}
            </div>
          </div>
          <div className="cluster-selection">
            <div role="status">
              <svg width="14" height="14" aria-hidden="true">
                <circle cx="7" cy="7" r="6" fill={colors[selected % colors.length]} />
              </svg>
              <strong title={group.name}>{group.name}</strong>
              <span>
                {display === 'List' || flow === 'all'
                  ? group.incoming + ' in / ' + group.outgoing + ' out'
                  : flow === 'in'
                    ? group.incoming + ' incoming'
                    : group.outgoing + ' outgoing'}
              </span>
            </div>
            {display !== 'List' && (
              <div className="map-switch" role="group" aria-label="Show import lines">
                {(['all', 'in', 'out'] as const).map((value) => (
                  <button key={value} aria-pressed={flow === value} onClick={() => setFlow(value)}>
                    {value === 'all' ? 'All links' : value === 'in' ? 'Incoming' : 'Outgoing'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {display === 'List' ? (
            <ClusterList level={level} selected={selected} select={choose} />
          ) : (
            <>
              <ClusterPlot
                key={mode + ':' + start + ':' + end}
                level={level}
                spatial={display === '3D'}
                flow={flow}
                selected={selected}
                select={choose}
                expand={expand}
              />
              {((flow === 'in' && !group.incoming) || (flow === 'out' && !group.outgoing)) && (
                <p className="flow-empty">
                  No {flow === 'in' ? 'incoming' : 'outgoing'} links to other groups at this level.
                </p>
              )}
            </>
          )}

          <div className="map-key">
            <InspectorJump />
            <button disabled={!scope} onClick={() => up(stack.length - 1)}>
              <ZoomOut size={16} />
              Collapse
            </button>
            <button onClick={() => expand(selected)}>
              <ZoomIn size={16} />
              {size === 1 ? 'Open file' : 'Expand group'}
            </button>
            <span>
              {display === 'List'
                ? 'Select a row to inspect its imports.'
                : flow === 'all'
                  ? 'Arrows follow imports. Thicker lines mean more imports.'
                  : flow === 'in'
                    ? 'Arrows point from other groups to the selection.'
                    : 'Arrows point from the selection to other groups.'}
            </span>
          </div>
        </div>
        <div className="map-detail" role="region" aria-label="Map details" tabIndex={-1}>
          <InspectorJump back />
          <small>
            {size === 1 ? 'FILE' : mode === 'folders' ? 'PATH GROUP' : 'IMPORT GROUP'} ·{' '}
            {selected + 1} / {groups.length}
          </small>
          <h4>{size === 1 ? order.paths[group.start] : group.name}</h4>
          <p>
            {size} {size === 1 ? 'file' : 'files'} · {group.incoming} in · {group.outgoing} out
          </p>
          <div className="cluster-connections">
            {groups.map((other, i) => {
              const out = links[selected][i].length,
                inc = links[i][selected].length
              if (!out && !inc) return null
              const button = (a: number, b: number, text: string) => (
                <button
                  aria-pressed={pair?.[0] === a && pair[1] === b}
                  aria-label={(i === selected ? 'Internal imports ' : '') + text + ' ' + other.name}
                  onClick={() => {
                    setPair([a, b])
                    jump(0)
                  }}
                >
                  {text}
                </button>
              )
              return (
                <div key={i}>
                  <svg width="10" height="10" aria-hidden="true">
                    <circle cx="5" cy="5" r="4" fill={colors[i % colors.length]} />
                  </svg>
                  <span title={other.name}>{i === selected ? 'Internal' : other.name}</span>
                  {i === selected ? (
                    button(i, i, String(out))
                  ) : (
                    <>
                      {' '}
                      {!!inc && button(i, selected, inc + ' in')}
                      {!!out && button(selected, i, out + ' out')}
                    </>
                  )}
                </div>
              )
            })}
          </div>
          {!group.internal && !group.incoming && !group.outgoing && (
            <p>No resolved imports at this level.</p>
          )}
          {!!group.outside && (
            <button
              className="map-reveal"
              aria-pressed={pair === 'outside'}
              onClick={() => {
                setPair('outside')
                jump(0)
              }}
            >
              Outside this level ({group.outside})
            </button>
          )}
          {pair && (
            <div className="map-proof">
              <small>Import evidence</small>
              {evidence.slice(offset, offset + 3).map((c, i) => (
                <button
                  key={offset + i}
                  title={c.source + ':' + c.line + ' → ' + c.target}
                  onClick={() => reveal(c.source, c.line)}
                >
                  <span>
                    {c.source}:{c.line} → {c.target}
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
              {evidence.length > 3 && (
                <div className="map-paging">
                  <button disabled={!offset} onClick={() => jump(offset - 3)}>
                    Prev
                  </button>
                  {offset + 1}–{Math.min(offset + 3, evidence.length)} / {evidence.length}
                  <button disabled={offset + 3 >= evidence.length} onClick={() => jump(offset + 3)}>
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
          <label className="search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Find file in current level"
              placeholder="Find file in this level"
              value={query}
              onChange={(e) => {
                turnPage(0)
                search(e.target.value)
              }}
            />
          </label>
          <div className="map-proof cluster-files">
            <small>{query.trim() ? 'Matches in level' : 'Selected files'}</small>
            {results.slice(filePage * 5, filePage * 5 + 5).map((path) => (
              <button key={path} title={path} onClick={() => open(path)}>
                <span>{path}</span>
                <ArrowUpRight size={14} />
              </button>
            ))}
            {!results.length && (
              <p role="status" className="feedback-filter">
                No matching files.{' '}
                {query && <button onClick={() => search('')}>Clear search</button>}
              </p>
            )}
            <Pages
              page={filePage}
              size={5}
              count={results.length}
              move={turnPage}
              name="cluster files"
            />
          </div>
          <p className="map-scope">
            {partial ? 'Partial coverage. ' : ''}
            {mode === 'folders'
              ? 'Wide folders are grouped by path range.'
              : 'Files are grouped by a breadth-first walk of resolved imports in either direction.'}{' '}
            Select a count to inspect its evidence.
          </p>
        </div>
      </div>
    </section>
  )
}
