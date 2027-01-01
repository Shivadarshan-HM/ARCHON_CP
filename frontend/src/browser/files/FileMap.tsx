import { useRef, useState, type CSSProperties } from 'react'
import { Maximize, Minus, Plus, RotateCcw, Orbit, TriangleAlert } from 'lucide-react'
import { Pager } from '../MapPager'
import { base, parents, type Dependency } from './model'

export function FolderModel() {
  return (
    <span className="folder-model" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}
function Document({ path }: { path: string }) {
  const parts = base(path).split('.')
  return (
    <span className="doc-model" aria-hidden="true">
      {parts.length > 1 ? parts.at(-1)!.slice(0, 4).toUpperCase() : '</>'}
    </span>
  )
}
export function FileMap({
  path,
  name,
  deps,
  page,
  total,
  turn,
  folder,
  select,
  show,
}: {
  path: string
  name: string
  page: number
  total: number
  turn: (n: number) => void
  deps: Dependency[]
  folder: (dir: string) => void
  select: (d: Dependency) => void
  show: () => void
}) {
  const dir = parents(path).at(-1)!
  return (
    <MapFrame
      title="File map"
      pager={<Pager what="map imports" index={page} size={2} total={total} move={turn} />}
      legend={
        <div className="walk-key">
          <span>Folder</span>
          <span>Local import</span>
          <span>External package</span>
          {deps.some((d) => d.kind === 'Unresolved') && <span>Unresolved</span>}
        </div>
      }
    >
      <svg
        className="walk-lines"
        viewBox="0 0 600 500"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          {['folder', 'local', 'external', 'unknown'].map((k, i) => (
            <marker
              key={k}
              id={'files-' + k}
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <path fill={['#8795af', '#1646fa', '#853be4', '#c97314'][i]} d="M0 0L5 3L0 6Z" />
            </marker>
          ))}
        </defs>
        {dir && <path d="M300 60 V150" className="wire" markerEnd="url(#files-folder)" />}
        <path
          d={dir ? 'M300 183 V247' : 'M300 68 V247'}
          className="lit"
          markerEnd="url(#files-local)"
        />
        {deps.map((d, i) => {
          const x = deps.length === 1 ? 300 : i ? 445 : 155
          const type =
            d.kind === 'Local import'
              ? 'local'
              : d.kind === 'External package'
                ? 'external'
                : 'unknown'
          const line =
            'M300 310 V345 Q300 374 ' +
            (300 + (x - 300) * 0.45) +
            ' 374 H' +
            (300 + (x - 300) * 0.65) +
            ' Q' +
            x +
            ' 374 ' +
            x +
            ' 400 V419'
          return (
            <g key={i}>
              <path className={'lit ' + type} d={line} markerEnd={'url(#files-' + type + ')'} />
              <path className="spark" d={line} />
            </g>
          )
        })}
      </svg>
      <button className="file-tile file-root" title={name} onClick={() => folder('')}>
        <FolderModel />
        <b>{name}</b>
      </button>
      {dir && (
        <button className="file-tile file-parent" title={dir} onClick={() => folder(dir)}>
          <FolderModel />
          <b>{base(dir)}/</b>
        </button>
      )}
      <button className="file-tile file-center" title={path} onClick={show}>
        <Document path={path} />
        <b>{base(path)}</b>
      </button>
      {!!deps.length && <span className="import-label">imports</span>}
      {deps.map((d, i) => (
        <button
          key={i}
          className="file-tile file-leaf"
          title={d.name + ' · ' + d.kind}
          style={{ left: deps.length === 1 ? '50%' : i ? '74.17%' : '25.83%' }}
          onClick={() => select(d)}
        >
          {d.kind === 'Local import' ? (
            <Document path={d.name} />
          ) : d.kind === 'External package' ? (
            <span className="walk-icon" aria-hidden="true">
              <b>
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </b>
            </span>
          ) : (
            <TriangleAlert />
          )}
          <b>{d.kind === 'External package' ? d.name : base(d.name)}</b>
        </button>
      ))}
    </MapFrame>
  )
}

export function MapFrame({
  title,
  pager,
  legend,
  children,
}: {
  title: string
  pager?: React.ReactNode
  legend?: React.ReactNode
  children: React.ReactNode
}) {
  const [zoom, scale] = useState(100)
  const [angle, rotate] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; ax: number; ay: number; moved: boolean } | undefined>(
    undefined,
  )
  function reset() {
    scale(100)
    rotate({ x: 0, y: 0 })
  }
  return (
    <div className="api-map walk-map file-map">
      <div className="walk-bar">
        <strong>{title}</strong>
        <button aria-label={'Fit ' + title.toLowerCase()} onClick={reset}>
          <Maximize />
        </button>
        <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => scale(zoom - 10)}>
          <Minus />
        </button>
        <small>{zoom}%</small>
        <button aria-label="Zoom in" disabled={zoom >= 180} onClick={() => scale(zoom + 10)}>
          <Plus />
        </button>
      </div>
      {pager}
      <div className="walk-scroll file-window">
        <div
          className="file-stage"
          style={
            {
              width: zoom + '%',
              height: zoom + '%',
              '--factor': zoom / 100,
              '--rx': angle.x + 'deg',
              '--ry': angle.y + 'deg',
              '--turn': angle.y + 'deg',
            } as CSSProperties
          }
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, ax: angle.x, ay: angle.y, moved: false }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || !e.buttons) return
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y
            if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return
            d.moved = true
            e.currentTarget.setPointerCapture(e.pointerId)
            rotate({ x: Math.min(40, Math.max(-40, d.ax - dy * 0.5)), y: d.ay + dx * 0.72 })
          }}
          onClickCapture={(e) => {
            if (e.detail && drag.current?.moved) {
              e.stopPropagation()
              drag.current = undefined
            }
          }}
        >
          {children}
        </div>
      </div>
      {legend}
      <div className="walk-player">
        <Orbit /> Drag to rotate{' '}
        <button onClick={reset}>
          <RotateCcw />
          Reset view
        </button>
      </div>
    </div>
  )
}
