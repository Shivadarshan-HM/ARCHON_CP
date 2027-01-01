import { callConfidence } from './model'
import { SymbolOverview } from './SymbolOverview'
import { memo, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Braces,
  ChevronRight,
  FileText,
  Info,
  Link2,
  PanelRight,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import { useMapModel } from '../useMapModel'
import { Pager } from '../MapPager'
import type { Session } from '../engine/types'
import { findSymbols, label, type Entry, type symbolGraph } from './model'

type Props = {
  initial?: Entry
  protectedPaths: Set<string>
  session: Session
  graph: ReturnType<typeof symbolGraph>
  inspect: (path: string, line?: number) => void
  advanced: () => void
}
const kinds = ['function', 'class', 'method', 'interface']
const names = ['Functions', 'Classes', 'Methods', 'Interfaces']
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const display = (e: Entry, member = false) =>
  (member ? e.name : label(e)) + (['function', 'method'].includes(e.kind) ? '()' : '')
function Mark({ kind }: { kind: string }) {
  return (
    <span className="schema-icon" data-symbol={kind} aria-hidden="true">
      {kind === 'class' ? (
        <Box />
      ) : kind === 'method' ? (
        <Link2 />
      ) : kind === 'function' ? (
        'fx'
      ) : (
        <Braces />
      )}
    </span>
  )
}

// Extrude each outline with a front, back and a rectangular face along every edge.
const Glyph = memo(function Glyph() {
  const left = [
    [2, 30],
    [34, 10],
    [34, 23],
    [14, 35],
    [34, 47],
    [34, 60],
    [2, 40],
  ]
  const shapes = [
    left,
    [
      [40, 68],
      [53, 3],
      [64, 3],
      [51, 68],
    ],
    left.map(([x, y]) => [100 - x, y]),
  ]
  return (
    <b className="code-glyph" aria-hidden="true">
      {shapes.map((points, i) => {
        const clipPath =
          'polygon(' + points.map(([x, y]) => x + '% ' + (y / 70) * 100 + '%').join(',') + ')'
        return (
          <b key={i} className={i === 1 ? 'slash' : ''}>
            <b className="glyph-face" style={{ clipPath, transform: 'translateZ(-.045em)' }} />
            {points.map(([x, y], j) => {
              const [u, v] = points[(j + 1) % points.length]
              return (
                <b
                  key={j}
                  style={{
                    left: x + '%',
                    top: (y / 70) * 100 + '%',
                    width: Math.hypot(u - x, v - y) / 100 + 'em',
                    transform:
                      'rotateZ(' +
                      Math.atan2(v - y, u - x) +
                      'rad) translateZ(-.045em) rotateX(90deg)',
                  }}
                />
              )
            })}
            <b className="glyph-face" style={{ clipPath, transform: 'translateZ(.045em)' }} />
          </b>
        )
      })}
    </b>
  )
})
type Direction = 'Calls' | 'Callers' | 'Members'
function connection(entry: Entry, dir: Direction, index: number) {
  if (dir === 'Members') {
    const target = entry.children[index]
    return {
      target,
      path: target.path,
      line: target.line,
      title: label(target),
      note: capitalize(target.kind),
    }
  }
  const incoming = dir === 'Callers'
  const link = incoming ? entry.incoming[index] : entry.outgoing[index]
  const { source, site, target } = link
  const other = incoming ? source : target
  const title = incoming
    ? label(source)
    : target && target.name !== site.name
      ? site.name + ' \u2192 ' + label(target)
      : site.name
  const note = !other
    ? 'Unresolved'
    : other === entry
      ? 'Possible recursion'
      : site.binding
        ? 'Named import candidate'
        : 'Local candidate'
  return {
    target: other,
    path: source.path,
    line: site.line,
    title,
    note: other ? note + ' · ' + callConfidence(link) : callConfidence(link),
  }
}
function Explorer({
  entry,
  session,
  inspect,
  choose,
  closed,
  show,
  close,
  list,
  back,
}: Pick<Props, 'session' | 'inspect'> & {
  entry: Entry
  choose: (e: Entry) => void
  closed: boolean
  show: () => void
  close: () => void
  list: boolean
  back?: () => void
}) {
  const { model, zoom, controls } = useMapModel(<Glyph />)
  const [dir, setDir] = useState<Direction>(
    entry.children.length
      ? 'Members'
      : entry.outgoing.length || !entry.incoming.length
        ? 'Calls'
        : 'Callers',
  )
  const [offset, move] = useState(0)
  const [citation, cite] = useState<number>()
  const groups = { Callers: entry.incoming, Calls: entry.outgoing, Members: entry.children }
  const count = groups[dir].length
  const visible = groups[dir]
    .slice(offset, offset + 2)
    .map((_, i) => connection(entry, dir, offset + i))
  const ref = citation === undefined ? entry : connection(entry, dir, citation)
  const { capabilities } = session.getRepositorySnapshot()
  const language = session.getSourceFile(entry.path)?.language
  const heading =
    dir === 'Calls' ? 'Outgoing calls' : dir === 'Callers' ? 'Incoming calls' : 'Members'
  const change = (index: number) => {
    move(index)
    cite(undefined)
  }
  function open(path: string, line: number) {
    if (capabilities.sourceExcerpts) inspect(path, line)
  }
  return (
    <>
      <div className="api-map">
        <div className="api-caption">
          {back && (
            <button aria-label="Previous symbol" onClick={back}>
              <ArrowLeft />
            </button>
          )}
          <span>{list ? 'Links' : dir === 'Members' ? 'Members' : 'Call graph'}</span>
          <div className="studio-switch">
            {(Object.keys(groups) as Direction[])
              .filter((d) => d !== 'Members' || entry.children.length)
              .map((d) => (
                <button
                  key={d}
                  aria-pressed={d === dir}
                  onClick={() => {
                    setDir(d)
                    change(0)
                  }}
                >
                  {d}
                </button>
              ))}
          </div>
          {closed && (
            <button aria-label="Show symbol details" onClick={show}>
              <PanelRight />
            </button>
          )}
        </div>
        {count > 2 && (
          <Pager what="connections" index={offset} total={count} size={2} move={change} />
        )}
        {list ? (
          <div className="schema-list">
            <b>{display(entry)}</b>
            {!count && <p>No {heading.toLowerCase()} detected.</p>}
            {visible.map(({ target, title, note, path, line }, i) => (
              <button
                key={i}
                disabled={!target || target === entry}
                onClick={() => target && choose(target)}
              >
                <span>
                  {title}
                  <small>
                    {note} &middot; {path}:{line}
                  </small>
                </span>
                {target && <ChevronRight />}
              </button>
            ))}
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
                <button className="api-framework" onClick={show} title={display(entry)}>
                  {display(entry)}
                </button>
                {count ? (
                  <>
                    <svg
                      className="usage-branches"
                      key={dir + offset}
                      viewBox="0 0 300 80"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      {visible.map(({ target }, i) => {
                        const x = ((i + 0.5) * 300) / visible.length
                        return (
                          <g key={i} className={target ? '' : 'unmatched'}>
                            <path
                              d={'M150 0 C150 52 ' + x + ' 13 ' + x + ' 74'}
                              vectorEffect="non-scaling-stroke"
                            />
                            <circle cx={x} cy="74" r="3" />
                          </g>
                        )
                      })}
                    </svg>
                    <div className="schema-targets">
                      {visible.map(({ target, line, title, note }, i) => (
                        <div key={i}>
                          <small>Line {line}</small>
                          <button
                            title={
                              note +
                              (target
                                ? ' - ' + label(target) + ' - ' + target.path + ':' + target.line
                                : '')
                            }
                            disabled={!target || target === entry}
                            onClick={() => target && choose(target)}
                          >
                            <b>
                              <Mark kind={target?.kind ?? ''} />
                              <span>{target ? display(target, dir === 'Members') : title}</span>
                            </b>
                            <span>
                              <FileText />
                              <span>{target && target !== entry ? target.path : note}</span>
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p>No {heading.toLowerCase()} detected.</p>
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
      {!closed && (
        <div className="api-details">
          <div className="api-caption">
            Symbol details
            <button aria-label="Close symbol details" onClick={close}>
              <X />
            </button>
          </div>
          <div className="api-path">
            <Mark kind={entry.kind} />
            {label(entry)}
            {entry.info.exported && <small>Exported</small>}
          </div>
          <dl>
            <dt>Kind</dt>
            <dd>{capitalize(entry.kind)}</dd>
            <dt>Language</dt>
            <dd>{language || 'Unknown'}</dd>
            {entry.parent && (
              <>
                <dt>Parent</dt>
                <dd>
                  <button onClick={() => choose(entry.parent!)}>{label(entry.parent)}</button>
                </dd>
              </>
            )}
            {!!entry.info.params.length && (
              <>
                <dt>Parameters</dt>
                <dd>
                  {entry.info.params.map((v, i) => (
                    <code key={i}>{v}</code>
                  ))}
                </dd>
              </>
            )}
          </dl>
          <div className="api-caption">
            {heading}
            <small>{count}</small>
          </div>
          {!count && <small>No {heading.toLowerCase()} detected.</small>}
          {visible.map(({ title, line, note, target, path }, i) => (
            <button
              key={i}
              className="usage-site"
              aria-pressed={citation === offset + i}
              title={note + ' - ' + path + ':' + line}
              onClick={() => cite(offset + i)}
            >
              <FileText />
              <span>
                {title}
                {!target ? ' (unresolved)' : target === entry ? ' (recursive)' : ''}
              </span>
              <small>Line {line}</small>
              <ChevronRight />
            </button>
          ))}
          <Pager what="call sites" index={offset} total={count} size={2} move={change} />
          <div className="api-caption">Source evidence</div>
          <button
            className="usage-site"
            aria-pressed="true"
            disabled={!capabilities.sourceExcerpts}
            onClick={() => open(ref.path, ref.line)}
          >
            <FileText />
            <span>{ref.path}</span>
            <small>Line {ref.line}</small>
            <ChevronRight />
          </button>
          {capabilities.sourceExcerpts ? (
            <button className="api-link" onClick={() => open(ref.path, ref.line)}>
              Open source <ArrowUpRight />
            </button>
          ) : (
            <p>Source unavailable in this session.</p>
          )}
          {citation !== undefined && <button onClick={() => cite(undefined)}>Definition</button>}
          <p>
            <Info />
            Calls are inferred from source code.
          </p>
        </div>
      )}
    </>
  )
}
export function SymbolsDashboard({ initial, protectedPaths, session, graph, inspect, advanced }: Props) {
  const { repository, coverage, evidence } = session.getRepositorySnapshot()
  const [query, search] = useState('')
  const [kind, filter] = useState('')
  const [overview, setOverview] = useState(!initial)
  const [list, toggle] = useState(false)
  const [pane, view] = useState('Routes')
  const [closed, hide] = useState(false)
  const [history, track] = useState<Entry[]>(initial ? [initial] : [])
  const [page, turn] = useState(0)
  const extras = useMemo(
    () => Array.from(new Set(graph.entries.map((e) => e.kind))).filter((k) => !kinds.includes(k)),
    [graph],
  )
  const rows = useMemo(() => findSymbols(graph.entries, '', query, kind), [graph, query, kind])
  const entry = history.at(-1) ?? rows[page]
  const position = entry ? rows.indexOf(entry) : -1
  const start = position < 0 ? page : Math.floor(position / 40) * 40
  function reset(n = 0) {
    turn(n)
    track([])
    view('Routes')
    hide(false)
  }
  function choose(e: Entry) {
    if (e !== entry) track((h) => [...h, e])
    view('Map')
    hide(false)
  }
  function show() {
    hide(false)
    view('Details')
  }
  if (overview)
    return (
      <SymbolOverview
        protectedPaths={protectedPaths}
        session={session}
        entries={rows}
        selected={entry}
        query={query}
        search={(v) => {
          search(v)
          filter('')
          reset()
        }}
        choose={choose}
        inspect={inspect}
        details={() => {
          setOverview(false)
          view('Routes')
        }}
        back={history.length ? () => track((h) => h.slice(0, -1)) : undefined}
      />
    )
  return (
    <div className="api-screen variable-screen schema-screen symbols-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Code symbols</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / Symbols{' '}
            {(coverage.partial || evidence.codeLimited) && ' - Partial coverage'}
          </div>
        </div>
        <div className="studio-switch">
          <button onClick={() => setOverview(true)}>Overview</button>
          {['Graph', 'List'].map((v, i) => (
            <button
              key={v}
              aria-pressed={list === !!i}
              onClick={() => {
                toggle(!!i)
                if (entry) view('Map')
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search symbols or files"
            placeholder="Search symbols or files"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {['', ...kinds].map((k, i) => (
            <button
              key={k}
              data-symbol={k}
              aria-pressed={kind === k}
              onClick={() => {
                filter(k)
                reset()
              }}
            >
              {i ? names[i - 1] : 'All'}
            </button>
          ))}
          {extras.length > 0 && (
            <select
              aria-label="Additional symbol types"
              value={extras.includes(kind) ? kind : ''}
              onChange={(e) => {
                filter(e.target.value)
                reset()
              }}
            >
              <option value="">More</option>
              {extras.map((k) => (
                <option key={k} value={k}>
                  {capitalize(k)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!entry && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? 'Symbols' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">
            Symbols <small>{rows.length}</small>
          </div>
          {entry && position < 0 && <small>Selected symbol is outside the current filters.</small>}
          <div className="api-rows" key={JSON.stringify([kind, query, start])}>
            {rows.slice(start, start + 40).map((e, i) => (
              <button
                key={i}
                title={e.path + ':' + e.line}
                aria-pressed={entry === e}
                onClick={() => choose(e)}
              >
                <Mark kind={e.kind} />
                <span>
                  <b>{label(e)}</b>
                  <small>{e.path}</small>
                </span>
              </button>
            ))}
            {!entry && (
              <p>
                {graph.entries.length
                  ? 'No matching symbols.'
                  : 'No supported named symbols detected.'}
              </p>
            )}
          </div>
          <Pager what="definitions" index={start} total={rows.length} size={40} move={reset} />
          <button className="api-link" onClick={advanced}>
            Symbol evidence <ArrowUpRight />
          </button>
        </div>
        {entry ? (
          <Explorer
            key={JSON.stringify([
              entry.path,
              entry.line,
              entry.name,
              entry.kind,
              entry.info.parent,
            ])}
            entry={entry}
            session={session}
            inspect={inspect}
            choose={choose}
            list={list}
            closed={closed}
            show={show}
            close={() => {
              hide(true)
              view('Map')
            }}
            back={history.length ? () => track((h) => h.slice(0, -1)) : undefined}
          />
        ) : (
          <div className="api-empty">Select a symbol to explore its connections.</div>
        )}
      </div>
    </div>
  )
}
