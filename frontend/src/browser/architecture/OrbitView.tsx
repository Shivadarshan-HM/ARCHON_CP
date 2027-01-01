import { useLayoutEffect, useRef, useState } from 'react'
import {
  Boxes,
  Braces,
  FileCode2,
  Folder,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Focus,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { camera, initial, scene, type Camera } from './orbit'
import { shorten, directions, description, type DiagramProps } from './Diagram'

const turn = Math.PI / 9
const palette = {
  core: ['#99caff', '#427bec', '#173970'],
  folder: ['#85bdff', '#254d84', '#112749'],
  file: ['#bdaaff', '#543d91', '#2b2150'],
  symbol: ['#69e4d2', '#216761', '#0f353c'],
}

// The bevel and face use the same silhouette so they stay aligned at every zoom.
function Tile({
  kind,
  radius,
  active,
}: {
  kind: keyof typeof palette
  radius: number
  active?: boolean
}) {
  const edge = active ? '#eefaff' : palette[kind][0]
  const outline =
    'M-31 -18L-5 -30Q0 -32 5 -30L31 -18Q35 -16 35 -11V9Q35 14 30 16L5 28Q0 30 -5 28L-30 16Q-35 14 -35 9V-11Q-35 -16 -31 -18Z'
  return (
    <g transform={`scale(${radius / 34})`} strokeLinejoin="round">
      <ellipse rx="65" ry="54" fill={`url(#halo-${kind})`} opacity={active ? 1 : 0.55} />
      <path
        d={outline}
        transform="translate(0 8)"
        fill="#08111f"
        stroke={edge}
        strokeOpacity=".55"
      />
      <path
        d={outline}
        transform="translate(0 4)"
        fill={palette[kind][2]}
        stroke={edge}
        strokeOpacity=".65"
      />
      <path d={outline} fill={`url(#orb-${kind})`} stroke={edge} strokeWidth={active ? 2.6 : 1.5} />
      <path d="M-29 -17L-4 -28Q0 -30 4 -28L29 -17" stroke="white" strokeOpacity=".5" fill="none" />
    </g>
  )
}

type OrbitProps = DiagramProps & {
  preview?: string
  onPreview?: (path: string) => void
}

export function Orbit({ rows, label, note, imports, onOpen, preview, onPreview }: OrbitProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [view, setView] = useState(initial)
  const [local, setLocal] = useState('')
  const light = onPreview ?? setLocal
  const hovered = rows.find((row) => row.node.path === (preview ?? local))
  const highlight = hovered?.node.path
  const drag = useRef<{ id: number; x: number; y: number; start: Camera; moved: boolean } | null>(
    null,
  )
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setWidth(Math.max(255, Math.floor(e.contentRect.width))),
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const { height, cx, cy, hub, points, caption, project } = scene(width, rows.length, view)
  const change = (yaw = 0, zoom = 0, tilt = 0) =>
    setView((v) => camera({ yaw: v.yaw + yaw, zoom: v.zoom + zoom, tilt: v.tilt + tilt }))
  const ring = (r: number, altitude = 0) =>
    Array.from({ length: 97 }, (_, i) => {
      const p = project((i * Math.PI) / 48, r, altitude)
      return p.x.toFixed(1) + ',' + p.y.toFixed(1)
    }).join(' ')
  const short = Math.floor((caption - 10) / 7.5)
  const Core = imports ? FileCode2 : Boxes
  return (
    <div ref={ref} className="orbit">
      <svg
        className="orbit-scene"
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label="3D architecture"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          switch (e.key) {
            case 'ArrowLeft':
              change(-turn)
              break
            case 'ArrowRight':
              change(turn)
              break
            case 'ArrowUp':
              change(0, 0, 0.1)
              break
            case 'ArrowDown':
              change(0, 0, -0.1)
              break
            case '+':
            case '=':
              change(0, 0.05)
              break
            case '-':
              change(0, -0.05)
              break
            case 'Home':
              setView(initial)
              break
            default:
              return
          }
          e.preventDefault()
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: view, moved: false }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId || !e.buttons) return
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y
          if (!d.moved && Math.hypot(dx, dy) < 5) return
          if (!d.moved) {
            e.currentTarget.setPointerCapture(e.pointerId)
            d.moved = true
            light('')
          }
          setView(
            camera({ ...d.start, yaw: d.start.yaw + dx * 0.009, tilt: d.start.tilt + dy * 0.006 }),
          )
        }}
        onPointerUp={(e) => {
          if (e.pointerId === drag.current?.id && !drag.current.moved) drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onClickCapture={(e) => {
          if (drag.current?.moved) {
            e.stopPropagation()
            drag.current = null
          }
        }}
      >
        <defs>
          {Object.entries(palette).map(([key, colors]) => (
            <linearGradient key={key} id={'orb-' + key} x1="0" y1="0" x2=".45" y2="1">
              <stop stopColor={colors[0]} />
              <stop offset=".27" stopColor={colors[1]} />
              <stop offset="1" stopColor={colors[2]} />
            </linearGradient>
          ))}
          {Object.entries(palette).map(([key, colors]) => (
            <radialGradient key={key} id={'halo-' + key}>
              <stop stopColor={colors[0]} stopOpacity=".65" />
              <stop offset="1" stopColor={colors[1]} stopOpacity="0" />
            </radialGradient>
          ))}
          <marker
            id="orbit-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path fill="#bbfff2" d="M0 0L10 5L0 10L2 5Z" />
          </marker>
        </defs>
        <g fill="none" stroke="#5477ac" pointerEvents="none">
          {[0.38, 0.68, 1].map((r) => (
            <polyline key={r} points={ring(r)} opacity={r === 1 ? 0.55 : 0.26} />
          ))}
          <polyline points={ring(1, -0.08)} opacity=".28" strokeDasharray="2 6" />
          {Array.from({ length: 32 }, (_, i) => {
            const a = (i * Math.PI) / 16,
              p = project(a),
              q = project(a, 0.98)
            return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
          })}
        </g>
        {points.map(({ x, y, r, index }) => {
          const { node, direction } = rows[index]
          const distance = Math.hypot(x - cx, y - cy)
          const ux = (x - cx) / distance,
            uy = (y - cy) / distance
          // Clip the spoke against both the tile and its lower caption.
          const inset = (radius: number, dy: number) => {
            if (dy <= 0 || (radius + 4) * Math.abs(ux) > dy * (caption / 2 + 4)) return radius + 6
            return Math.min((radius + 33) / dy, (caption / 2 + 5) / Math.abs(ux))
          }
          const start = inset(hub.r, uy),
            end = inset(r, -uy)
          const active = highlight === node.path
          return (
            <path
              key={node.path}
              data-direction={direction}
              d={`M${cx + ux * start} ${cy + uy * start} L${x - ux * end} ${y - uy * end}`}
              stroke={active ? '#e5f3ff' : imports ? '#8ddbd2' : '#87aada'}
              className={active ? 'orbit-link-active' : undefined}
              strokeWidth={active ? 2.2 : 1.5}
              strokeDasharray={imports ? undefined : '5 6'}
              opacity={highlight && !active ? 0.3 : 1}
              markerStart={
                direction === 'in' || direction === 'both' ? 'url(#orbit-arrow)' : undefined
              }
              markerEnd={
                direction === 'out' || direction === 'both' ? 'url(#orbit-arrow)' : undefined
              }
            />
          )
        })}
        <g transform={`translate(${cx} ${cy})`} textAnchor="middle">
          <title>
            {label} · {note}
          </title>
          <Tile kind="core" radius={hub.r} />
          <Core x="-16" y="-16" size={32} color="#f2f7ff" />
          <rect
            x={-caption / 2}
            y={hub.r + 6}
            width={caption}
            height="23"
            rx="7"
            fill="#13203a"
            stroke="#456599"
          />
          <text className="map-label" y={hub.r + 22}>
            {shorten(label, short)}
          </text>
        </g>
        {points
          .sort((a, b) => a.depth - b.depth)
          .map(({ x, y, r, index }) => {
            const branch = rows[index],
              { node, direction } = branch
            const Icon = branch.annotation?.symbol
              ? Braces
              : node.kind === 'folder'
                ? Folder
                : FileCode2
            const active = highlight === node.path
            return (
              <g
                role="button"
                key={node.path}
                tabIndex={0}
                data-node={node.path}
                data-preview={active}
                aria-label={
                  branch.annotation?.accessible ?? directions[direction] + ' ' + node.path
                }
                transform={`translate(${x} ${y})`}
                textAnchor="middle"
                onClick={() => onOpen(branch)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpen(branch)
                  }
                }}
                onMouseEnter={() => light(node.path)}
                onMouseLeave={() => light('')}
                onFocus={() => light(node.path)}
                onBlur={() => light('')}
              >
                <title>
                  {branch.annotation?.accessible ?? node.path + ' · ' + description(branch)}
                </title>
                {(active || view.zoom > 1.04) && (
                  <g className="orbit-detail" pointerEvents="none">
                    <rect
                      x={-caption / 2}
                      width={caption}
                      y={-r - 24}
                      height={19}
                      rx={6}
                      fill="#102827"
                      stroke="#38625b"
                    />
                    <text y={-r - 11}>
                      {shorten(
                        branch.annotation?.detail ??
                          (node.kind === 'folder'
                            ? node.count + ' files'
                            : node.languages[0] || 'File') +
                            ' / ' +
                            (node.incoming + node.outgoing) +
                            ' links',
                        short,
                      )}
                    </text>
                  </g>
                )}
                <Tile
                  kind={branch.annotation?.symbol ? 'symbol' : node.kind}
                  radius={r}
                  active={active}
                />
                <Icon x="-10" y="-11" size={20} color="#f4f8ff" />
                <rect
                  x={-caption / 2}
                  y={r + 5}
                  width={caption}
                  height="24"
                  rx="7"
                  fill={active ? '#244474' : '#101a2a'}
                  stroke={active ? '#d8ebff' : '#304969'}
                />
                <text className="map-label" y={r + 21}>
                  {shorten(
                    !branch.annotation?.symbol &&
                      imports &&
                      rows.some((b) => b.node.name === node.name && b.node.path !== node.path)
                      ? node.path
                      : node.name,
                    short,
                  )}
                </text>
              </g>
            )
          })}
      </svg>
      <div className="orbit-preview" aria-live="polite" aria-atomic="true">
        {hovered ? (
          <span title={hovered.annotation?.accessible ?? hovered.node.path}>
            <strong>{hovered.node.name}</strong> · {description(hovered)}
          </span>
        ) : (
          <span>Drag to orbit · Select a node to explore</span>
        )}
      </div>
      <div
        className="orbit-controls"
        // Chromium can suppress the compatibility click immediately after a swipe.
        // Activate a released touch once, keeping native keyboard and mouse clicks.
        onPointerUp={(event) => {
          if (event.pointerType !== 'touch' || !event.isPrimary) return
          const button = (event.target as Element).closest('button')
          if (button && button.contains(document.elementFromPoint(event.clientX, event.clientY)))
            button.click()
        }}
        onClickCapture={(event) => {
          if ((event.nativeEvent as PointerEvent).pointerType === 'touch' && event.detail > 0)
            event.stopPropagation()
        }}
      >
        <button aria-label="Rotate left" title="Rotate left" onClick={() => change(-turn)}>
          <RotateCcw size={16} />
        </button>
        <button aria-label="Rotate right" title="Rotate right" onClick={() => change(turn)}>
          <RotateCw size={16} />
        </button>
        <button
          aria-label="Tilt up"
          title="Tilt up"
          disabled={view.tilt >= 1.28}
          onClick={() => change(0, 0, 0.1)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          aria-label="Tilt down"
          title="Tilt down"
          disabled={view.tilt <= 0.72}
          onClick={() => change(0, 0, -0.1)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          aria-label="Zoom out"
          title="Zoom out"
          disabled={view.zoom <= 0.82}
          onClick={() => change(0, -0.05)}
        >
          <ZoomOut size={16} />
        </button>
        <output aria-label="Camera zoom">{Math.round(view.zoom * 100)}%</output>
        <button
          aria-label="Zoom in"
          title="Zoom in"
          disabled={view.zoom >= 1.15}
          onClick={() => change(0, 0.05)}
        >
          <ZoomIn size={16} />
        </button>
        <button aria-label="Reset camera" title="Reset camera" onClick={() => setView(initial)}>
          <Focus size={16} />
        </button>
      </div>
    </div>
  )
}
