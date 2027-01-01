import { FileCode } from 'lucide-react'
import type { LiveMap } from '../engine/liveArchitecture'

type PlotProps = {
  map: LiveMap
  rows: number[]
  chosen: number
  imports: boolean
  onSelect: (i: number) => void
}

// Use the same percentage coordinates for the SVG paths and the HTML buttons.
export function LivePlot({ map, rows, chosen, imports, onSelect }: PlotProps) {
  const center = imports ? map.groups[chosen].path : map.prefix || map.name
  const label = center.replace(/\/$/, '').split('/').pop()
  return (
    <div
      className="scan-scene"
      role="group"
      aria-label={imports ? 'Directed import map' : 'Repository structure'}
      onPointerMove={(event) => {
        if (event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches)
          return
        const el = event.currentTarget
        const rect = el.getBoundingClientRect()
        el.style.setProperty(
          '--scan-yaw',
          ((event.clientX - rect.left) / rect.width - 0.5) * 36 + 'deg',
        )
        el.style.setProperty(
          '--scan-pitch',
          ((event.clientY - rect.top) / rect.height - 0.5) * 22 + 'deg',
        )
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty('--scan-yaw')
        event.currentTarget.style.removeProperty('--scan-pitch')
      }}
    >
      <div className="scan-hub" title={center}>
        <span className="scan-rings" aria-hidden="true" />
        <div className="scan-stack" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <b>{label}</b>
      </div>
      {rows.map((i, index) => {
        const g = map.groups[i]
        const right = index % 2
        const side = right ? 1 : -1
        const count = Math.ceil((rows.length - right) / 2)
        const y = 50 + (Math.floor(index / 2) - (count - 1) / 2) * (count === 2 ? 49 : 32)
        const start = 50 + side * 6,
          end = 50 + side * 20,
          mid = 50 + side * 13
        const centralY = 48 + (y - 50) * 0.3
        const d = ['M', start, centralY, 'C', mid, centralY, mid, y, end, y].join(' ')
        const inbound = map.links[i][chosen] ?? 0
        const outbound = map.links[chosen][i] ?? 0
        const direction = !imports ? 'contains' : inbound ? (outbound ? 'both' : 'in') : 'out'
        const name = g.path.slice(map.prefix.length)
        const status = imports
          ? outbound + ' out \u00b7 ' + inbound + ' in'
          : g.skipped === g.eligible
            ? 'Skipped'
            : g.parsed + ' / ' + g.eligible + ' parsed'
        const selected = i === chosen
        return (
          <div key={g.path} className="scan-branch">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={d} data-direction={direction} />
              <path className="scan-packet" d="M0 0h.001" strokeLinecap="round">
                <animateMotion
                  path={d}
                  dur="2.6s"
                  begin={-index * .42 + 's'}
                  repeatCount="indefinite"
                  calcMode="linear"
                  keyTimes="0;1"
                  keyPoints={direction === 'in' ? '1;0' : '0;1'}
                />
              </path>
              {imports && !!outbound && (
                <path
                  d={['M', end - side * 1.4, y - 1.8, 'L', end, y, end - side * 1.4, y + 1.8].join(
                    ' ',
                  )}
                />
              )}
              {imports && !!inbound && (
                <path
                  d={[
                    'M',
                    start + side * 1.4,
                    centralY - 1.8,
                    'L',
                    start,
                    centralY,
                    start + side * 1.4,
                    centralY + 1.8,
                  ].join(' ')}
                />
              )}
            </svg>
            <button
              className="map-node"
              data-node={g.path}
              aria-pressed={imports ? undefined : selected}
              title={g.path + ' - ' + status}
              style={{
                left: right ? '83%' : '17%',
                top: y + '%',
                animationDelay: index * 45 + 'ms',
              }}
              onClick={() => onSelect(i)}
            >
              {g.path.endsWith('/') ? (
                <span className="scan-folder" aria-hidden="true" />
              ) : (
                <FileCode aria-hidden="true" />
              )}
              <span className="scan-node-text">
                <b>{name}</b>
                <span>{status}</span>
                {!imports && (
                  <span className="scan-track" aria-hidden="true">
                    <span style={{ width: (100 * g.parsed) / g.eligible + '%' }} />
                  </span>
                )}
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}
