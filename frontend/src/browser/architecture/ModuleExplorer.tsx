import { useDensity } from './MapFrame'
import { DisplaySwitch, InspectorJump, type Display, BranchList } from './MapDisplay'
import { useMemo, useRef, useState, useLayoutEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Boxes,
  Folder,
  Braces,
  FileCode2,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react'
import { label, type Entry } from '../symbols/model'
import { ancestors, parentOf, type MapData } from './model'
import { Diagram } from './Diagram'
import { Orbit } from './OrbitView'
import {
  location,
  moduleLevel,
  nodeFor,
  place,
  up,
  type Mode,
  type Place,
  type Symbols,
  type Target,
} from './moduleLevel'

type Props = {
  data: MapData
  symbols: Symbols
  initial: string
  repo: string
  partial: boolean
  display: Display
  setDisplay: (display: Display) => void
  reveal: (path: string, line?: number) => void
  close: () => void
}

export function ModuleExplorer({
  data,
  symbols,
  initial,
  repo,
  partial,
  display,
  setDisplay,
  reveal,
  close,
}: Props) {
  const [view, setView] = useState(() => place(initial))
  const [preview, setPreview] = useState('')
  const [past, setPast] = useState<Place[]>([])
  const [future, setFuture] = useState<Place[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const { target, mode, page: currentPage, query, proof } = view
  const path = location(target)
  const entry = typeof target === 'string' ? undefined : target
  const folder = !path || path.endsWith('/')
  const definitions = folder || entry ? 0 : (symbols.byFile.get(path)?.length ?? 0)
  const dir = folder ? path : parentOf(path)
  const links = mode === 'calls' || mode === 'imports'
  const title = entry ? label(entry) : path ? path.slice(parentOf(path).length) : repo
  const Renderer = display === 'List' ? BranchList : display === '3D' ? Orbit : Diagram
  const level = useMemo(
    () => moduleLevel(data, symbols, target, mode),
    [data, symbols, target, mode],
  )
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q
      ? level.items.filter((item) =>
          (item.name + ' ' + location(item.target) + ' ' + item.detail).toLowerCase().includes(q),
        )
      : level.items
  }, [level, query])
  const density = useDensity()
  const pageSize = display === 'List' ? density * 2 : density
  const page = Math.min(currentPage, Math.max(0, Math.ceil(visible.length / pageSize) - 1))
  const start = page * pageSize
  const chunk = visible.slice(start, start + pageSize)
  const rows = chunk.map((item, i) => nodeFor(item, start + i))
  const modes: Mode[] = folder
    ? ['contents', 'definitions']
    : entry
      ? ['definitions', 'calls']
      : ['definitions', 'imports']
  const captions = {
    contents: 'Contents',
    definitions: entry ? 'Members' : 'Definitions',
    imports: 'Imports',
    calls: 'Calls',
  }
  const notes = {
    contents: 'Direct children',
    definitions: entry
      ? 'Nested definitions'
      : folder
        ? 'All definitions below this folder'
        : 'Top-level definitions',
    imports: 'Importer to imported file',
    calls: 'Caller to callee',
  }
  const parents: Entry[] = []
  for (let parent = entry?.parent; parent; parent = parent.parent) parents.unshift(parent)
  useLayoutEffect(() => {
    setPreview('')
    heading.current?.focus({ preventScroll: true })
    const section = heading.current?.closest('section')
    if (section && section.getBoundingClientRect().top < 0) section.scrollIntoView()
  }, [target, mode])
  function go(next: Place, action: 'open' | 'back' | 'forward' = 'open') {
    if (action === 'back') {
      setPast(past.slice(0, -1))
      setFuture([...future, view])
    } else {
      setPast([...past.slice(-63), view])
      setFuture(action === 'forward' ? future.slice(0, -1) : [])
    }
    setView(next)
  }
  const open = (value: Target) => go(place(value))
  const change = (patch: Partial<Place>) => {
    setPreview('')
    setView({ ...view, ...patch })
  }
  return (
    <section className="architecture module-explorer" aria-label="Module explorer">
      <div className="map-bar">
        <h3 ref={heading} tabIndex={-1}>
          <Boxes size={19} />
          Module explorer
        </h3>
        <button className="module-close" onClick={close}>
          <X size={15} />
          Close explorer
        </button>
      </div>
      <div className="map-body">
        <div className="map-stage">
          <div>
            <div className="map-path">
              <button
                aria-label="Back in module"
                disabled={!past.length}
                onClick={() => go(past[past.length - 1], 'back')}
              >
                <ArrowLeft size={16} />
              </button>
              <button
                aria-label="Forward in module"
                disabled={!future.length}
                onClick={() => go(future[future.length - 1], 'forward')}
              >
                <ArrowRight size={16} />
              </button>
              <button aria-label="Up one level" disabled={!path} onClick={() => open(up(target))}>
                <ArrowUp size={16} />
              </button>
              <button
                disabled={!path && mode === 'contents' && !page && !query}
                onClick={() => open('')}
              >
                Root
              </button>
              <DisplaySwitch display={display} setDisplay={setDisplay} />
            </div>
            <nav className="map-trail" aria-label="Module path">
              <button disabled={!path} onClick={() => open('')}>
                {repo}
              </button>
              {ancestors(dir).map((p) => (
                <button key={p} title={p} disabled={p === target} onClick={() => open(p)}>
                  {p.slice(parentOf(p).length, -1)}
                </button>
              ))}
              {!folder && (
                <button disabled={!entry} onClick={() => open(path)}>
                  {path.slice(dir.length)}
                </button>
              )}
              {parents.map((p, i) => (
                <button key={i} onClick={() => open(p)}>
                  {p.name}
                </button>
              ))}
              {entry && <span aria-current="page">{entry.name}</span>}
            </nav>
            <div className="module-tools">
              <div className="map-switch">
                {modes.map((m) => (
                  <button
                    key={m}
                    aria-pressed={mode === m}
                    onClick={() => {
                      if (mode !== m) go(place(target, m))
                    }}
                  >
                    {captions[m]}
                  </button>
                ))}
              </div>
              <label className="search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Filter module nodes"
                  placeholder="Filter this level"
                  value={query}
                  onChange={(e) => change({ query: e.target.value, page: 0 })}
                />
              </label>
            </div>
          </div>
          {rows.length ? (
            <Renderer
              rows={rows}
              {...(display === '3D' ? { preview, onPreview: setPreview } : {})}
              key={JSON.stringify([path, entry?.line, entry?.name, mode, page])}
              label={title}
              note={captions[mode]}
              graphLabel={'Module ' + captions[mode].toLowerCase()}
              imports={links}
              onOpen={(branch) => open(chunk[rows.indexOf(branch)].target)}
            />
          ) : (
            <div className="map-empty">
              <p>
                {query.trim()
                  ? 'No matches at this level.'
                  : links
                    ? mode === 'calls'
                      ? 'No other definitions are linked by resolved calls.'
                      : 'No other files are linked by resolved imports.'
                    : entry
                      ? 'No nested definitions detected.'
                      : 'No named definitions detected.'}
              </p>
            </div>
          )}
          <div className="map-key">
            <InspectorJump />
            <span>{notes[mode]}</span>
            <span aria-live="polite">
              {visible.length ? start + 1 : 0}–{start + rows.length} of {visible.length}
            </span>
            {visible.length > pageSize && (
              <div className="map-paging">
                <button
                  disabled={!page}
                  aria-label="Previous module nodes"
                  onClick={() => change({ page: page - 1 })}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  disabled={start + rows.length >= visible.length}
                  aria-label="Next module nodes"
                  onClick={() => change({ page: page + 1 })}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="map-detail" role="region" aria-label="Map details" tabIndex={-1}>
          <InspectorJump back />
          <small>
            {entry ? entry.kind.toUpperCase() : folder ? (path ? 'FOLDER' : 'REPOSITORY') : 'FILE'}
          </small>
          <h4>{title}</h4>
          {folder && data.nodes.has(path) && (
            <p className="module-count">Parsed files · {data.nodes.get(path)?.count}</p>
          )}
          {path && (
            <code>
              {path}
              {entry ? ' · L' + entry.line : ''}
            </code>
          )}
          {entry && (
            <p>
              {entry.children.length} nested · {entry.incoming.length} incoming ·{' '}
              {entry.outgoing.length} recorded {entry.outgoing.length === 1 ? 'call' : 'calls'}
            </p>
          )}
          {!folder && !entry && (
            <p>
              {definitions} {definitions === 1 ? 'definition' : 'definitions'} ·{' '}
              {data.nodes.get(path)?.languages[0]}
            </p>
          )}
          {!folder && (
            <button className="map-reveal" onClick={() => reveal(path, entry?.line)}>
              {entry ? 'Inspect definition' : 'Inspect file'}
            </button>
          )}
          {!!chunk.length && (
            <div className="map-proof module-list">
              <small>
                {captions[mode]} <span>{visible.length}</span>
              </small>
              {chunk.map((item, i) => (
                <button
                  key={rows[i].node.path}
                  data-preview={display === '3D' && rows[i].node.path === preview}
                  onMouseEnter={() => setPreview(rows[i].node.path)}
                  onMouseLeave={() => setPreview('')}
                  onFocus={() => setPreview(rows[i].node.path)}
                  onBlur={() => setPreview('')}
                  onClick={() => open(item.target)}
                  title={rows[i].annotation?.accessible}
                >
                  <span>
                    {typeof item.target !== 'string' ? (
                      <Braces size={15} />
                    ) : item.target.endsWith('/') ? (
                      <Folder size={15} />
                    ) : (
                      <FileCode2 size={15} />
                    )}
                    {item.name}
                    {typeof item.target !== 'string' && item.target.path !== path && (
                      <code>{item.target.path}</code>
                    )}
                  </span>
                  <b>{item.detail}</b>
                </button>
              ))}
            </div>
          )}
          {mode === 'calls' && level.unknown > 0 && (
            <p>
              {level.unknown} unresolved {level.unknown === 1 ? 'call' : 'calls'}. Only resolved
              connections are drawn.
            </p>
          )}
          {level.proof.length > 0 && (
            <div className="map-proof module-evidence">
              <small>{mode === 'calls' ? 'Call sites' : 'Import evidence'}</small>
              {level.proof.slice(proof, proof + 3).map((p, i) => (
                <button key={i} onClick={() => reveal(p.path, p.line)}>
                  <span>
                    {p.description}
                    <code>
                      {p.path}:{p.line}
                    </code>
                  </span>
                </button>
              ))}
              {level.proof.length > 3 && (
                <div className="map-paging">
                  <button
                    aria-label="Previous evidence"
                    disabled={!proof}
                    onClick={() => change({ proof: proof - 3 })}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {proof + 1}–{Math.min(proof + 3, level.proof.length)} of {level.proof.length}
                  <button
                    aria-label="Next evidence"
                    disabled={proof + 3 >= level.proof.length}
                    onClick={() => change({ proof: proof + 3 })}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
          <p className="map-scope">
            {partial ? 'Partial coverage. ' : ''}Based on parsed files and static references.
            Runtime behavior may differ.
          </p>
        </div>
      </div>
    </section>
  )
}
