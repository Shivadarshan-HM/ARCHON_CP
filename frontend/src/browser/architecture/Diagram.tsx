import { useLayoutEffect, useRef, useState } from 'react'
import { Boxes, Braces, Folder, FileCode2, ChevronRight } from 'lucide-react'
import { layout, type Branch } from './model'

export function shorten(text: string, length: number) {
  const chars = Array.from(text)
  if (chars.length <= length) return text
  const cut = Math.floor(length / 2)
  return chars.slice(0, cut).join('') + '…' + chars.slice(-(length - cut - 1)).join('')
}
export const directions = {
  contains: 'Contains',
  out: 'Imports',
  in: 'Imported by',
  both: 'Mutual imports',
}
export function description(branch: Branch) {
  if (branch.annotation) return branch.annotation.detail
  const n = branch.node
  if (branch.direction !== 'contains')
    return directions[branch.direction] + ' · ' + branch.citations.length
  if (n.kind === 'file')
    return n.languages[0] + ' · ' + (n.incoming + n.outgoing + n.internal) + ' links'
  return n.count + (n.count === 1 ? ' file' : ' files') + ' · ' + n.languages.join(', ')
}

export type DiagramProps = {
  label: string
  note: string
  rows: Branch[]
  onOpen: (branch: Branch) => void
  graphLabel?: string
  selected?: string
  caption?: (branch: Branch) => string
  imports: boolean
}
export function Diagram({
  label,
  note,
  rows,
  onOpen,
  imports,
  selected,
  graphLabel,
  caption = description,
}: DiagramProps) {
  const box = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(800)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(Math.max(255, Math.floor(entry.contentRect.width))),
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  const { narrow, height, cx, cy, cardWidth, positions } = layout(width, rows.length)
  const radius = 78
  const Center = imports ? FileCode2 : Boxes
  return (
    <div ref={box} className="map-surface">
      <svg
        className="map-canvas"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="group"
        aria-label={graphLabel ?? (imports ? 'Directed import map' : 'Repository structure')}
      >
        <defs>
          <marker
            id="arch-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10L2 5Z" fill="#9ee5df" />
          </marker>
          <radialGradient id="hub">
            <stop stopColor="#274574" />
            <stop offset="1" stopColor="#13223a" />
          </radialGradient>
        </defs>
        {!narrow && (
          <g fill="none" stroke="#354a68">
            <circle cx={cx} cy={cy} r={radius + 26} opacity=".45" />
            <circle cx={cx} cy={cy} r={radius + 10} strokeDasharray="2 6" />
          </g>
        )}
        {narrow && positions.length > 0 && (
          <path
            d={`M${cx} ${cy} H18 V${positions[positions.length - 1].y}`}
            stroke={imports ? '#8ddbd2' : '#7194c5'}
            strokeWidth="1.6"
            strokeDasharray={imports ? undefined : '5 4'}
            fill="none"
          />
        )}
        {rows.map(({ node, direction }, i) => {
          const { x, y } = positions[i]
          const sign = x < cx ? -1 : 1
          const dy = narrow ? 0 : (y - cy) * 0.36
          const start = narrow ? 18 : cx + sign * Math.sqrt(radius * radius - dy * dy)
          const end = narrow ? x : sign === 1 ? x : x + cardWidth
          const mid = (start + end) / 2
          const d = narrow
            ? `M18 ${y} H${end}`
            : `M${start} ${cy + dy} C${mid} ${cy + dy} ${mid} ${y} ${end} ${y}`
          return (
            <path
              key={node.path}
              d={d}
              data-direction={direction}
              stroke={imports ? '#8ddbd2' : '#7194c5'}
              strokeWidth={imports ? 2 : 1.6}
              strokeDasharray={imports ? undefined : '5 4'}
              fill="none"
              markerStart={
                direction === 'in' || direction === 'both' ? 'url(#arch-arrow)' : undefined
              }
              markerEnd={
                direction === 'out' || direction === 'both' ? 'url(#arch-arrow)' : undefined
              }
            />
          )
        })}
        <g transform={`translate(${cx},${cy})`} textAnchor="middle">
          <title>{label}</title>
          {narrow ? (
            <rect
              width={Math.min(214, width - 48)}
              height="88"
              x={-Math.min(107, width / 2 - 24)}
              y="-44"
              rx="20"
              stroke="#76aaff"
              fill="url(#hub)"
            />
          ) : (
            <circle r={radius} stroke="#76aaff" strokeWidth="1.4" fill="url(#hub)" />
          )}
          <Center
            x="-13"
            y={narrow ? -35 : -43}
            width="26"
            height="26"
            color="#99c5ff"
            strokeWidth="1.6"
          />
          <text y="10" className="map-label">
            {shorten(label, narrow ? 22 : 16)}
          </text>
          <text className="map-secondary" y="30">
            {note}
          </text>
        </g>
        {rows.map((branch, i) => {
          const { node } = branch
          const { x, y } = positions[i]
          const Icon = branch.annotation?.symbol
            ? Braces
            : node.kind === 'folder'
              ? Folder
              : FileCode2
          const accessible =
            branch.annotation?.accessible ?? directions[branch.direction] + ' ' + node.path
          const name =
            !branch.annotation?.symbol &&
            imports &&
            rows.some(({ node: other }) => other.path !== node.path && other.name === node.name)
              ? node.path
              : node.name
          return (
            <g
              className={'map-node ' + node.kind + '-node'}
              role="button"
              tabIndex={0}
              key={node.path}
              aria-label={selected ? accessible + ' ' + caption(branch) : accessible}
              aria-pressed={selected && !imports ? selected === node.path : undefined}
              data-node={node.path}
              transform={`translate(${x},${y})`}
              onClick={() => onOpen(branch)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onOpen(branch)
                }
              }}
            >
              <title>{branch.annotation?.accessible ?? node.path + ' · ' + caption(branch)}</title>
              <rect className="node-bg" width={cardWidth} y="-33" height="66" rx="11" />
              <rect
                x="12"
                y="-16"
                width="32"
                height="32"
                rx="9"
                fill="currentColor"
                opacity=".12"
              />
              <Icon x="19" y="-9" width="18" height="18" />
              <text x="54" y="-4" className="map-label">
                {shorten(name, Math.floor((cardWidth - 76) / 8.2))}
              </text>
              <text x="54" y="15" className="map-secondary">
                {shorten(caption(branch), Math.floor((cardWidth - 68) / 6.8))}
              </text>
              <ChevronRight x={cardWidth - 22} y="-8" width="16" height="16" color="#9aacbf" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}
