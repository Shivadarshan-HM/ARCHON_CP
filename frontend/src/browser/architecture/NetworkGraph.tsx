import { useLayoutEffect, useState, useRef, useId, type PointerEvent } from 'react'
import { RotateCcw, Minus, Plus, LocateFixed, ChevronLeft, ChevronRight } from 'lucide-react'
import { type Block, type layout, heat } from './networkModel'
import { renderer, type Solid } from './networkGL'
type Props = {
  resizeGrid: React.Dispatch<React.SetStateAction<{ cols: number; rows: number }>>
  compact: boolean
  scene: ReturnType<typeof layout>
  active: string
  flat: boolean
  hot: boolean
  tracing: boolean
  route: string[]
  choose: (block: Block) => void
  enter: (label: string, files: string[]) => void
  page: number
  move: (n: number) => void
}
export function NetworkGraph({
  resizeGrid,
  compact,
  scene,
  active,
  flat,
  hot,
  tracing,
  route,
  choose,
  enter,
  page,
  move,
}: Props) {
  const id = useId().replace(/:/g, '')
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [size, measure] = useState({ width: 800, height: 480 })
  const [engine, setEngine] = useState<ReturnType<typeof renderer>>()
  useLayoutEffect(() => {
    const el = viewport.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      measure({ width, height })
      const cols = Math.max(2, Math.min(6, Math.floor((width - (width < 500 ? 70 : 110)) / 145)))
      const rows = Math.max(2, Math.min(4, Math.floor(height / 90)))
      resizeGrid((prev) => (prev.cols === cols && prev.rows === rows ? prev : { cols, rows }))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [resizeGrid])
  useLayoutEffect(() => {
    const el = canvas.current!
    let gpu: ReturnType<typeof renderer>
    function init() {
      try {
        gpu = renderer(el)
      } catch {
        gpu = undefined
      }
      setEngine(gpu)
    }
    function loss(e: Event) {
      e.preventDefault()
      gpu = undefined
      setEngine(undefined)
    }
    el.addEventListener('webglcontextlost', loss)
    el.addEventListener('webglcontextrestored', init)
    init()
    return () => {
      el.removeEventListener('webglcontextlost', loss)
      el.removeEventListener('webglcontextrestored', init)
      gpu?.close()
    }
  }, [])
  const { width: W, height: H } = size
  const { shelves, owner, edges, lit, cuts } = scene
  const center = owner.get(active)
  const [hover, point] = useState<Block>()
  const [camera, set] = useState({ yaw: 0, tilt: 0.28, zoom: 1, x: 0, y: 0 })
  const drag = useRef<
    { x: number; y: number; pan: boolean; camera: typeof camera; moved: boolean } | undefined
  >(undefined)
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
  const zoom = (step: number) => set((c) => ({ ...c, zoom: clamp(c.zoom + step, 0.65, 1.9) }))
  function motion(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || !e.buttons) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) < 4) return
    if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
    d.moved = true
    const c = d.camera
    set(
      d.pan
        ? { ...c, x: clamp(c.x + dx, -W, W), y: clamp(c.y + dy, -H, H) }
        : { ...c, yaw: c.yaw + dx * 0.007, tilt: clamp(c.tilt + dy * 0.003, 0, 0.64) },
    )
  }
  const narrow = W < 500 || compact
  const lane = narrow ? Math.min(W * 0.24, 78) : 110
  const band = H / Math.max(1, shelves.length)
  const yaw = flat ? 0 : camera.yaw
  const pitch = 0.35 + camera.tilt
  const coords = new Map<Block, Solid & { span: number }>()
  const outputs = ['#a6b7d0', '#2165ff', '#ffab19', '#ff4433']
  const rowY = (i: number) => band * (i + 0.5) + clamp(camera.y, -band * 0.04, band * 0.04)
  shelves.forEach((row, i) => {
    const span = Math.min(210, (W - lane - 6) / row.blocks.length)
    row.blocks.forEach((b, j) => {
      // Keep the selected file close to the middle of its lane.
      const middle = Math.floor(row.blocks.length / 2)
      const pin = center ? row.blocks.indexOf(center) : -1
      const index = pin < 0 || route.length ? j : j === middle ? pin : j === pin ? middle : j
      const offset = index - (row.blocks.length - 1) / 2
      const radius = Math.min(27 * camera.zoom, (band - 32) / 3.6, span * 0.33)
      const depth = flat ? 0 : Math.sin(offset * 0.75 + yaw)
      const x =
        (W + lane) / 2 +
        offset * span * clamp(0.88 * camera.zoom + 0.04 * Math.cos(yaw), 0.8, 1) +
        clamp(camera.x + Math.sin(yaw) * span * 0.025, -span * 0.04, span * 0.04)
      const y = rowY(i) + 12 + depth * band * 0.045
      coords.set(b, {
        x,
        y,
        radius: Math.max(3, radius),
        color: outputs[hot ? heat(b.degree, cuts) : 1],
        stack: b.files.length > 1,
        span,
      })
    })
  })
  useLayoutEffect(() => {
    if (!flat) engine?.draw([...coords.values()], W, H, yaw + 0.68, pitch)
  })
  const curves: { a: Block; b: Block; bright: boolean; count: number }[] = []
  edges.forEach((row, a) =>
    row.forEach((count, b) => {
      const highlighted = tracing && lit.get(a)?.has(b)
      if (route.length && !highlighted) return
      const bright = tracing ? !!highlighted : hover === a || hover === b
      curves.push({ a, b, bright, count })
    }),
  )
  curves.sort((a, b) => Number(a.bright) - Number(b.bright) || b.count - a.count)
  const shorten = (s: string, w: number) => {
    const n = Math.max(3, Math.floor((w - 8) / 6.4))
    return s.length <= n
      ? s
      : s.slice(0, Math.ceil((n - 1) / 2)) + '…' + s.slice(-Math.floor((n - 1) / 2))
  }
  const ranges = ['0', '1–' + (cuts[0] - 1), cuts[0] + '–' + (cuts[1] - 1), cuts[1] + '+']
  if (cuts[0] <= 1) ranges[1] = 'No files'
  if (cuts[0] === cuts[1]) ranges[2] = 'No files'
  return (
    <>
      <div
        className="net-viewport"
        ref={viewport}
        data-renderer={flat ? '2d' : engine ? 'webgl' : 'svg'}
      >
        <svg className="net-lines" viewBox={'0 0 ' + W + ' ' + H} aria-hidden="true">
          <defs>
            <linearGradient id={id + 'glass'} x2="0" y2="1">
              <stop stopColor="#eef6ff" />
              <stop offset="1" stopColor="#d5e9ff" />
            </linearGradient>
            {[false, true].map((v) => (
              <marker
                key={String(v)}
                id={id + Number(v)}
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path d="M0 0L8 4L0 8Z" fill={v ? '#175aff' : '#96abd2'} />
              </marker>
            ))}
          </defs>
          {shelves.map((_s, i) => {
            const y = rowY(i) + 16,
              h = Math.min(band * 0.23, 34) * Math.sin(pitch),
              x = lane + 5
            return flat ? (
              <path key={i} d={'M' + lane + ' ' + y + 'H' + W} stroke="#ccdefa" />
            ) : (
              <path
                key={i}
                d={`M${x + 16} ${y - h} H${W - 22} L${W - 4} ${y + h} V${y + h + 4} H${x} v-4 Z M${x} ${y + h} H${W - 4}`}
                fill={'url(#' + id + 'glass)'}
                stroke="#a4c8fa"
                opacity=".78"
              />
            )
          })}
          {curves
            .filter((c, i) => c.bright || i < coords.size)
            .map(({ a, b, bright }, i) => {
              const from = coords.get(a)!,
                to = coords.get(b)!
              const dx = to.x - from.x,
                dy = to.y - from.y
              const length = Math.hypot(dx, dy) || 1
              const x = from.x + (dx / length) * from.radius,
                y = from.y + (dy / length) * from.radius * 0.85
              const tx = to.x - (dx / length) * (to.radius + 4),
                ty = to.y - (dy / length) * (to.radius * 0.8 + 3)
              const bend =
                Math.abs(dy) < band * 0.5
                  ? Math.min(band * 0.5, length * 0.18)
                  : Math.min(58, length * 0.2)
              const d = `M${x} ${y} Q${(x + tx) / 2 - (dy / length) * bend} ${(y + ty) / 2 + (dx / length) * bend} ${tx} ${ty}`
              return (
                <g key={i} fill="none">
                  <path
                    d={d}
                    stroke={bright ? '#185aff' : '#8ea7ce'}
                    opacity={bright ? 0.95 : 0.45}
                    strokeWidth={bright ? 2.1 : 1}
                    markerEnd={'url(#' + id + Number(bright) + ')'}
                  />
                  {bright && (
                    <path
                      className="net-flow"
                      d={d}
                      stroke="#bcfaff"
                      strokeWidth="1.8"
                      strokeDasharray="5 39"
                    />
                  )}
                </g>
              )
            })}
        </svg>
        <canvas ref={canvas} hidden={flat || !engine} aria-hidden="true" />
        <svg
          className="net-scene"
          viewBox={'0 0 ' + W + ' ' + H}
          aria-label="Repository dependency graph"
          onPointerDown={(e) => {
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              pan: flat || e.shiftKey,
              camera,
              moved: false,
            }
          }}
          onPointerMove={motion}
          onPointerLeave={() => point(undefined)}
        >
          {shelves.map((s, i) => (
            <g
              key={i}
              className="net-layer"
              role="button"
              tabIndex={0}
              aria-label={'Explore ' + s.label}
              transform={'translate(3 ' + rowY(i) + ')'}
              onClick={() => {
                if (!drag.current?.moved) enter(s.label, s.files)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  enter(s.label, s.files)
                }
              }}
            >
              <title>
                {s.label} · {s.files.length} files
              </title>
              <rect width={lane - 6} y="-13" height="26" rx="7" fill="white" stroke="#c6d8ee" />
              <text x={(lane - 6) / 2} textAnchor="middle" y="4">
                {shorten(s.label, lane - 6)}
              </text>
            </g>
          ))}
          {[...coords].map(([b, { x, y, radius: r, stack, color, span }]) => {
            const title = stack
              ? 'Expand ' + b.label + ' · ' + b.files.length + ' files'
              : b.files[0]
            const width = Math.min(span * 0.78, b.label.length * 6.5 + 16)
            let label = shorten(b.label, width)
            const same = [...coords].filter(
              ([other, v]) =>
                shorten(other.label, Math.min(v.span * 0.78, other.label.length * 6.5 + 16)) ===
                label,
            )
            if (same.length > 1)
              label =
                shorten(b.label, width - 14) + ' ' + (1 + same.findIndex(([other]) => other === b))
            const pressed = center === b
            const open = () => choose(b)
            return (
              <g
                key={b.files[0]}
                className="net-tile"
                data-node={b.files[0]}
                role="button"
                aria-label={title}
                aria-pressed={pressed}
                tabIndex={0}
                transform={`translate(${x} ${y})`}
                onPointerEnter={() => point(b)}
                onPointerLeave={() => point(undefined)}
                onClick={() => {
                  if (!drag.current?.moved) open()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    open()
                  }
                }}
              >
                <title>
                  {title} · {b.degree} {stack ? 'max ' : ''}connections
                </title>
                <rect fill="transparent" x={-r * 1.15} y={-r} width={r * 2.3} height={r * 2.3} />
                {pressed && (
                  <ellipse
                    rx={r * 1.22}
                    ry={r * 0.9}
                    cy={r * 0.14}
                    stroke="#104eff"
                    strokeWidth="1.6"
                    fill="none"
                    strokeDasharray="4 2"
                  />
                )}
                {(flat || !engine) && (
                  <g transform={'scale(' + r + ')'} fill={color} stroke="white" strokeWidth=".04">
                    {flat ? (
                      <rect x="-.8" y="-.8" width="1.6" height="1.6" rx=".25" />
                    ) : (
                      (stack ? [0.4, 0.07, -0.26] : [0]).map((v) => (
                        <g key={v} transform={'translate(0 ' + v + ')'}>
                          <path d="M-1 0V.26L0 .8L1 .26V0Z" fill={color} />
                          <path d="M-1 0L0 -.57L1 0L0 .57Z" />
                        </g>
                      ))
                    )}
                  </g>
                )}
                <path
                  transform={`translate(0 ${flat ? 0 : -r * 0.18}) scale(${r / 24})`}
                  d={
                    stack
                      ? 'M-9 -2L0 -7L9 -2L0 3Z M-9 3L0 8L9 3'
                      : 'M-5 -4L-10 0L-5 4 M5 -4L10 0L5 4 M2 -6L-2 6'
                  }
                  stroke="white"
                  strokeWidth="2"
                  fill="none"
                />
                <g className="net-name" transform={'translate(0 ' + (-r - 11) + ')'}>
                  <rect
                    x={-width / 2}
                    y="-10"
                    width={width}
                    height="20"
                    rx="6"
                    fill={pressed ? '#104aff' : 'white'}
                    stroke={pressed ? '#104aff' : '#bdd3f5'}
                  />
                  <text
                    style={{ fill: pressed ? 'white' : undefined }}
                    textAnchor="middle"
                    y="4"
                    textLength={Math.min(width - 6, label.length * 6.1)}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {label}
                  </text>
                </g>
              </g>
            )
          })}
        </svg>
      </div>
      <div className="net-bottom">
        {hot && (
          <span
            className="net-legend"
            title="Distinct connected files. Groups show their highest degree."
          >
            {['Isolated', 'Low', 'Medium', 'High'].map((label, i) => (
              <span key={label} title={ranges[i] + ' connected files'}>
                <i />
                {label}
              </span>
            ))}
          </span>
        )}
        {scene.pages > 1 && (
          <span className="net-controls">
            <button aria-label="Previous files" disabled={!page} onClick={() => move(page - 1)}>
              <ChevronLeft />
            </button>
            {page + 1}/{scene.pages}
            <button
              aria-label="Next files"
              disabled={page + 1 >= scene.pages}
              onClick={() => move(page + 1)}
            >
              <ChevronRight />
            </button>
          </span>
        )}
        <span className="net-controls">
          <button
            aria-label="Reset view"
            onClick={() => set({ yaw: 0, tilt: 0.28, x: 0, y: 0, zoom: 1 })}
          >
            <RotateCcw />
          </button>
          <button aria-label="Center view" onClick={() => set((c) => ({ ...c, x: 0, y: 0 }))}>
            <LocateFixed />
          </button>
          <button aria-label="Zoom out" onClick={() => zoom(-0.15)}>
            <Minus />
          </button>
          {Math.round(camera.zoom * 100)}%
          <button aria-label="Zoom in" onClick={() => zoom(0.15)}>
            <Plus />
          </button>
        </span>
      </div>
    </>
  )
}
