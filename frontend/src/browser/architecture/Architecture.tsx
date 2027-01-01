import { useDensity } from './MapFrame'
import { DisplaySwitch, InspectorJump, type Display, BranchList } from './MapDisplay'
import { useMemo, useState, useRef } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowRight,
  ArrowUpRight,
  FolderTree,
  Network,
  Search,
  ChevronLeft,
  ChevronRight,
  Boxes,
} from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { ClusterMap } from './ClusterMap'
import { largeGraph } from './clusters'
import { ModuleExplorer } from './ModuleExplorer'
import type { Symbols } from './moduleLevel'
import { Hierarchy } from './Hierarchy'
import { ModuleInspector } from './ModuleInspector'
import {
  ancestors,
  inspectModule,
  type MapData,
  structure,
  neighborhood,
  parentOf,
  type Branch,
} from './model'
import { Orbit } from './OrbitView'
import { Diagram } from './Diagram'

type View = {
  folder: string
  focus: string
  page: number
  query: string
  offset: number
  scope: 'across' | 'incoming' | 'outgoing'
}
const home: View = { folder: '', focus: '', page: 0, query: '', offset: 0, scope: 'across' }
type Props = {
  browseFiles: () => void
  data: MapData
  symbols: Symbols
  showGuide: (scope: string) => void
  showImpact: (scope: string) => void
  showSymbols: (scope: string) => void
  showData: (scope: string) => void
  showHttp: (scope: string) => void
  showEnvironment: (scope: string) => void
  snapshot: BrowserSnapshot
  selected?: string
  select: (path: string) => void
  reveal: (path: string, line?: number) => void
}

export function Architecture({
  browseFiles,
  data,
  symbols,
  snapshot,
  selected,
  select,
  reveal,
  showHttp,
  showEnvironment,
  showData,
  showGuide,
  showImpact,
  showSymbols,
}: Props) {
  const [display, setDisplay] = useState<Display>(() =>
    window.matchMedia('(min-width: 720px)').matches ? '3D' : '2D',
  )
  const Renderer = display === 'List' ? BranchList : display === '3D' ? Orbit : Diagram
  const [clustered, cluster] = useState(() => largeGraph(data))
  const [exploring, explore] = useState(false)
  const launch = useRef<HTMLButtonElement>(null)
  const [view, setView] = useState(home)
  const [history, save] = useState<View[]>([])
  const [future, forward] = useState<View[]>([])
  const { offset, scope } = view
  const jump = (offset: number) => setView({ ...view, offset })
  const heading = useRef<HTMLHeadingElement>(null)
  const { folder, focus, page: currentPage, query } = view
  const tree = useMemo(
    () => (clustered ? null : structure(data, folder)),
    [data, folder, clustered],
  )
  const neighborhoodData = useMemo(
    () => neighborhood(data, clustered ? '' : focus),
    [data, focus, clustered],
  )
  const center = data.nodes.get(focus)
  const { symbolCount, tableCount, httpCount, envCount } = useMemo(() => {
    let symbolCount = 0,
      tableCount = 0,
      httpCount = 0
    if (clustered) return { symbolCount, tableCount, httpCount, envCount: 0 }
    const matches = (path: string) => (focus ? path === focus : path.startsWith(folder))
    for (const file of snapshot.source_analysis)
      if (matches(file.path)) symbolCount += file.symbols.length
    const variables = new Set<string>()
    for (const item of snapshot.evidence.findings) {
      if (!matches(item.path)) continue
      if (item.schema) tableCount++
      if (item.kind === 'variable') variables.add(item.label)
      if (item.kind === 'request' || item.kind === 'route') httpCount++
    }
    return { symbolCount, tableCount, httpCount, envCount: variables.size }
  }, [snapshot, focus, folder, clustered])
  const repo = snapshot.repository.name
  const items = center ? neighborhoodData.branches : (tree?.branches ?? [])
  const visible = useMemo(() => {
    const needle = query.toLowerCase()
    return needle
      ? items.filter(({ node }) => (center ? node.path : node.name).toLowerCase().includes(needle))
      : items
  }, [items, query, center])
  const density = useDensity()
  const pageSize = display === 'List' ? density * 2 : density
  const page = Math.min(currentPage, Math.max(0, Math.ceil(visible.length / pageSize) - 1))
  const rows = visible.slice(page * pageSize, (page + 1) * pageSize)
  const info = useMemo(
    () => (!clustered && folder && !center ? inspectModule(data, folder) : null),
    [data, folder, center, clustered],
  )
  if (!tree)
    return (
      <ClusterMap
        data={data}
        symbols={symbols}
        repo={repo}
        partial={
          snapshot.coverage.partial || !!snapshot.evidence.codeLimited || snapshot.evidence.limited
        }
        display={display}
        setDisplay={setDisplay}
        reveal={reveal}
        close={() => {
          cluster(false)
          requestAnimationFrame(() => heading.current?.focus())
        }}
      />
    )
  const citations = center
    ? neighborhoodData.citations
    : info && scope !== 'across'
      ? info[scope]
      : tree.crossLinks
  const sourceFile = center
    ? snapshot.source_analysis.find((file) => file.path === focus)
    : undefined
  const title = center?.name ?? (folder ? folder.slice(0, -1).split('/').at(-1)! : repo)
  const nearby =
    selected && selected.startsWith(folder)
      ? selected
      : (tree.branches.find((b) => b.node.kind === 'file')?.node.path ??
        snapshot.source_analysis.find((f) => f.path.startsWith(folder))?.path)
  function go(next: View, move: 'back' | 'forward' | 'open' = 'open') {
    if (move === 'back') {
      save(history.slice(0, -1))
      forward([...future, view])
    } else {
      save([...history.slice(-63), view])
      forward(move === 'forward' ? future.slice(0, -1) : [])
    }
    setView(next)
    if (next.focus) select(next.focus)
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      if ((heading.current?.getBoundingClientRect().top ?? 0) < 0)
        heading.current?.closest('.architecture')?.scrollIntoView()
    })
  }
  function enter({ node }: Branch) {
    openPath(node.path)
  }
  function openPath(path: string) {
    if (path.endsWith('/')) go({ ...home, folder: path })
    else go({ ...home, focus: path, folder: parentOf(path) })
  }
  if (exploring)
    return (
      <ModuleExplorer
        data={data}
        symbols={symbols}
        initial={focus || folder}
        repo={repo}
        partial={
          snapshot.coverage.partial || !!snapshot.evidence.codeLimited || snapshot.evidence.limited
        }
        display={display}
        setDisplay={setDisplay}
        reveal={reveal}
        close={() => {
          explore(false)
          requestAnimationFrame(() => launch.current?.focus())
        }}
      />
    )
  if (!data.nodes.size)
    return (
      <section className="architecture map-empty">
        <Boxes size={24} />
        <div>
          <h3 tabIndex={-1}>Architecture unavailable</h3>
          <p>No source files were parsed. Review the repository files for details.</p>
          <button
            className="review-files"
            onClick={browseFiles}
          >
            Review repository files
          </button>
        </div>
      </section>
    )
  return (
    <section className="architecture" aria-label="Architecture overview">
      <div className="map-bar">
        <h3 ref={heading} tabIndex={-1}>
          <Boxes size={19} />
          Architecture
        </h3>
        <button className="module-open" ref={launch} onClick={() => explore(true)}>
          <Boxes size={16} /> Explore module
        </button>
        <button
          className="cluster-toggle"
          onClick={() => {
            cluster(true)
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>('.cluster-map h3')?.focus(),
            )
          }}
        >
          <Network size={15} /> Clusters
        </button>
        <div className="map-switch">
          <button
            aria-pressed={!center}
            onClick={() => {
              if (center) go({ ...home, folder })
            }}
          >
            <FolderTree size={15} />
            Structure
          </button>
          <button
            aria-pressed={!!center}
            disabled={!nearby && !center}
            onClick={() => {
              if (!center && nearby) go({ ...home, focus: nearby, folder: parentOf(nearby) })
            }}
          >
            <Network size={15} />
            Imports
          </button>
        </div>
      </div>
      <div className="map-body">
        <div className="map-stage">
          <div>
            <div className="map-path">
              <button
                aria-label="Back in architecture"
                disabled={!history.length}
                onClick={() => go(history[history.length - 1], 'back')}
              >
                <ArrowLeft size={16} />
              </button>
              <button
                aria-label="Forward in architecture"
                disabled={!future.length}
                onClick={() => go(future[future.length - 1], 'forward')}
              >
                <ArrowRight size={16} />
              </button>
              <button
                aria-label="Up one level"
                disabled={!folder && !center}
                onClick={() => go({ ...home, folder: center ? folder : parentOf(folder) })}
              >
                <ArrowUp size={16} />
              </button>
              <button disabled={!folder && !center && !query && !page} onClick={() => go(home)}>
                Root
              </button>
              <Hierarchy data={data} current={focus || folder} open={openPath} />
              <DisplaySwitch display={display} setDisplay={setDisplay} />
            </div>
            {(focus || folder) && (
              <nav className="map-trail" aria-label="Architecture path">
                <button onClick={() => go(home)}>{repo}</button>
                {ancestors(folder).map((dir) => (
                  <button
                    key={dir}
                    title={dir}
                    aria-label={'Go to ' + dir}
                    disabled={!center && dir === folder}
                    onClick={() => openPath(dir)}
                  >
                    {dir.slice(parentOf(dir).length, -1)}
                  </button>
                ))}
                {focus && <span aria-current="page">{title}</span>}
              </nav>
            )}
          </div>
          {!items.length ? (
            <div className="map-empty">
              <Network size={23} />
              <p>
                {center?.internal
                  ? 'Only self-imports were resolved.'
                  : 'No resolved imports connect this file to another parsed file.'}
              </p>
            </div>
          ) : !visible.length ? (
            <div className="map-empty">
              <p>No nodes match your filter.</p>
            </div>
          ) : (
            <Renderer
              key={JSON.stringify([folder, focus, page])}
              rows={rows}
              label={title}
              note={
                center
                  ? center.languages[0]
                  : tree.total + (tree.total === 1 ? ' source file' : ' source files')
              }
              imports={!!center}
              onOpen={enter}
            />
          )}
          <div className="map-key">
            <InspectorJump />
            {display === 'List' ? (
              <span>Open a row to explore its contents or imports.</span>
            ) : center ? (
              <>
                <ArrowRight size={18} />
                Importer to imported file
              </>
            ) : (
              <>
                <span className="dash-sample" />
                Contains parsed files
              </>
            )}
            {visible.length > pageSize && (
              <div className="map-paging">
                <button
                  aria-label="Previous nodes"
                  disabled={!page}
                  onClick={() => setView({ ...view, page: page - 1 })}
                >
                  <ChevronLeft size={16} />
                </button>
                {page + 1} / {Math.ceil(visible.length / pageSize)}
                <button
                  aria-label="Next nodes"
                  disabled={(page + 1) * pageSize >= visible.length}
                  onClick={() => setView({ ...view, page: page + 1 })}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="map-detail" role="region" aria-label="Map details" tabIndex={-1}>
          <InspectorJump back />
          <small>{center ? 'FILE IMPORTS' : folder ? 'MODULE · FOLDER' : 'REPOSITORY'}</small>
          <h4>{title}</h4>
          {center ? (
            <>
              <p>
                {center.incoming} incoming · {center.outgoing} outgoing
                {center.internal ? ' · ' + center.internal + ' self' : ''}
              </p>
              {sourceFile && (
                <p>
                  {sourceFile.language} · {sourceFile.symbols.length} named definitions
                </p>
              )}
              <button className="map-reveal" onClick={() => reveal(focus)}>
                Inspect file <ArrowUpRight size={15} />
              </button>
            </>
          ) : (
            <>
              <p>
                {tree.total} parsed {tree.total === 1 ? 'file' : 'files'} · {tree.branches.length}{' '}
                {tree.branches.length === 1 ? 'node' : 'nodes'}
              </p>
              {info && <ModuleInspector info={info} folder={folder} open={openPath} />}
              <dl>
                <div>
                  <dt>Imports across nodes</dt>
                  <dd>{tree.crossing}</dd>
                </div>
                <div>
                  <dt>Within nodes</dt>
                  <dd>{tree.internal}</dd>
                </div>
                {!!folder && (
                  <div>
                    <dt>Outside this folder</dt>
                    <dd>{tree.boundary}</dd>
                  </div>
                )}
              </dl>
            </>
          )}
          {(focus || folder) && (
            <button className="map-reveal" onClick={() => showGuide(focus || folder)}>
              Guide this selection <ArrowUpRight size={15} />
            </button>
          )}
          {(focus || folder) && (
            <button className="map-reveal" onClick={() => showImpact(focus || folder)}>
              Check change impact <ArrowUpRight size={15} />
            </button>
          )}
          {symbolCount > 0 && (
            <button className="map-reveal" onClick={() => showSymbols(focus || folder)}>
              Explore symbols ({symbolCount})<ArrowUpRight size={15} />
            </button>
          )}
          {tableCount > 0 && (
            <button className="map-reveal" onClick={() => showData(focus || folder)}>
              Explore data models ({tableCount})<ArrowUpRight size={15} />
            </button>
          )}
          {envCount > 0 && (
            <button className="map-reveal" onClick={() => showEnvironment(focus || folder)}>
              Explore environment ({envCount})<ArrowUpRight size={15} />
            </button>
          )}
          {httpCount > 0 && (
            <button className="map-reveal" onClick={() => showHttp(focus || folder)}>
              Explore HTTP evidence · {httpCount}
              <ArrowUpRight size={15} />
            </button>
          )}
          {!!items.length && (
            <label className="search">
              <Search size={15} />
              <input
                aria-label="Filter map nodes"
                type="search"
                value={query}
                placeholder="Filter nodes"
                onChange={(e) => setView({ ...view, query: e.target.value, page: 0 })}
              />
            </label>
          )}
          <p className="map-help" aria-live="polite">
            {items.length > 0 &&
              `Showing ${rows.length} of ${visible.length}${query ? ' matching' : ''} nodes. `}
            {center
              ? 'Choose a file to follow its imports.'
              : 'Open a folder to see its contents or choose a file to trace imports.'}
          </p>
          {info && (
            <div className="scopes" role="group" aria-label="Folder import evidence">
              {(['across', 'incoming', 'outgoing'] as const).map((kind) => (
                <button
                  key={kind}
                  aria-pressed={scope === kind}
                  onClick={() => setView({ ...view, scope: kind, offset: 0 })}
                >
                  {kind === 'across' ? 'Across' : kind === 'incoming' ? 'Incoming' : 'Outgoing'}{' '}
                  {kind === 'across' ? tree.crossing : info[kind].length}
                </button>
              ))}
            </div>
          )}
          {info && !citations.length && (
            <p className="map-help">No resolved imports in this group.</p>
          )}
          {!!citations.length && (
            <div className="map-proof">
              <small>
                {center
                  ? 'IMPORT EVIDENCE'
                  : scope === 'incoming'
                    ? 'IMPORTED FROM OUTSIDE'
                    : scope === 'outgoing'
                      ? 'IMPORTS TO OUTSIDE'
                      : 'IMPORTS ACROSS NODES'}
              </small>
              {citations.slice(offset, offset + 3).map(({ source, line, target }, i) => (
                <button
                  key={i}
                  onClick={() => reveal(source, line)}
                  title={source + ':' + line + ' → ' + target}
                >
                  <span>
                    {source}:{line} → {target}
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
              {info && scope !== 'across' && (
                <div className="neighbors">
                  <small>Explore connected files</small>
                  {[
                    ...new Set(
                      citations
                        .slice(offset, offset + 3)
                        .map((c) => (scope === 'incoming' ? c.source : c.target)),
                    ),
                  ].map((path) => (
                    <button key={path} onClick={() => openPath(path)}>
                      {path}
                    </button>
                  ))}
                </div>
              )}
              {citations.length > 3 && (
                <div className="map-paging">
                  <button
                    aria-label="Previous citations"
                    disabled={!offset}
                    onClick={() => jump(offset - 3)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {offset + 1}–{Math.min(offset + 3, citations.length)} of {citations.length}
                  <button
                    aria-label="Next citations"
                    disabled={offset + 3 >= citations.length}
                    onClick={() => jump(offset + 3)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
          <p className="map-scope">
            {snapshot.coverage.partial ? 'Partial coverage. ' : ''}Based on parsed paths and static
            imports. Unresolved references are excluded.
          </p>
        </div>
      </div>
    </section>
  )
}
