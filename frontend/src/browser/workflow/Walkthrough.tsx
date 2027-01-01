import { useMemo, useState, useEffect, useRef, useLayoutEffect, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Database,
  Globe,
  KeyRound,
  RotateCcw,
  Info,
  FileText,
  Minus,
  Plus,
  Maximize,
  PanelRight,
  X,
  TriangleAlert,
  CornerUpRight,
} from 'lucide-react'
import { Pager } from '../MapPager'
import type { workflows, Start } from './model'
import { buildWalk, ancestors, explanation, type Step } from './walk'

export type Jump = (
  kind: 'impact' | 'symbols' | 'http' | 'data' | 'environment',
  step: Step,
) => void
type Props = {
  start: Start
  data: ReturnType<typeof workflows>
  list: boolean
  developer: boolean
  closed: boolean
  show: () => void
  close: () => void
  available: boolean
  inspect: (path: string, line: number) => void
  jump: Jump
}
const colors = ['route', 'function', 'variable', 'request', 'unknown', 'cycle', 'model']
function Icon({ step }: { step: Step }) {
  return (
    <span className="walk-icon" data-type={step.kind} aria-hidden="true">
      {step.kind === 'model' ? (
        <Database />
      ) : step.kind === 'function' ? (
        <b>
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </b>
      ) : step.kind === 'route' ? (
        <CornerUpRight />
      ) : step.kind === 'variable' ? (
        <KeyRound />
      ) : step.kind === 'request' ? (
        <Globe />
      ) : (
        <TriangleAlert />
      )}
    </span>
  )
}
function short(step: Step) {
  if (step.cycle) return 'Cycle'
  if (step.revisit) return 'Shared definition'
  if (step.reason && step.kind === 'route') return 'Possible route'
  if (step.kind === 'model') return 'Model candidate'
  if (step.kind === 'route') return step.children.length ? 'Entry point' : 'Handler unknown'
  if (step.kind === 'unknown') return 'Unresolved'
  if (step.entry?.info.booleanReturn !== undefined)
    return 'Returns ' + step.entry.info.booleanReturn
  if (step.entry && !step.children.length) return 'Trace ends'
  return ''
}
function layout(steps: Step[], collapsed: Set<number>) {
  const levels: Step[][] = []
  const seen = new Set<Step>()
  let width = 1
  for (const step of steps) {
    if (step.parent && (!seen.has(step.parent) || collapsed.has(step.parent.id))) continue
    if (step.cycle) continue
    seen.add(step)
    const row = (levels[step.depth] ??= [])
    row.push(step)
    width = Math.max(width, row.length)
  }
  const points = new Map<Step, { x: number; y: number }>()
  const w = Math.max(620, width * 202),
    h = Math.max(445, levels.length * 116)
  levels.forEach((row, d) =>
    row.forEach((node, i) => {
      const gap = Math.min(286, w / row.length)
      points.set(node, {
        x: w / 2 + (i - (row.length - 1) / 2) * gap,
        y: levels.length === 1 ? h / 2 : 46 + ((h - 92) * d) / (levels.length - 1),
      })
    }),
  )
  return { points, w, h }
}
export function Walkthrough({
  start,
  data,
  list,
  developer,
  closed,
  show,
  close,
  available,
  inspect,
  jump,
}: Props) {
  const steps = useMemo(() => buildWalk(start, data.evidence, data.links), [start, data])
  const [active, setActive] = useState(steps[0])
  const [fold, setFold] = useState(
    () =>
      new Set(
        steps
          .filter((s) => s.depth >= 3 && s.children.some((child) => !child.cycle))
          .map((s) => s.id),
      ),
  )
  const [speed, rate] = useState(1)
  const [zoom, scale] = useState(100)
  const [offset, move] = useState(0)
  const [branch, ask] = useState(false)
  const [tilt, rotate] = useState(0)
  const canvas = useRef<HTMLDivElement>(null)
  const path = useMemo(() => ancestors(active), [active])
  const highlighted = new Set(path)
  const { points, w, h } = useMemo(() => layout(steps, fold), [steps, fold])
  const [bounds, measure] = useState({ x: 0, y: 0, width: 640, height: 460 })
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    function update() {
      if (el)
        measure({
          x: el.scrollLeft,
          y: el.scrollTop,
          width: el.clientWidth,
          height: el.clientHeight,
        })
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    update()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [list])
  const factor = zoom / 100
  const width = Math.max(bounds.width, w * Math.min(1, Math.max(0.48, bounds.width / 620))) * factor
  const height =
    Math.max(bounds.height, h * Math.min(1, Math.max(0.34, bounds.height / 464))) * factor
  const nodeScale = Math.min(width / w, Math.max(0.46 * factor, height / h))
  const edgeOffset = (32 * nodeScale * h) / height
  const point = points.get(active.cycle ? active.parent! : active)
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el || list || !point) return
    const x = (point.x / w) * width,
      y = (point.y / h) * height
    if (x < el.scrollLeft + 95 || x > el.scrollLeft + el.clientWidth - 95)
      el.scrollLeft = x - el.clientWidth / 2
    if (y < el.scrollTop + 38 || y > el.scrollTop + el.clientHeight - 38)
      el.scrollTop = y - el.clientHeight / 2
  }, [active, list, width, height, point, w, h])
  function visit(node: Step) {
    setActive(node)
    move(0)
    ask(false)
    setFold((old) => {
      const next = new Set(old)
      for (const s of ancestors(node)) next.delete(s.id)
      return next
    })
  }
  function choose(node: Step) {
    visit(node)
    show()
  }
  function advance() {
    if (active.children.length === 1) visit(active.children[0])
    else ask(active.children.length > 1)
  }
  function collapse(s: Step) {
    ask(false)
    if (highlighted.has(s) && s !== active) {
      setActive(s)
      move(0)
    }
    setFold((old) => {
      const next = new Set(old)
      if (!next.delete(s.id)) next.add(s.id)
      return next
    })
  }
  function source(s: Step) {
    if (available) inspect(s.path, s.line)
  }
  function related(k: Parameters<Jump>[0], s = active) {
    jump(k, k === 'data' && s.schema ? { ...s, ...s.schema } : s)
  }
  const terminal = !active.children.length
  const status =
    branch || active.children.length > 1
      ? 'Choose a branch'
      : terminal
        ? short(active) || 'End'
        : ''
  const visible = Array.from(points.keys()).filter((s) => {
    if (points.size < 100) return true
    const p = points.get(s)!
    return (
      Math.abs((p.x / w) * width - bounds.x - bounds.width / 2) < bounds.width / 2 + 230 &&
      Math.abs((p.y / h) * height - bounds.y - bounds.height / 2) < bounds.height / 2 + 200
    )
  })
  const from = active.link?.source
  const kind = active.kind
  const goTo =
    kind === 'model'
      ? 'data'
      : kind === 'request' || kind === 'route'
        ? 'http'
        : kind === 'variable'
          ? 'environment'
          : 'symbols'
  const [listPage, page] = useState(0)
  const listRows = steps.filter(
    (s) => points.has(s) || (s.cycle && points.has(s.parent!) && !fold.has(s.parent!.id)),
  )
  useEffect(() => {
    page(Math.max(0, Math.floor(listRows.indexOf(active) / 30) * 30))
  }, [active, list, fold])
  return (
    <>
      <div
        className="api-map walk-map"
        style={{ '--travel-time': 1.65 / speed + 's' } as CSSProperties}
      >
        <div className="walk-bar">
          <strong>Workflow map</strong>
          <button
            onClick={() => {
              if (fold.size) setFold(new Set())
              else {
                visit(steps[0])
                setFold(new Set(steps.filter((s) => s.children.length).map((s) => s.id)))
              }
            }}
          >
            {fold.size ? 'Expand all' : 'Collapse all'}
          </button>
          {!list && (
            <>
              <button
                aria-label="Reset map"
                onClick={() => {
                  scale(100)
                  rotate(0)
                  canvas.current?.scrollTo(0, 0)
                }}
              >
                <Maximize />
              </button>
              <button aria-label="Zoom out" disabled={zoom <= 50} onClick={() => scale(zoom - 10)}>
                <Minus />
              </button>
              <small>{zoom}%</small>
              <button aria-label="Zoom in" disabled={zoom >= 180} onClick={() => scale(zoom + 10)}>
                <Plus />
              </button>
            </>
          )}
          {closed && (
            <button aria-label="Show step details" onClick={show}>
              <PanelRight />
            </button>
          )}
        </div>
        <div className="walk-scroll" ref={canvas}>
          {list ? (
            <div className="schema-list">
              {listRows.slice(listPage, listPage + 30).map((s) => (
                <button key={s.id} aria-pressed={s === active} onClick={() => choose(s)}>
                  <Icon step={s} />
                  <span>
                    {s.parent && s.parent.title + ' \u2192 '}
                    {s.title}
                    <small>
                      {short(s)} {s.path}:{s.line}
                    </small>
                  </span>
                </button>
              ))}
              <Pager what="steps" total={listRows.length} size={30} index={listPage} move={page} />
            </div>
          ) : (
            <div
              className="walk-canvas"
              style={
                {
                  width,
                  height,
                  '--turn': tilt + 'deg',
                  '--size': nodeScale * 16 + 'px',
                } as CSSProperties
              }
              onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault()
                  rotate(tilt + (e.key === 'ArrowLeft' ? -15 : 15))
                }
              }}
            >
              <svg
                className="walk-lines"
                viewBox={'0 0 ' + w + ' ' + h}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  {['idle', 'live', 'loop'].map((c) => (
                    <marker
                      key={c}
                      id={'walk-' + c}
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path
                        d="M0 0L10 5L0 10Z"
                        fill={c === 'loop' ? '#e02c37' : c === 'live' ? '#154aff' : '#7685a7'}
                      />
                    </marker>
                  ))}
                </defs>
                {visible.map((s) => {
                  if (!s.parent) return null
                  const a = points.get(s.parent)!,
                    b = points.get(s)!
                  const y = (a.y + b.y) / 2
                  const live = highlighted.has(s)
                  const d =
                    'M' +
                    a.x +
                    ' ' +
                    a.y +
                    ' V' +
                    (y - 16) +
                    ' Q' +
                    a.x +
                    ' ' +
                    y +
                    ' ' +
                    (a.x + Math.sign(b.x - a.x) * Math.min(18, Math.abs(b.x - a.x) / 2)) +
                    ' ' +
                    y +
                    ' H' +
                    (b.x - Math.sign(b.x - a.x) * Math.min(18, Math.abs(b.x - a.x) / 2)) +
                    ' Q' +
                    b.x +
                    ' ' +
                    y +
                    ' ' +
                    b.x +
                    ' ' +
                    (y + 16) +
                    ' V' +
                    (b.y - edgeOffset)
                  return (
                    <g key={s.id}>
                      <path
                        className={live ? 'lit' : 'wire'}
                        d={d}
                        markerEnd={'url(#walk-' + (live ? 'live' : 'idle') + ')'}
                      />
                      <path className="spark" d={d} pathLength={100} opacity={live ? 1 : 0.65} />
                    </g>
                  )
                })}
                {visible.flatMap((s) =>
                  fold.has(s.id)
                    ? []
                    : s.children
                        .filter((c) => c.cycle)
                        .map((c) => {
                          const a = points.get(s)!,
                            b = points.get(c.revisit!)!
                          return (
                            <path
                              key={c.id}
                              className="loop"
                              d={
                                'M' +
                                a.x +
                                ' ' +
                                (a.y - edgeOffset) +
                                ' C' +
                                (a.x + 70) +
                                ' ' +
                                (a.y - 75) +
                                ' ' +
                                (b.x - 42) +
                                ' ' +
                                (b.y + 65) +
                                ' ' +
                                (b.x - 32) +
                                ' ' +
                                (b.y + edgeOffset)
                              }
                              markerEnd="url(#walk-loop)"
                            />
                          )
                        }),
                )}
              </svg>
              {visible.map((s) => {
                const p = points.get(s)!
                const cycle = s.children.find((c) => c.cycle)
                return (
                  <div
                    key={s.id}
                    className="walk-node"
                    data-selected={s === active}
                    data-type={s.kind}
                    style={{ left: (p.x / w) * 100 + '%', top: (p.y / h) * 100 + '%' }}
                  >
                    <button
                      aria-label={'Inspect ' + s.title.replace(/\(\)$/, '')}
                      title={s.title + ' - ' + s.path + ':' + s.line}
                      onClick={() => choose(s)}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'mouse')
                          e.currentTarget.setPointerCapture(e.pointerId)
                      }}
                      onPointerMove={(e) => {
                        if (
                          e.currentTarget.hasPointerCapture(e.pointerId) &&
                          e.pointerType === 'mouse'
                        )
                          rotate((t) => t + e.movementX)
                      }}
                    >
                      <Icon step={s} />
                      <span>
                        <b>{s.title}</b>
                        {(developer || short(s)) && (
                          <small>
                            {developer ? s.path.split('/').pop() + ':' + s.line : short(s)}
                          </small>
                        )}
                      </span>
                    </button>
                    {!!s.children.length && (
                      <button
                        className="walk-fold"
                        aria-label={(fold.has(s.id) ? 'Expand ' : 'Collapse ') + s.title}
                        onClick={() => collapse(s)}
                      >
                        {fold.has(s.id) ? <Plus /> : <Minus />}
                      </button>
                    )}
                    {cycle && !fold.has(s.id) && (
                      <button className="walk-cycle" onClick={() => choose(cycle)}>
                        Cycle
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="walk-key">
          {[
            'Entry',
            'Function',
            'Config',
            'HTTP',
            'Unresolved',
            'Cycle',
            ...(data.links.database.size ? ['Model'] : []),
          ].map((c, i) => (
            <span key={c} data-type={colors[i]}>
              {c}
            </span>
          ))}
        </div>
        <div className="walk-player">
          <strong>Static walkthrough</strong>
          <span>Step {path.length}</span>
          <button
            disabled={!active.parent}
            aria-label="Previous step"
            onClick={() => visit(active.parent!)}
          >
            <ChevronLeft />
          </button>
          <button disabled={terminal} aria-label="Next step" onClick={() => advance()}>
            <ChevronRight />
          </button>
          <button aria-label="Reset walkthrough" onClick={() => visit(steps[0])}>
            <RotateCcw />
          </button>
          <button
            aria-label="Animation speed"
            onClick={() => rate(speed === 1 ? 2 : speed === 2 ? 0.5 : 1)}
          >
            {speed}&times;
          </button>
          {status && <small role="status">{status}</small>}
        </div>
      </div>
      {!closed && (
        <div className="api-details walk-detail" key={active.id}>
          <div className="api-caption">
            Step details
            <button aria-label="Close step details" onClick={close}>
              <X />
            </button>
          </div>
          <div className="api-path">
            <Icon step={active} />
            <button
              className="walk-related"
              title={'Explore ' + goTo}
              aria-label={'Explore ' + goTo}
              onClick={() => related(goTo)}
            >
              {active.title}
              <ArrowUpRight />
            </button>
            {active.entry?.info.exported && <small>Exported</small>}
          </div>
          <div className="trace-trail">
            {path.map((s, i) => (
              <span key={s.id}>
                {i > 0 && <ChevronRight />}
                <button onClick={() => visit(s)}>{s.title.replace(/\(\)$/, '')}</button>
              </span>
            ))}
          </div>
          <div className="walk-explain">
            <Info />
            <div>
              <b>What happens here?</b>
              {explanation(active)}
            </div>
          </div>
          {(active.parent || developer) && (
            <dl>
              {active.parent && (
                <>
                  <dt>{from ? 'Called by' : 'From'}</dt>
                  <dd>
                    <button onClick={() => visit(active.parent!)}>
                      {active.parent.title}
                      <ArrowUpRight />
                    </button>
                  </dd>
                </>
              )}
              {active.link && (
                <>
                  <dt>Called as</dt>
                  <dd>{active.link.site.name}()</dd>
                </>
              )}
              {developer && from && (
                <>
                  <dt>Call site</dt>
                  <dd>
                    <button
                      disabled={!available}
                      onClick={() => {
                        inspect(from.path, active.link!.site.line)
                      }}
                    >
                      {from.path}:{active.link!.site.line}
                    </button>
                  </dd>
                </>
              )}
              {developer && active.entry && (
                <>
                  <dt>Parameters</dt>
                  <dd>{active.entry.info.params.join(', ') || 'None detected'}</dd>
                </>
              )}
            </dl>
          )}
          {active.revisit && (
            <button onClick={() => visit(active.revisit!)}>Show original step</button>
          )}
          {!!active.children.length && (
            <>
              <div className="api-caption">Inside this step</div>
              {active.children.slice(offset, offset + 3).map((s) => (
                <button className="usage-site" key={s.id} onClick={() => choose(s)}>
                  <Icon step={s} />
                  <span>
                    {s.title}
                    {s.cycle ? ' (cycle)' : ''}
                  </span>
                  <small>Line {s.link?.site.line ?? s.line}</small>
                  <ChevronRight />
                </button>
              ))}
              <Pager
                what="references"
                index={offset}
                move={move}
                total={active.children.length}
                size={3}
              />
            </>
          )}
          <div className="api-caption">Source evidence</div>
          <button
            className="usage-site"
            aria-pressed="true"
            disabled={!available}
            onClick={() => source(active)}
          >
            <FileText />
            <span>{active.path}</span>
            <small>Line {active.line}</small>
            <ChevronRight />
          </button>
          {active.schema && (
            <button
              className="usage-site"
              disabled={!available}
              onClick={() => inspect(active.schema!.path, active.schema!.line)}
            >
              <Database />
              <span>{active.schema.path}</span>
              <small>Line {active.schema.line}</small>
              <ChevronRight />
            </button>
          )}
          <div className="trace-actions">
            {available && (
              <button className="api-link" onClick={() => source(active)}>
                Open source <ArrowUpRight />
              </button>
            )}
            <button className="api-link" onClick={() => related('impact')}>
              Change impact <ArrowUpRight />
            </button>
            {developer && goTo !== 'data' && (
              <button className="api-link" onClick={() => related(goTo)}>
                {goTo === 'http'
                  ? 'API endpoints'
                  : goTo === 'environment'
                    ? 'Environment'
                    : 'Code symbols'}{' '}
                <ArrowUpRight />
              </button>
            )}
            {developer && (
              <button className="api-link" onClick={() => related('data')}>
                Data models <ArrowUpRight />
              </button>
            )}
          </div>
          <p>
            <Info />
            Inferred from code. Execution order may vary.
          </p>
        </div>
      )}
    </>
  )
}
