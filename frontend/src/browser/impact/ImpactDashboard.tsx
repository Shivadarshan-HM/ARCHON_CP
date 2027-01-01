import { useAnalysis } from '../state/AnalysisProvider'
import { useMemo, useRef, useState, useEffect, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  Search,
  FileText,
  ChevronDown,
  CodeXml,
  Orbit,
  Plug,
  X,
  PanelRight,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minus,
  Plus,
  FlaskConical,
} from 'lucide-react'
import type { Session } from '../engine/types'
import type { Start } from '../workflow/model'
import { Pager } from '../MapPager'
import type { impactIndex, Target, Item, Step } from './model'
import { useImpact } from './useImpact'

import { Review } from '../review/Review'
type Props = {
  protectedPaths: Set<string>
  initial?: Target
  index: ReturnType<typeof impactIndex>
  session: Session
  advanced: (target: Target) => void
  inspect: (path: string, line: number) => void
  workflow: Start[]
  trace: (start: Start) => void
}
function name(item: Item) {
  if (item.kind === 'file') return item.path.split('/').at(-1)!
  return (
    item.title +
    (item.entry && item.kind === 'symbol' && ['function', 'method'].includes(item.entry.kind)
      ? '()'
      : '')
  )
}
export function ImpactDashboard({ index: data, initial, session, advanced, ...actions }: Props) {
  const { repository, coverage, evidence, capabilities } = session.getRepositorySnapshot()
  const ordered = useMemo(() => {
    const rows: { target: Target; item: Item }[] = []
    for (const [target, item] of data.symbols) rows.push({ target, item })
    for (const [target, item] of data.files) rows.push({ target, item })
    return rows.sort((a, b) => b.item.incoming.length - a.item.incoming.length)
  }, [data])
  const [query, search] = useState('')
  const [filter, choose] = useState('All')
  const [index, select] = useState(() =>
    initial
      ? Math.max(
          0,
          ordered.findIndex((row) => row.target === initial),
        )
      : 0,
  )
  const [mode, toggle] = useState('Graph')
  const [developer, setDeveloper] = useState(false)

  const [pane, view] = useState('Map')
  const [expanded, expand] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) expand(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  const [closed, hide] = useState(false)
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return ordered.filter(
      ({ item }) =>
        (filter === 'All' || (item.kind === 'file') === (filter === 'Files')) &&
        (item.path.toLowerCase().includes(term) || name(item).toLowerCase().includes(term)),
    )
  }, [ordered, filter, query])
  const start = rows[index]
  const first = Math.floor(index / 40) * 40
  function reset(n = 0) {
    select(n)
    view('Map')
    hide(false)
  }
  function show() {
    hide(false)
    view('Details')
  }
  return (
    <div
      className="api-screen variable-screen schema-screen symbols-screen trace-screen walk-screen impact-screen review-screen"
      tabIndex={-1}
    >
      <div className="studio-heading">
        <div>
          <h2>Change impact</h2>
          <div className="studio-crumb">
            <span>
              {repository.name} / {start?.item.path}
            </span>{' '}
            {(coverage.partial || evidence.codeLimited || evidence.limited) &&
              ' - Partial coverage'}
          </div>
        </div>
        <Review session={session} inspect={actions.inspect} target={start?.item.path} />
        <div
          className="review-picker"
          ref={picker}
          onKeyDown={(e) => {
            if (e.key === 'Escape') expand(false)
          }}
        >
          <button
            className="review-trigger"
            aria-label="Choose change target"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <Search />
            <b>{start ? name(start.item) : 'Choose a file or symbol'}</b>
            <ChevronDown />
          </button>
          <div className="review-menu" hidden={!expanded}>
            <div className="api-tools">
              <label>
                <Search />
                <input
                  type="search"
                  aria-label="Search files or symbols"
                  placeholder="Search files or symbols"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    reset()
                  }}
                />
              </label>
              <div className="api-methods">
                {['All', 'Files', 'Symbols'].map((v, i) => (
                  <button
                    key={v}
                    data-symbol={['', 'method', 'function'][i]}
                    aria-pressed={filter === v}
                    onClick={() => {
                      choose(v)
                      reset()
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="api-list">
              <div className="api-caption">
                Change target <small>{rows.length}</small>
              </div>
              <div className="api-rows" key={JSON.stringify([filter, query, first])}>
                {rows.slice(first, first + 40).map((s, i) => (
                  <button
                    key={i}
                    aria-pressed={s === start}
                    title={s.item.path + ':' + s.item.line}
                    onClick={() => {
                      select(first + i)
                      expand(false)
                      hide(false)
                      view('Map')
                    }}
                  >
                    <span className="flow-fn">{s.item.kind === 'file' ? <FileText /> : 'fx'}</span>
                    <b>{name(s.item)}</b>
                    <small>{s.item.path}</small>
                  </button>
                ))}
                {!start && (
                  <p>
                    {ordered.length
                      ? 'No matching targets.'
                      : 'No parsed files or symbols available.'}
                  </p>
                )}
              </div>
              <Pager what="targets" index={index} size={40} total={rows.length} move={reset} />
              <button
                className="api-link"
                disabled={!start}
                onClick={() => start && advanced(start.target)}
              >
                Impact evidence <ArrowUpRight />
              </button>
            </div>

            <div className="review-modes">
              {' '}
              <div className="studio-switch walk-mode">
                {['Beginner', 'Developer mode'].map((name, i) => (
                  <button
                    key={name}
                    aria-pressed={developer === !!i}
                    onClick={() => {
                      setDeveloper(!!i)
                      expand(false)
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <div className="studio-switch">
                {['Graph', 'List', 'Focus'].map((v) => (
                  <button
                    key={v}
                    aria-pressed={v === mode}
                    onClick={() => {
                      toggle(v)
                      expand(false)
                      if (start) view('Map')
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="api-tabs">
        {['Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!start && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? 'Change target' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        {start ? (
          <Explorer
            key={JSON.stringify([query, filter, index])}
            root={start.item}
            {...actions}
            session={session}
            limited={!!evidence.limited}
            available={capabilities.sourceExcerpts}
            mode={mode}
            developer={developer}
            closed={closed}
            show={show}
            close={() => {
              hide(true)
              view('Map')
            }}
          />
        ) : (
          <div className="api-empty">Select a change target to explore its dependents.</div>
        )}
      </div>
    </div>
  )
}
type Options = { limited: boolean } & Pick<
  Props,
  'session' | 'protectedPaths' | 'inspect' | 'trace' | 'workflow'
> & {
    root: Item
    available: boolean
    mode: string
    developer: boolean
    closed: boolean
    show: () => void
    close: () => void
  }
function pathTo(step: Step) {
  const path: Step[] = []
  for (let s: Step | undefined = step; s; s = s.parent) path.push(s)
  return path.reverse()
}
function explain(step: Step) {
  const parent = step.parent
  if (!parent)
    return step.item.kind === 'file'
      ? 'Follow the files that import this file.'
      : 'Follow possible callers of this symbol.'
  if (step.item.kind === 'route' && parent.parent)
    return (
      'The handler for ' +
      name(step.item) +
      ' may call ' +
      pathTo(parent)
        .reverse()
        .slice(1)
        .map((s) => name(s.item))
        .join(', which may call ') +
      '.'
    )
  return (
    name(step.item) +
    ' ' +
    step.via!.relation +
    ' ' +
    name(parent.item) +
    (step.depth > 1 ? ' on the path back to the change target.' : '.')
  )
}
function Explorer({ root, ...options }: Options) {
  const starts = useMemo(() => [root], [root])
  const response = useImpact(starts, 3)
  if (!response.ready)
    return (
      <div className="api-empty" role="status">
        Tracing dependencies…
      </div>
    )
  return <Results root={root} {...options} {...response} />
}

function Results({
  root,
  mode,
  developer,
  closed,
  show,
  close,
  available,
  session,
  protectedPaths,
  limited,
  inspect,
  workflow,
  trace,
  results,
  tests,
  deeper,
}: Options & ReturnType<typeof useImpact>) {
  const origin = useMemo<Step>(() => ({ item: root, depth: 0 }), [root])
  const direct = useMemo(() => results.filter((s) => s.depth === 1).length, [results])
  // Keep wide branches on successive pages, retaining their full path to the root.
  const size = useMemo(() => {
    const widths = [0, 0, 0, 0]
    return results.some((s) => ++widths[s.depth] > 2) ? 2 : 6
  }, [results])
  const [target, pick] = useState(
    () =>
      results.find((s) => s.item.kind === 'route') ??
      results[Math.min(size, results.length) - 1] ??
      origin,
  )
  const path = useMemo(() => pathTo(target), [target])
  const [cursor, move] = useState(path.length - 1)
  const [angle, rotate] = useState(0)
  const [zoom, scale] = useState(100)
  const [page, turn] = useState(() =>
    Math.max(0, Math.floor(results.indexOf(target) / size) * size),
  )
  const active = path[cursor]
  const item = active.item
  const route = item.kind === 'route'
  const start = useMemo(
    () =>
      item.entry &&
      workflow.find(
        (s) =>
          s.entry === item.entry &&
          (route ? s.route && s.line === item.line && s.title === item.title : !s.route),
      ),
    [workflow, item, route],
  )
  const testRows = useMemo(() => {
    const byPath = new Map<string, Step>()
    for (const s of results)
      if (tests.has(s.item.path) && !byPath.has(s.item.path)) byPath.set(s.item.path, s)
    return [...byPath.values()]
  }, [tests, results])
  const [testPage, setTestPage] = useState(0)
  function seek(n: number) {
    move(n)
  }
  function choose(s: Step, detail = true) {
    pick(s)
    seek(s.depth)
    if (detail) show()
  }
  const group = results.slice(page, page + size)
  const visible = new Map<Item, Step>([[root, origin]])
  if (mode !== 'Focus') for (const s of group) for (const p of pathTo(s)) visible.set(p.item, p)
  for (const s of path) visible.set(s.item, s)
  const line = active.via?.line ?? item.line
  function open(s: Step) {
    inspect(s.item.path, s.via?.line ?? s.item.line)
  }
  const [checked, check] = useState(new Set<string>())
  const parent = active.parent?.item
  const related = useMemo(
    () => results.find((s) => s.item.kind === 'route' && pathTo(s).some((p) => p.item === item)),
    [results, item],
  )
  const imported = active.via?.relation === 'imports'
  const file = item.kind === 'file'
  const client = active.via?.relation === 'may request'
  const model = active.via?.relation === 'may access model in'
  const outcome = model
    ? 'An operation here references a model name in this schema. Check the fields and constraints before editing.'
    : client
      ? 'This request may reach ' +
        parent?.title +
        '. Verify its host, response shape and error handling before changing the API.'
      : !results.length
        ? 'No downstream effect was identified. Dynamic references may be missing.'
        : route
          ? 'A handler change could alter the response or status code for ' + item.title + '.'
          : file
            ? 'Changing exports in ' +
              name(parent ?? root) +
              ' could invalidate imports in ' +
              (parent ? name(item) : 'dependent files') +
              '.'
            : parent
              ? 'If ' +
                name(parent) +
                ' changes its arguments or return value, ' +
                name(item) +
                ' may need updating.'
              : 'Changes to this symbol could affect the callers shown on the map.'
  const tasks = model
    ? [
        'Verify the model binding and changed fields',
        'Check reads and writes against the updated schema',
      ]
    : client
      ? [
          'Confirm the request targets this service',
          'Test the client with success and error responses',
        ]
      : related
        ? [
            'Verify the expected response for ' + related.item.title,
            'Check how the handler responds to invalid input',
          ]
        : file
          ? [
              'Check the exports used by ' + name(item),
              'Build the affected module and check for import errors',
            ]
          : [
              'Verify ' + name(item) + ' with typical inputs',
              parent
                ? 'Check how ' + name(item) + ' handles an unexpected result from ' + name(parent)
                : 'Check boundary inputs and error handling',
            ]
  return (
    <>
      <div className="api-map walk-map">
        <div className="walk-bar">
          <strong>
            <i>1</i>What depends on this code?
          </strong>
          {closed && (
            <button aria-label="Show impact details" onClick={show}>
              <PanelRight />
            </button>
          )}
          {mode !== 'List' && (
            <>
              <button
                aria-label="Fit map"
                onClick={() => {
                  scale(100)
                  rotate(0)
                }}
              >
                <Maximize />
              </button>
              <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => scale(zoom - 10)}>
                <Minus />
              </button>
              <small>{zoom}%</small>
              <button aria-label="Zoom in" disabled={zoom >= 180} onClick={() => scale(zoom + 10)}>
                <Plus />
              </button>
            </>
          )}
        </div>
        <div className="impact-counts" aria-label="Impact totals">
          <span>{direct} direct</span>
          <span>{results.length - direct} indirect</span>
          <span>
            {tests.size} test{tests.size === 1 ? '' : 's'} to review
          </span>
        </div>
        {deeper && (
          <small className="impact-limit">
            Showing 3 hops. Open Impact evidence for deeper paths.
          </small>
        )}
        {mode !== 'Focus' && (
          <Pager
            what="dependents"
            total={results.length}
            index={page}
            size={size}
            move={(n) => {
              turn(n)
              choose(results[n], false)
            }}
          />
        )}
        {!results.length ? (
          <div className="impact-none">
            No dependents found for {name(root)} in the analyzed code.
          </div>
        ) : mode === 'List' ? (
          <div className="schema-list">
            {group.map((s, i) => (
              <button key={i} aria-pressed={target === s} onClick={() => choose(s)}>
                <span>
                  {name(s.item)}
                  <small>
                    {s.item.path}:{s.via!.line} · {s.depth === 1 ? 'Direct' : 'Indirect'}
                  </small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <Diagram
              steps={[...visible.values()]}
              selected={new Set(path.slice(0, cursor + 1).map((s) => s.item))}
              choose={choose}
              tests={tests}
              zoom={zoom}
              angle={angle}
              rotate={rotate}
            />
          </>
        )}
        <div className="walk-player">
          <span className="ri-key">Direct import</span>
          <span className="ri-key inferred">Inferred</span>
          <FlaskConical /> Test
          <span className="ri-drag">
            <Orbit />
            Drag to rotate
          </span>
          <button
            onClick={() => {
              rotate(0)
              scale(100)
            }}
          >
            <RotateCcw />
            Reset view
          </button>
        </div>
      </div>
      {!closed && (
        <div className="api-details ri-details">
          <section>
            <h3>
              <i>2</i>Why is it affected?
              <button aria-label="Close impact details" onClick={close}>
                <X />
              </button>
            </h3>
            <div className="ri-body">
              <div className="ri-actions">
                <button
                  aria-label="Open source"
                  disabled={!available}
                  title={item.path}
                  onClick={() => open(active)}
                >
                  {item.path.split('/').at(-1)}:{line}
                  <ArrowUpRight />
                </button>
                {start && (
                  <button onClick={() => trace(start)}>
                    View workflow
                    <ArrowUpRight />
                  </button>
                )}
              </div>
              <p className="ri-why">
                {developer ? item.path + ':' + line + ' · ' : ''}
                {explain(active)}
              </p>
              <EvidenceLine
                key={JSON.stringify([item.path, line])}
                session={session}
                path={item.path}
                line={line}
                term={parent?.entry?.name ?? item.entry?.name}
                hidden={limited || protectedPaths.has(item.path)}
                available={available}
              />
              <details className="ri-path">
                <summary>
                  Dependency path · {cursor + 1} of {path.length}
                </summary>
                <div className="walk-player">
                  {' '}
                  <strong>Trace path</strong>
                  <button
                    aria-label="Previous step"
                    disabled={!cursor}
                    onClick={() => seek(cursor - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    aria-label="Next step"
                    disabled={cursor === path.length - 1}
                    onClick={() => seek(cursor + 1)}
                  >
                    <ChevronRight />
                  </button>
                  <button aria-label="Reset trace" onClick={() => seek(0)}>
                    <RotateCcw />
                  </button>
                  <span role="status">
                    {cursor + 1} of {path.length}
                  </span>
                </div>{' '}
                <h3>Dependency path</h3>
                <div className="impact-chain">
                  {path.map((s, i) => (
                    <button
                      key={i}
                      aria-current={i === cursor ? 'step' : undefined}
                      title={s.item.path + ':' + (s.via?.line ?? s.item.line)}
                      onClick={() => seek(i)}
                    >
                      <b>{name(s.item)}</b>
                      <code>
                        {developer ? s.item.path : s.item.path.split('/').at(-1)}:
                        {s.via?.line ?? s.item.line}
                      </code>
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </section>
          <section>
            <h3>
              <i>3</i>What could break?
            </h3>
            <div className="ri-body">
              <div className="ri-risk">
                <b>{imported ? 'Resolved import' : parent ? 'Inferred link' : 'Target'}</b>
                <span>
                  {related && !route
                    ? related.item.title + ' may depend on ' + name(item) + '.'
                    : parent
                      ? name(item) + ' ' + active.via!.relation + ' ' + name(parent) + '.'
                      : name(root) + ' · ' + direct + ' direct dependents'}
                </span>
              </div>
              <div className="ri-risk">
                <b>Possible impact</b>
                <span>{outcome}</span>
              </div>
            </div>
          </section>
          <section>
            <h3>
              <i>4</i>What should I test?
            </h3>
            <div className="ri-body">
              {tasks.map((task) => {
                const key = JSON.stringify([item.path, line, task])
                return (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={checked.has(key)}
                      onChange={() => {
                        const next = new Set(checked)
                        if (next.has(key)) next.delete(key)
                        else next.add(key)
                        check(next)
                      }}
                    />
                    {task}
                  </label>
                )
              })}

              {testRows.length ? (
                testRows.slice(testPage, testPage + 2).map((s) => (
                  <button
                    key={s.item.path}
                    className="impact-test"
                    onClick={() => {
                      turn(Math.floor(results.indexOf(s) / size) * size)
                      choose(s)
                    }}
                  >
                    <FlaskConical />

                    {s.item.path}
                    <ArrowUpRight />
                  </button>
                ))
              ) : (
                <p>No related test files detected.</p>
              )}
              <Pager what="tests" total={tests.size} index={testPage} size={2} move={setTestPage} />
            </div>
          </section>
        </div>
      )}
    </>
  )
}
function EvidenceLine({
  session,
  path,
  line,
  hidden,
  available,
  term,
}: {
  session: Session
  path: string
  line: number
  hidden: boolean
  available: boolean
  term?: string
}) {
  const { state } = useAnalysis()
  const busy = state.status === 'ready' && state.reading
  const [text, set] = useState<string | null>()
  useEffect(() => {
    if (hidden || !available || busy || text !== undefined) return
    let live = true
    const timer = setTimeout(
      () =>
        session.getSourceExcerpt({ path, line }).then(
          (s) => {
            if (live) set(s.content.split('\n')[line - s.line_start] ?? null)
          },
          () => {
            if (live) set(null)
          },
        ),
      120,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, path, line, hidden, available, busy, text])
  if (hidden || !available || text === null)
    return (
      <small>
        {hidden ? 'Inline preview hidden for protected source.' : 'Source preview unavailable.'}
      </small>
    )
  if (text === undefined) return <small>Reading source…</small>
  const at = term ? text.indexOf(term) : -1
  return (
    <code className="ri-code">
      <small>{line}</small>
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <mark>{term}</mark>
          {text.slice(at + term!.length)}
        </>
      )}
    </code>
  )
}
function Diagram({
  steps,
  selected,
  choose,
  tests,
  zoom,
  angle,
  rotate,
}: {
  angle: number
  rotate: (angle: number) => void
  steps: Step[]
  selected: Set<Item>
  choose: (s: Step) => void
  tests: Set<string>
  zoom: number
}) {
  const drag = useRef<{ x: number; angle: number; moved: boolean } | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [box, measure] = useState({ width: 600, height: 448 })
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height) measure(contentRect)
    })
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])
  const rows: Step[][] = []
  for (const s of steps) (rows[s.depth] ??= []).push(s)
  const columns = Math.max(...rows.map((row) => row.length))
  const w = Math.max(600, columns * 240),
    h = rows.length * 112
  const unit = Math.min((box.width / 600) * 16, Math.max(7, (box.height / h) * 15))
  const edgeOffset = (2.5 * unit * h) / box.height
  const points = new Map<Item, { x: number; y: number }>()
  rows.forEach((row, d) =>
    row.forEach((s, i) =>
      points.set(s.item, {
        x: w / 2 + (i - (row.length - 1) / 2) * Math.min(260, w / row.length),
        y: 56 + d * 112,
      }),
    ),
  )
  return (
    <div ref={viewport} className="walk-scroll impact-window">
      <div
        className="walk-canvas"
        style={
          {
            width: Math.max(1, w / 600) * zoom + '%',
            height: zoom + '%',
            '--size': (unit * zoom) / 100 + 'px',
            '--turn': angle + 'deg',
          } as CSSProperties
        }
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, angle, moved: false }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || !e.buttons || Math.abs(e.clientX - d.x) < 4) return
          d.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          rotate(d.angle + e.clientX - d.x)
        }}
        onClickCapture={(e) => {
          if (e.detail && drag.current?.moved) e.stopPropagation()
        }}
      >
        <svg
          className="walk-lines"
          viewBox={'0 0 ' + w + ' ' + h}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            {['lit', 'wire'].map((k) => (
              <marker
                key={k}
                id={'impact-' + k}
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3"
                orient="auto"
              >
                <path fill={k === 'lit' ? '#1047f8' : '#8190af'} d="M0 0L6 3L0 6Z" />
              </marker>
            ))}
          </defs>
          {steps.map((s, i) => {
            if (!s.parent) return null
            const a = points.get(s.parent.item)!,
              b = points.get(s.item)!,
              mid = (a.y + b.y) / 2
            const d =
              'M' +
              a.x +
              ' ' +
              a.y +
              ' V' +
              (mid - 7) +
              ' C' +
              a.x +
              ' ' +
              (mid + 9) +
              ' ' +
              b.x +
              ' ' +
              (mid - 9) +
              ' ' +
              b.x +
              ' ' +
              (mid + 7) +
              ' V' +
              (b.y - edgeOffset)
            const k = selected.has(s.item) ? 'lit' : 'wire'
            return (
              <g key={i} data-inferred={s.via?.relation !== 'imports'}>
                <path d={d} className={k} markerEnd={'url(#impact-' + k + ')'} />
                <path className="spark" d={d} pathLength={100} opacity={k === 'lit' ? 1 : 0.65} />
              </g>
            )
          })}
        </svg>
        {steps.map((s, i) => {
          const p = points.get(s.item)!
          const kind = !s.depth
            ? 'Target'
            : s.item.kind === 'route'
              ? 'Route'
              : tests.has(s.item.path)
                ? 'Test'
                : s.depth === 1
                  ? 'Direct'
                  : 'Indirect'
          return (
            <div
              key={i}
              className="walk-node"
              data-impact={kind}
              data-selected={selected.has(s.item)}
              style={{ left: (p.x / w) * 100 + '%', top: (p.y / h) * 100 + '%' }}
            >
              <button title={s.item.path + ':' + s.item.line} onClick={() => choose(s)}>
                <span className="walk-icon" aria-hidden="true">
                  {kind === 'Target' ? (
                    <span className="impact-stack">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <b>
                      {Array.from({ length: 6 }, (_, face) => (
                        <i key={face}>
                          {[0, 1, 3, 4].includes(face) &&
                            (kind === 'Route' ? (
                              <Plug />
                            ) : kind === 'Test' ? (
                              <FlaskConical />
                            ) : (
                              <CodeXml />
                            ))}
                        </i>
                      ))}
                    </b>
                  )}
                </span>
                <span>
                  <b>{name(s.item)}</b>
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
