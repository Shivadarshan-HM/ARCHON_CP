import { Walkthrough, type Jump } from './Walkthrough'
import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Info,
  KeyRound,
  PanelRight,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import type { Session, Finding } from '../engine/types'
import { label, type Entry, type Link } from '../symbols/model'
import { useMapModel } from '../useMapModel'
import { Pager } from '../MapPager'
import { workflows, stopReason, type Start } from './model'

type Props = {
  initial?: Start
  jump: Jump
  session: Session
  data: ReturnType<typeof workflows>
  inspect: (path: string, line?: number) => void
  advanced: () => void
}
type Row = { title: string; line: number; link?: Link; fact?: Finding }

function StepName({ title, kind }: { title: string; kind?: string }) {
  const [method, path] = title.split(' ')
  if (kind === 'route' || kind === 'request')
    return (
      <>
        <span className="api-badge" data-method={method}>
          {method}
        </span>
        <b>{path}</b>
      </>
    )
  return (
    <>
      {kind === 'variable' ? (
        <span className="flow-key">
          <KeyRound />
        </span>
      ) : (
        <span className="flow-fn">fx</span>
      )}
      <b>{title}</b>
    </>
  )
}

function Cube({ position }: { position: string }) {
  return (
    <b className={'flow-cube ' + position}>
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} />
      ))}
    </b>
  )
}
function Sculpture() {
  return (
    <b className="flow-assembly" aria-hidden="true">
      <Cube position="hub" />
      <Cube position="left" />
      <Cube position="right" />
      {['left', 'right'].map((side) => (
        <b key={side} className={'flow-pipe ' + side}>
          {['arm', 'leg'].map((part) => (
            <b key={part} className={part}>
              {Array.from({ length: 16 }, (_, i) => (
                <span
                  key={i}
                  style={{
                    transform: 'rotateZ(' + i * 22.5 + 'deg) translateY(-1.25cqh) rotateX(90deg)',
                    filter: 'brightness(' + (1 + 0.23 * Math.cos(i * 0.39)) + ')',
                  }}
                />
              ))}
            </b>
          ))}
        </b>
      ))}
    </b>
  )
}

type TraceProps = {
  start: Start
  evidence: Map<Entry, Finding[]>
  list: boolean
  closed: boolean
  show: () => void
  close: () => void
  available: boolean
  inspect: Props['inspect']
}
function Trace({ start, evidence, list, closed, show, close, available, inspect }: TraceProps) {
  const { model, controls, zoom } = useMapModel(undefined, <Sculpture />)
  const [steps, visit] = useState<Link[]>([])
  const [selected, preview] = useState<Link>()
  const [branch, turn] = useState(0)
  const [offset, read] = useState(0)
  const path = start.entry ? [start.entry, ...steps.map((s) => s.target!)] : []
  const center = path.at(-1)
  const active = selected?.target ?? center
  const incoming = selected ?? steps.at(-1)
  const trail = selected?.target ? [...path, selected.target] : path
  const branches = center?.outgoing ?? []
  const shown = branches.slice(branch, branch + 2)
  const rows = useMemo(() => {
    if (!active) return []
    const facts = evidence.get(active) ?? []
    const httpLines = new Set(facts.filter((f) => f.kind === 'request').map((f) => f.line))
    const result: Row[] = facts.map((f) => ({ fact: f, title: f.label, line: f.line! }))
    for (const link of active.outgoing) {
      if (!link.target && link.site.name === 'fetch' && httpLines.has(link.site.line)) continue
      result.push({
        link,
        line: link.site.line,
        title: (link.target ? label(link.target) : link.site.name) + '()',
      })
    }
    return result.sort((a, b) => a.line - b.line)
  }, [active, evidence])
  function travel(next: Link[]) {
    visit(next)
    preview(undefined)
    turn(0)
    read(0)
  }
  function pick(link: Link) {
    if (stopReason(path, link.target)) return
    if (selected === link) travel([...steps, link])
    else {
      preview(link)
      read(0)
    }
    show()
  }
  function open(path: string, line: number) {
    if (available) inspect(path, line)
  }
  function current() {
    preview(undefined)
    read(0)
    show()
  }
  const source = active ?? start
  const rootTitle = steps.length ? label(path[path.length - 2]) + '()' : start.title
  const rootKind = steps.length ? undefined : start.route?.kind
  const visibleName = center ? label(center) + '()' : 'Handler unknown'
  return (
    <>
      <div className="api-map">
        <div className="api-caption">
          {!!steps.length && (
            <button aria-label="Back one step" onClick={() => travel(steps.slice(0, -1))}>
              <ArrowLeft />
            </button>
          )}
          <span>{list ? 'Workflow steps' : 'Workflow map'}</span>
          <Pager
            what="branches"
            index={branch}
            size={2}
            total={branches.length}
            move={(n) => {
              turn(n)
              preview(undefined)
              read(0)
            }}
          />
          {closed && (
            <button aria-label="Show step details" onClick={show}>
              <PanelRight />
            </button>
          )}
        </div>
        {list ? (
          <div className="schema-list">
            <button onClick={() => travel([])}>
              <StepName title={start.title} kind={start.route?.kind} />
            </button>
            {path.map((entry, i) => (
              <button key={i} onClick={() => travel(steps.slice(0, i))}>
                <span>
                  {i + 1}. {label(entry)}()
                  <small>
                    {entry.path}:{entry.line}
                  </small>
                </span>
              </button>
            ))}
            <p>{center ? 'Possible calls' : 'Handler unknown'}</p>
            {shown.map((link, i) => (
              <button
                key={i}
                disabled={!!stopReason(path, link.target)}
                onClick={() => pick(link)}
                aria-pressed={selected === link}
              >
                <span>
                  {link.target ? label(link.target) : link.site.name}()
                  <small>
                    Line {link.site.line} &middot;{' '}
                    {stopReason(path, link.target) ?? link.target?.path}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
            {center && !branches.length && <p>No further supported calls.</p>}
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
                {start.route || steps.length > 0 ? (
                  <>
                    <button
                      className="flow-root"
                      title={rootTitle}
                      onClick={() =>
                        steps.length ? travel(steps.slice(0, -1)) : open(start.path, start.line)
                      }
                      disabled={!steps.length && !available}
                    >
                      <StepName title={rootTitle} kind={rootKind} />
                    </button>
                    <div className="api-wire" />
                  </>
                ) : null}
                {center ? model : <p>Handler unknown</p>}
                {center && (
                  <button className="api-framework" title={visibleName} onClick={current}>
                    {visibleName}
                  </button>
                )}
                {shown.length ? (
                  <>
                    <svg
                      key={branch + ':' + steps.length}
                      className="usage-branches"
                      viewBox="0 0 300 80"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      {shown.map((link, i) => {
                        const x = (300 * (i + 0.5)) / shown.length
                        return (
                          <g key={i} className={stopReason(path, link.target) ? 'unmatched' : ''}>
                            <path
                              d={'M150 0 C150 52 ' + x + ' 10 ' + x + ' 74'}
                              vectorEffect="non-scaling-stroke"
                            />
                            <circle cx={x} cy="74" r="3" />
                          </g>
                        )
                      })}
                    </svg>
                    <div className="schema-targets">
                      {shown.map((link, i) => {
                        const stop = stopReason(path, link.target)
                        const name = link.target ? label(link.target) : link.site.name
                        return (
                          <div key={i}>
                            <small>Line {link.site.line}</small>
                            <button
                              aria-label={'Inspect ' + name}
                              disabled={!!stop}
                              title={
                                stop ??
                                (selected === link
                                  ? 'Follow this step'
                                  : name + ' - ' + link.target?.path)
                              }
                              aria-pressed={selected === link}
                              onClick={() => pick(link)}
                            >
                              <b>
                                <span className="flow-fn">fx</span>
                                <span>{name}()</span>
                              </b>
                              <span>
                                <FileText />
                                <span>{stop ?? link.target?.path}</span>
                              </span>
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  center && <p>No further supported calls.</p>
                )}
              </div>
            </div>
            {center && (
              <>
                {controls}
                <small className="schema-drag">
                  <RotateCcw />
                  Drag to rotate
                </small>
              </>
            )}
          </>
        )}
      </div>
      {!closed && (
        <div className="api-details" key={steps.length + ':' + selected?.site.line}>
          <div className="api-caption">
            Step details
            <button aria-label="Close step details" onClick={close}>
              <X />
            </button>
          </div>
          <div className="api-path">
            <StepName
              title={active ? label(active) + '()' : start.title}
              kind={active ? undefined : start.route?.kind}
            />
            {active?.info.exported && <small>Exported</small>}
          </div>
          <div className="trace-trail">
            {start.route && (
              <button onClick={() => travel([])}>
                <StepName title={start.title} kind="route" />
              </button>
            )}
            {trail.map((entry, i) => (
              <span key={i}>
                {(i > 0 || start.route) && <ChevronRight />}
                <button
                  onClick={() => travel([...steps, ...(selected ? [selected] : [])].slice(0, i))}
                >
                  {label(entry)}
                </button>
              </span>
            ))}
          </div>
          {incoming ? (
            <dl>
              <dt>Called as</dt>
              <dd>{incoming.site.name}()</dd>
              <dt>Call site</dt>
              <dd>
                <button
                  disabled={!available}
                  onClick={() => open(incoming.source.path, incoming.site.line)}
                >
                  {incoming.source.path}:{incoming.site.line}
                </button>
              </dd>
            </dl>
          ) : (
            start.route && (
              <dl>
                <dt>Handler</dt>
                <dd>{active ? 'Candidate' : 'Handler unknown'}</dd>
                <dt>Route source</dt>
                <dd>
                  <button disabled={!available} onClick={() => open(start.path, start.line)}>
                    {start.path}:{start.line}
                  </button>
                </dd>
              </dl>
            )
          )}
          {active && (
            <>
              <div className="api-caption">Inside this step</div>
              {!rows.length && <small>No further supported calls or references.</small>}
              {rows.slice(offset, offset + 3).map(({ link, fact, line, title }, i) => {
                const stop = link && stopReason(trail, link.target)
                const follow = link && !stop
                return (
                  <button
                    key={i}
                    className="usage-site"
                    disabled={!follow && !available}
                    title={stop ?? (follow ? 'Follow ' + title : active.path + ':' + line)}
                    onClick={() => {
                      if (link && follow) travel([...steps, ...(selected ? [selected] : []), link])
                      else open(active.path, line)
                    }}
                  >
                    <StepName title={title} kind={fact?.kind} />
                    {stop && <small>{stop}</small>}
                    <small>Line {line}</small>
                    <ChevronRight />
                  </button>
                )
              })}
              <Pager
                what="step references"
                index={offset}
                size={3}
                total={rows.length}
                move={read}
              />
            </>
          )}
          <div className="api-caption">Source evidence</div>
          <button
            className="usage-site"
            aria-pressed="true"
            disabled={!available}
            onClick={() => open(source.path, source.line)}
          >
            <FileText />
            <span>{source.path}</span>
            <small>Line {source.line}</small>
            <ChevronRight />
          </button>
          <div className="trace-actions">
            {available ? (
              <button className="api-link" onClick={() => open(source.path, source.line)}>
                Open source <ArrowUpRight />
              </button>
            ) : (
              <p>Source unavailable in this session.</p>
            )}
            {selected && (
              <button className="trace-follow" onClick={() => travel([...steps, selected])}>
                Follow step <ChevronRight />
              </button>
            )}
          </div>
          <p>
            <Info />
            Inferred from source code. Execution order may vary.
          </p>
        </div>
      )}
    </>
  )
}
export function WorkflowDashboard({ initial, session, data, inspect, advanced, jump }: Props) {
  const { repository, coverage, evidence, capabilities } = session.getRepositorySnapshot()
  const ordered = useMemo(
    () =>
      [...data.starts].sort((a, b) => {
        if (!!a.route !== !!b.route) return a.route ? -1 : 1
        if (a.route) return 0
        return a.path.localeCompare(b.path) || a.line - b.line
      }),
    [data],
  )
  const [query, search] = useState('')
  const [filter, choose] = useState('All')
  const [index, select] = useState(() => (initial ? Math.max(0, ordered.indexOf(initial)) : 0))
  const [mode, toggle] = useState('Graph')
  const [developer, setDeveloper] = useState(false)
  const list = mode === 'List'
  const [pane, view] = useState(initial ? 'Map' : 'Routes')
  const [closed, hide] = useState(false)
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return ordered.filter(
      (s) =>
        (filter === 'All' || !!s.route === (filter === 'Routes')) &&
        [s.title, s.path, s.entry && label(s.entry)].some((v) => v?.toLowerCase().includes(term)),
    )
  }, [ordered, filter, query])
  const start = rows[index]
  const first = Math.floor(index / 40) * 40
  function reset(n = 0) {
    select(n)
    view('Routes')
    hide(false)
  }
  function show() {
    hide(false)
    view('Details')
  }
  return (
    <div
      className={
        'api-screen variable-screen schema-screen symbols-screen trace-screen' +
        (mode === 'Focus' ? '' : ' walk-screen')
      }
      tabIndex={-1}
    >
      <div className="studio-heading">
        <div>
          <h2>Workflows</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / Workflows{' '}
            {(coverage.partial || evidence.codeLimited || evidence.limited) &&
              ' - Partial coverage'}
          </div>
        </div>
        <div className="studio-switch walk-mode">
          {['Beginner', 'Developer mode'].map((name, i) => (
            <button key={name} aria-pressed={developer === !!i} onClick={() => setDeveloper(!!i)}>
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
                if (start) view('Map')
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
            aria-label="Search routes, functions or files"
            placeholder="Search routes, functions or files"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {['All', 'Routes', 'Functions'].map((v, i) => (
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
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!start && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? 'Entry points' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">
            Entry points <small>{rows.length}</small>
          </div>
          <div className="api-rows" key={JSON.stringify([filter, query, first])}>
            {rows.slice(first, first + 40).map((s, i) => (
              <button
                key={i}
                aria-pressed={s === start}
                title={s.path + ':' + s.line}
                onClick={() => {
                  select(first + i)
                  hide(false)
                  view('Map')
                }}
              >
                <StepName title={s.title} kind={s.route?.kind} />
                <small>{s.path}</small>
              </button>
            ))}
            {!start && (
              <p>
                {data.starts.length
                  ? 'No matching starts.'
                  : 'No supported routes or named functions detected.'}
              </p>
            )}
          </div>
          <Pager what="entry points" index={index} size={40} total={rows.length} move={reset} />
          <button className="api-link" onClick={advanced}>
            Workflow evidence <ArrowUpRight />
          </button>
        </div>
        {start ? (
          mode !== 'Focus' ? (
            <Walkthrough
              key={JSON.stringify([start.title, start.path, start.line, index])}
              start={start}
              data={data}
              list={list}
              developer={developer}
              closed={closed}
              show={show}
              close={() => {
                hide(true)
                view('Map')
              }}
              available={capabilities.sourceExcerpts}
              inspect={inspect}
              jump={jump}
            />
          ) : (
            <Trace
              key={JSON.stringify([start.title, start.path, start.line, index])}
              start={start}
              evidence={data.evidence}
              list={list}
              closed={closed}
              show={show}
              close={() => {
                hide(true)
                view('Map')
              }}
              available={capabilities.sourceExcerpts}
              inspect={inspect}
            />
          )
        ) : (
          <div className="api-empty">Select an entry point to explore its workflow.</div>
        )}
      </div>
    </div>
  )
}
