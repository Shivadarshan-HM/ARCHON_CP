import { useState, useRef, type ReactNode } from 'react'
import { CodeXml, Minus, Plus, Maximize } from 'lucide-react'
export function useMapModel(emblem?: ReactNode, sculpture?:ReactNode) {
  const [zoom, scale] = useState(100)
  const [angle, rotate] = useState(0)
  const [pitch, tilt] = useState(0)
  const drag = useRef<{ x: number; y: number; angle: number; pitch: number } | null>(null)
  const limit = (n: number) => Math.max(-22, Math.min(18, n))
  const model = (
    <div
      className="api-object"
      role="group"
      tabIndex={0}
      aria-label="Rotate model by dragging or using arrow keys"
      title="Drag or use arrow keys to rotate"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, angle, pitch }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (d) {
          rotate(d.angle + e.clientX - d.x)
          tilt(limit(d.pitch + (d.y - e.clientY) * 0.5))
        }
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onKeyDown={(e) => {
        if (!e.key.startsWith('Arrow')) return
        e.preventDefault()
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          rotate(angle + (e.key === 'ArrowRight' ? 15 : -15))
        else tilt(limit(pitch + (e.key === 'ArrowUp' ? 5 : -5)))
      }}
    >
      {emblem && (
        <span
          className="usage-emblem"
          style={{ transform: 'rotateY(' + angle + 'deg) rotateX(' + pitch + 'deg)' }}
        >
          {emblem}
        </span>
      )}
      <div
        style={{
          transform: 'rotateX(' + (57 + pitch) + 'deg) rotateZ(' + (45 + angle) + 'deg)',
        }}
      >
        <i />
        <i />
        <i />
        <i />
        <i>{!emblem && !sculpture && <CodeXml />}</i>
        {sculpture}
      </div>
    </div>
  )
  const controls = (
    <div className="studio-zoom">
      <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => scale(zoom - 10)}>
        <Minus />
      </button>
      {zoom}%
      <button aria-label="Zoom in" disabled={zoom >= 140} onClick={() => scale(zoom + 10)}>
        <Plus />
      </button>
      <button
        aria-label="Reset map"
        onClick={() => {
          scale(100)
          tilt(0)
          rotate(0)
        }}
      >
        <Maximize />
      </button>
    </div>
  )
  return { model, controls, zoom }
}
