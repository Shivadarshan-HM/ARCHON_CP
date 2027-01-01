import { useMemo, useRef, useState, useEffect, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Boxes,
  ChartColumn,
  Check,
  ChevronRight,
  FileCode2,
  FlaskConical,
  Focus,
  Layers,
  List,
  Maximize,
  Minimize,
  Network,
  Search,
  Waypoints,
  X,
} from 'lucide-react'
import type { MapData } from './model'
import type { BrowserSnapshot } from '../engine/types'
import { networkIndex, layout, walk, nameOf, testFile, heat } from './networkModel'
import { NetworkGraph } from './NetworkGraph'

type Scope = { label: string; files: string[] }
type Props = {
  graph: MapData
  snapshot: BrowserSnapshot
  back: () => void
  inspect: (path: string, line?: number) => void
  children: ReactNode
}
const empty: string[] = []
export function DependencyNetwork({ graph, snapshot, back, inspect, children }: Props) {
  const [compact, setCompact] = useState(() => window.innerWidth <= 620)
  useEffect(() => {
    const media = window.matchMedia('(max-width:620px)')
    function resized() {
      setCompact(media.matches)
      move(0)
    }
    media.addEventListener('change', resized)
    return () => media.removeEventListener('change', resized)
  }, [])
  const net = useMemo(() => networkIndex(graph, snapshot.evidence.findings), [graph, snapshot])
  const [scopes, push] = useState<Scope[]>([])
  const files = scopes.at(-1)?.files ?? net.paths
  const [active, pick] = useState(net.paths[0] ?? '')
  const [mode, setMode] = useState('3D')
  const [layers, layer] = useState(true),
    [groups, group] = useState(true),
    [hot, heatmap] = useState(true)
  const [trace, toggle] = useState(true),
    [indirect, depth] = useState(false)
  const [route, path] = useState<string[]>(empty)
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [inspector, show] = useState(true)
  const [mobile, details] = useState(false)
  const [focus, focusOn] = useState(false)
  const [full, fullscreen] = useState(false)
  const [limit, more] = useState(40)
  const [rowLimit, rows] = useState(80)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
    const update = () => fullscreen(document.fullscreenElement === root.current)
    const exit = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        focusOn(false)
        details(false)
        search('')
      }
    }
    document.addEventListener('fullscreenchange', update)
    document.addEventListener('keydown', exit)
    return () => {
      document.removeEventListener('fullscreenchange', update)
      document.removeEventListener('keydown', exit)
    }
  }, [])
  const upward = useMemo(() => walk(active, net.incoming), [active, net])
  const downward = useMemo(() => walk(active, net.outgoing), [active, net])
  const tests = useMemo(() => [...upward.direct, ...upward.indirect].filter(testFile), [upward])
  const [grid, resizeGrid] = useState({ cols: 6, rows: 4 })
  const scene = useMemo(
    () =>
      layout(
        net,
        files,
        active,
        layers,
        groups,
        route,
        page,
        compact,
        grid,
        trace && indirect ? [upward, downward] : undefined,
      ),
    [
      net,
      files,
      active,
      layers,
      groups,
      route,
      page,
      compact,
      grid,
      trace,
      indirect,
      upward,
      downward,
    ],
  )
  const matches = useMemo(
    () =>
      query ? net.paths.filter((p) => p.toLowerCase().includes(query.trim().toLowerCase())) : files,
    [net, files, query],
  )
  const file = graph.nodes.get(active)
  const definitions = useMemo(
    () => snapshot.source_analysis.find((f) => f.path === active)?.symbols ?? [],
    [snapshot, active],
  )
  const layerName = net.layer.get(active)
  function select(p: string, global = false) {
    if (global || !files.includes(p)) push([])
    pick(p)
    path(empty)
    move(0)
    search('')
    depth(false)
    more(40)
    show(true)
    details(true)
  }
  function enter(label: string, paths: string[]) {
    if (paths.length === 1) {
      select(paths[0])
      return
    }
    if (paths.length === files.length) {
      group(false)
      setMode('List')
    } else push((prev) => [...prev, { label, files: paths }])
    if (!paths.includes(active)) pick(paths[0])
    depth(false)
    move(0)
    path(empty)
    search('')
    rows(80)
    more(40)
    details(false)
  }
  function reset(n: number) {
    push((prev) => prev.slice(0, n))
    move(0)
    path(empty)
    search('')
    rows(80)
    details(false)
  }
  function follow(p: string, incoming: boolean) {
    const chain = incoming ? upward.path(p).reverse() : downward.path(p)
    path(chain)
    depth(chain.length > 2)
    push([])
    move(0)
    toggle(true)
    details(false)
    setMode(mode === 'List' ? '3D' : mode)
  }
  function source(p: string, line?: number) {
    focusOn(false)
    if (document.fullscreenElement === root.current) void document.exitFullscreen()
    inspect(p, line)
  }
  function links(title: string, list: string[], incoming: boolean, tests = false) {
    const seen = new Set<string>(),
      repeated = new Set<string>()
    for (const p of list) {
      const name = nameOf(p)
      if (seen.has(name)) repeated.add(name)
      seen.add(name)
    }
    return (
      <section className="net-links">
        <b>{title}</b>
        {!list.length && <small>None detected</small>}
        {list.slice(0, limit).map((p) => (
          <div key={p}>
            <button title={p} onClick={() => select(p)}>
              {tests ? <FlaskConical /> : <FileCode2 />}
              <span>{repeated.has(nameOf(p)) ? p : nameOf(p)}</span>
            </button>
            <button
              title={'Trace ' + p}
              aria-label={'Trace ' + p}
              onClick={() => follow(p, incoming)}
            >
              <Waypoints />
            </button>
          </div>
        ))}
        {list.length > limit && (
          <button onClick={() => more(limit + 40)}>Show more ({list.length - limit})</button>
        )}
      </section>
    )
  }
  function list(items: string[]) {
    return (
      <div className="net-files">
        {items.slice(0, rowLimit).map((p) => (
          <button
            key={p}
            aria-pressed={p === active}
            title={p}
            onClick={() => {
              select(p, !!query)
              if (query) setMode('3D')
            }}
          >
            <i data-degree={hot ? heat(net.degree.get(p)!, net.cuts) : 1} />
            <span>{p}</span>
            <small>
              {net.layer.get(p)} · {net.degree.get(p)} links
            </small>
          </button>
        ))}
        {!items.length && <p>No matching files</p>}
        {items.length > rowLimit && (
          <button onClick={() => rows(rowLimit + 80)}>Show more ({items.length - rowLimit})</button>
        )}
      </div>
    )
  }
  const hierarchy = mode === 'Hierarchy'
  const modes = [
    ['2D', Network],
    ['3D', Boxes],
    ['List', List],
  ] as const
  return (
    <section
      className="net-view"
      data-focus={focus}
      ref={root}
      tabIndex={-1}
      aria-label="Advanced 3D architecture"
    >
      <div className="studio-heading">
        <div>
          <h2>Advanced 3D architecture</h2>
          <div className="net-crumb">
            <button onClick={() => reset(0)}>{snapshot.repository.name}</button> / Dependency
            network
            {scopes.map((s, i) => (
              <button key={i} onClick={() => reset(i + 1)}>
                <ChevronRight />
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="net-modes">
          {modes.map(([label, Icon]) => (
            <button
              key={label}
              aria-pressed={mode === label}
              onClick={() => {
                setMode(label)
                search('')
                details(false)
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
          <button
            className="detail-back"
            onClick={() => {
              if (hierarchy) setMode('3D')
              else if (scopes.length) reset(scopes.length - 1)
              else back()
            }}
          >
            <ArrowLeft />
            Back
          </button>
        </div>
      </div>
      {hierarchy ? (
        <div className="studio-detail net-hierarchy">
          <div className="detail-content">{children}</div>
        </div>
      ) : (
        <div className="net-board" data-open={inspector} data-mobile={mobile}>
          <div className="net-map">
            <div className="net-tools">
              <button
                aria-pressed={layers}
                title="Group by inferred role from routes, models and paths"
                onClick={() => layer(!layers)}
              >
                <Layers />
                Layers{layers && <Check />}
              </button>
              <button
                aria-pressed={groups}
                title="Group by imports and directory"
                onClick={() => {
                  group(!groups)
                  move(0)
                }}
              >
                <Network />
                Clusters{groups && <Check />}
              </button>
              <button
                aria-pressed={hot}
                title="Number of distinct connected files"
                onClick={() => heatmap(!hot)}
              >
                <ChartColumn />
                Heatmap{hot && <Check />}
              </button>
              <span />
              <button
                title="Find file"
                aria-label="Find file"
                onClick={() => {
                  search(query ? '' : ' ')
                  rows(80)
                }}
              >
                <Search />
              </button>
              <button
                title="Focus view"
                aria-label="Focus view"
                aria-pressed={focus}
                onClick={() => focusOn(!focus)}
              >
                <Focus />
              </button>
              {document.fullscreenEnabled && (
                <button
                  title="Fullscreen"
                  aria-label="Fullscreen"
                  onClick={() => {
                    if (full) void document.exitFullscreen()
                    else void root.current?.requestFullscreen().catch(() => focusOn(true))
                  }}
                >
                  {full ? <Minimize /> : <Maximize />}
                </button>
              )}
            </div>
            {query && (
              <div className="net-search">
                <label>
                  <Search />
                  <input
                    autoFocus
                    aria-label="Search all files"
                    placeholder="Search all files"
                    value={query === ' ' ? '' : query}
                    onChange={(e) => {
                      search(e.target.value || ' ')
                      rows(80)
                    }}
                  />
                  <button aria-label="Close search" onClick={() => search('')}>
                    <X />
                  </button>
                </label>
                {list(matches)}
              </div>
            )}
            {!files.length ? (
              <p className="net-empty">No analyzed files in this repository.</p>
            ) : mode === 'List' ? (
              list(files)
            ) : (
              <>
                <NetworkGraph
                  compact={compact}
                  scene={scene}
                  flat={mode === '2D'}
                  active={active}
                  tracing={trace}
                  route={route}
                  hot={hot}
                  choose={(b) =>
                    b.files.length === 1 ? select(b.files[0]) : enter(b.label, b.files)
                  }
                  enter={enter}
                  resizeGrid={resizeGrid}
                  page={Math.min(page, scene.pages - 1)}
                  move={move}
                />
              </>
            )}
            <div className="net-foot">
              <button onClick={() => setMode('Hierarchy')}>
                Hierarchy <ArrowUpRight />
              </button>
              <small title="Layers inferred from paths and findings. Connections use resolved imports only.">
                {files.length} files ·{' '}
                {trace && scene.shown < scene.total
                  ? scene.shown + '/' + scene.total + ' trace links · '
                  : ''}
                {snapshot.coverage.partial ? 'Partial coverage' : 'Resolved imports'}{' '}
                {mode === '3D' ? '· Drag to orbit' : ''}
              </small>
              <button
                className="net-open"
                onClick={() => {
                  show(true)
                  details(true)
                }}
              >
                Trace <ChevronRight />
              </button>
            </div>
          </div>
          {inspector && (
            <aside className="net-inspector">
              <div className="net-heading">
                Dependency trace
                <button
                  aria-label="Close trace"
                  onClick={() => {
                    show(false)
                    details(false)
                  }}
                >
                  <X />
                </button>
              </div>
              {file && (
                <>
                  <div className="net-identity">
                    <span>
                      {(file.name.includes('.') ? file.name.split('.').pop()! : '')
                        .slice(0, 4)
                        .toUpperCase() || <FileCode2 />}
                    </span>
                    <div>
                      <strong title={active}>{file.name}</strong>
                      <small>{active}</small>
                      <small>
                        {layerName} · {file.languages.join(', ')}
                      </small>
                    </div>
                  </div>
                  <div className="net-count">
                    <span>
                      <b>{upward.direct.length}</b>Imported by
                    </span>
                    <span>
                      <b>{downward.direct.length}</b>Imports
                    </span>
                  </div>
                  <button
                    className="net-active"
                    aria-pressed={trace}
                    onClick={() => {
                      toggle(!trace)
                      path(empty)
                    }}
                  >
                    <Waypoints />
                    {trace ? 'Trace active' : 'Trace dependencies'}
                    {trace && <Check />}
                  </button>
                  <div className="net-depth">
                    {['Direct', 'Indirect'].map((v, i) => (
                      <button
                        key={v}
                        aria-pressed={indirect === !!i}
                        onClick={() => {
                          depth(!!i)
                          toggle(true)
                          move(0)
                          more(40)
                          path(empty)
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <div className="net-scroll" key={active + indirect + route.length}>
                    {route.length > 0 && (
                      <section className="net-links">
                        <b>Import path · {route.length - 1} hops</b>
                        {route.slice(0, limit).map((p, i) => {
                          const line = net.outgoing.get(p)?.get(route[i + 1])
                          return (
                            <div key={p}>
                              <button title={p} onClick={() => select(p)}>
                                {i + 1}. <span>{nameOf(p)}</span>
                              </button>
                              {line && snapshot.capabilities.sourceExcerpts && (
                                <button title="Open import line" onClick={() => source(p, line)}>
                                  L{line}
                                </button>
                              )}
                            </div>
                          )
                        })}
                        {route.length > limit && (
                          <button onClick={() => more(limit + 40)}>More steps</button>
                        )}
                        <button onClick={() => path(empty)}>Clear path</button>
                      </section>
                    )}
                    {links('Imported by', indirect ? upward.indirect : upward.direct, true)}
                    {links('Imports', indirect ? downward.indirect : downward.direct, false)}
                    {links('Related tests', tests, true, true)}
                    {!!definitions.length && (
                      <section className="net-links">
                        <b>Definitions</b>
                        {definitions.slice(0, limit).map((symbol, i) => (
                          <div key={i}>
                            <button
                              disabled={!snapshot.capabilities.sourceExcerpts}
                              title={symbol.name}
                              onClick={() => source(active, symbol.line)}
                            >
                              <span>{symbol.name}</span> L{symbol.line}
                            </button>
                          </div>
                        ))}
                        {definitions.length > limit && (
                          <button onClick={() => more(limit + 40)}>Show more</button>
                        )}
                      </section>
                    )}
                  </div>
                  <button
                    className="net-source"
                    disabled={!snapshot.capabilities.sourceExcerpts}
                    onClick={() => source(active)}
                  >
                    View source <ArrowUpRight />
                  </button>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  )
}
