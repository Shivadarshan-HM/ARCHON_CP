import { useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw, RotateCw } from 'lucide-react'
import { scene, initial } from './orbit'
import { shorten } from './Diagram'
import type { Level } from './clusters'

import { colors } from './MapDisplay'
export type Flow = 'all' | 'in' | 'out'
type Point = { x: number; y: number; r: number; index: number }
function line(a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d = Math.hypot(dx, dy) || 1
  const from = (a.r + 6) / d,
    to = (b.r + 6) / d
  return (
    'M' +
    (a.x + dx * from) +
    ' ' +
    (a.y + dy * from) +
    ' L' +
    (b.x - dx * to) +
    ' ' +
    (b.y - dy * to)
  )
}
export function ClusterPlot({
  level,
  selected,
  select,
  expand,
  spatial,
  flow,
}: {
  level: Level
  selected: number
  select: (i: number) => void
  expand: (i: number) => void
  flow: Flow
  spatial: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(800)
  const [yaw, rotate] = useState(0)
  const drag = useRef<{ x: number; yaw: number; moved: boolean } | null>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(Math.max(255, Math.floor(entry.contentRect.width))),
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  const { groups, links } = level
  const count = groups.length
  const { height, caption, points: orbit } = scene(width, count, { ...initial, yaw })
  const largest = Math.max(...groups.map((g) => g.end - g.start), 1)
  const points = groups.map((g, i) => {
    const p = orbit[i]
    const angle = (2 * Math.PI * i) / count - (count === 2 ? 0 : Math.PI / 2)
    const single = count === 1
    const x = single
      ? width / 2
      : spatial
        ? p.x
        : width / 2 + (width - caption - 22) * 0.5 * Math.cos(angle)
    const y = single
      ? height / 2 - 25
      : spatial
        ? p.y
        : height / 2 - 18 + (height / 2 - 85) * Math.sin(angle)
    const r =
      (spatial ? p.r : width < 520 ? 19 : 26) *
      (0.72 + 0.28 * Math.sqrt((g.end - g.start) / largest))
    return { x, y, r, index: i }
  })
  const pairs = []
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) {
      const showForward = flow === 'all' || (flow === 'in' ? b === selected : a === selected)
      const showReverse = flow === 'all' || (flow === 'in' ? a === selected : b === selected)
      const forward = showForward ? links[a][b].length : 0,
        reverse = showReverse ? links[b][a].length : 0
      if (!forward && !reverse) continue
      const active = a === selected || b === selected
      pairs.push(
        <path
          key={a + ':' + b}
          data-cluster-edge={a + '-' + b}
          d={line(points[a], points[b])}
          stroke="#84decd"
          opacity={active ? 0.95 : 0.25}
          strokeWidth={1 + Math.min(4, Math.log2(forward + reverse) * 0.65)}
          markerEnd={forward ? 'url(#cluster-arrow)' : undefined}
          markerStart={reverse ? 'url(#cluster-arrow)' : undefined}
        >
          <title>
            {[
              forward && groups[a].name + ' → ' + groups[b].name + ' (' + forward + ')',
              reverse && groups[b].name + ' → ' + groups[a].name + ' (' + reverse + ')',
            ]
              .filter(Boolean)
              .join(' / ')}
          </title>
        </path>,
      )
    }
  const turn = Math.PI / 8
  return (
    <div ref={box} className="cluster-plot">
      <svg
        role="group"
        aria-label={spatial ? '3D clusters' : '2D clusters'}
        viewBox={'0 0 ' + width + ' ' + height}
        width="100%"
        className={spatial ? 'rotatable' : ''}
        onPointerDown={(e) => {
          if (spatial && e.button === 0 && e.isPrimary)
            drag.current = { x: e.clientX, yaw, moved: false }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start || !e.buttons || !e.isPrimary) return
          const dx = e.clientX - start.x
          if (!start.moved && Math.abs(dx) < 6) return
          if (!start.moved) {
            start.moved = true
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          rotate(start.yaw + dx * 0.009)
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={() => {
          if (!drag.current?.moved) drag.current = null
        }}
        onClickCapture={(e) => {
          if (drag.current?.moved) {
            drag.current = null
            e.stopPropagation()
          }
        }}
      >
        <defs>
          <marker
            id="cluster-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerUnits="userSpaceOnUse"
            markerWidth="11"
            markerHeight="11"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10L2 5Z" fill="#84decd" />
          </marker>
          {colors.map((color, i) => (
            <radialGradient key={i} id={'cluster-color-' + i} cx=".32" cy=".24" r=".78">
              <stop stopColor={color} />
              <stop offset="1" stopColor={color} stopOpacity=".34" />
            </radialGradient>
          ))}
        </defs>
        {spatial && count > 1 && (
          <ellipse
            cx={width / 2}
            cy={height / 2 - 19}
            rx={(width - caption - 20) / 2}
            ry={width < 520 ? 156 : 138}
            fill="none"
            stroke="#33594c"
            strokeDasharray="2 7"
          />
        )}
        {pairs}
        {points.map(({ x, y, r, index: i }) => {
          const g = groups[i],
            size = g.end - g.start
          const name = g.name.includes(' … ') ? g.name : g.name.split('/').at(-1) || g.name
          return (
            <g
              key={i}
              className="cluster-node"
              data-cluster={i}
              role="button"
              aria-pressed={selected === i}
              tabIndex={0}
              aria-label={g.name + ' · ' + size + (size === 1 ? ' file' : ' files')}
              transform={'translate(' + x + ' ' + y + ')'}
              textAnchor="middle"
              onClick={() => select(i)}
              onDoubleClick={() => expand(i)}
              onKeyDown={(e) => {
                const next =
                  e.key === 'ArrowRight'
                    ? (i + 1) % count
                    : e.key === 'ArrowLeft'
                      ? (i + count - 1) % count
                      : e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? count - 1
                          : undefined
                if (next !== undefined) {
                  e.preventDefault()
                  e.currentTarget.ownerSVGElement
                    ?.querySelector<SVGGElement>('[data-cluster="' + next + '"]')
                    ?.focus()
                  select(next)
                  return
                }
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  select(i)
                }
              }}
            >
              <title>
                {g.name} · {size} files · {g.internal} internal imports
              </title>
              {selected === i && (
                <circle
                  r={r + 10}
                  fill="none"
                  stroke={colors[i%colors.length]}
                  strokeOpacity=".48"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
              )}
              <circle className="cluster-ring" r={r + 4} fill="#0c1714" stroke={colors[i%colors.length]} />
              <circle r={r} fill={spatial ? 'url(#cluster-color-' + (i % colors.length) + ')' : colors[i%colors.length]} />
              <text y="4" fill="#0b1511" fontSize={size > 999 ? 10 : 12} fontWeight="800">
                {size}
              </text>
              <rect
                x={-caption / 2}
                y={r + 7}
                width={caption}
                height={24}
                rx={7}
                stroke={selected === i ? colors[i%colors.length] : '#3c534c'}
                fill="#11211d"
              />
              <text y={r + 23} className="map-label">
                {shorten(name, Math.max(5, Math.floor((caption - 8) / 8)))}
              </text>
            </g>
          )
        })}
      </svg>
      {spatial && count > 1 && (
        <div className="orbit-controls">
          <span>Drag to rotate</span>
          <button aria-label="Rotate left" onClick={() => rotate((y) => y - turn)}>
            <RotateCcw size={16} />
          </button>
          <button aria-label="Rotate right" onClick={() => rotate((y) => y + turn)}>
            <RotateCw size={16} />
          </button>
          <button onClick={() => rotate(0)}>Reset</button>
        </div>
      )}
    </div>
  )
}
