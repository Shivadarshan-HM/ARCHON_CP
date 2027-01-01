import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Maximize, Minimize, Focus, Expand } from 'lucide-react'
const Density = createContext(6)
export const useDensity = () => useContext(Density)

// Serialize the actual rendered geometry. Copy presentation properties only,
// keeping all paint references local and excluding controls and event handlers.
function saveDiagram(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  const nodes = Array.from(svg.querySelectorAll('*'))
  const clones = Array.from(copy.querySelectorAll('*'))
  const properties = [
    'color',
    'fill',
    'stroke',
    'stroke-width',
    'stroke-dasharray',
    'stroke-linecap',
    'opacity',
    'font-size',
    'font-weight',
    'text-anchor',
    'dominant-baseline',
  ]
  for (const [i, node] of nodes.entries()) {
    const style = getComputedStyle(node)
    const target = clones[i]
    for (const key of properties) {
      const value = style.getPropertyValue(key)
      if (value && !value.includes('url(')) target.setAttribute(key, value)
    }
    target.removeAttribute('tabindex')
    target.removeAttribute('role')
    target.removeAttribute('style')
  }
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('font-family', 'system-ui, sans-serif')
  const { width, height } = svg.viewBox.baseVal
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  background.setAttribute('width', '100%')
  background.setAttribute('height', '100%')
  background.setAttribute('fill', '#f6f9ff')
  copy.prepend(background)
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'archon-architecture.svg'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function MapFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState(false)
  const [wide, setWide] = useState(false)
  const [width, resize] = useState(0)
  const [full, setFull] = useState(false)
  const [available, allow] = useState(false)
  const canvas = () =>
    frame.current?.querySelector<SVGSVGElement>(
      '.map-stage svg.map-canvas,.map-stage .cluster-plot>svg,.map-stage .orbit-view>svg,.map-stage svg[viewBox^="0 0 "][width="100%"]',
    )
  useEffect(() => {
    const root = frame.current!
    const observer = new ResizeObserver(([item]) => resize(item.contentRect.width))
    observer.observe(root)
    const update = () => allow(!!canvas())
    const view = new MutationObserver(update)
    view.observe(root, { childList: true, subtree: true })
    update()
    const onFull = () => setFull(document.fullscreenElement === root)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocus(false)
    }
    document.addEventListener('fullscreenchange', onFull)
    document.addEventListener('keydown', escape)
    return () => {
      observer.disconnect()
      view.disconnect()
      document.removeEventListener('fullscreenchange', onFull)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  const size =
    width < 540 ? 4 : width < 960 ? 6 : Math.max(6, 2 * Math.floor(width / (wide ? 240 : 345)))
  return (
    <div ref={frame} className={'map-frame' + (focus ? ' map-focus' : '')}>
      <div className="graph-actions">
        <button aria-pressed={focus} onClick={() => setFocus(!focus)}>
          <Focus size={15} />
          {focus ? 'Exit focus' : 'Focus view'}
        </button>
        {width >= 960 && (
          <button aria-pressed={wide} onClick={() => setWide(!wide)}>
            <Expand size={15} />
            {wide ? 'Auto density' : 'More nodes'}
          </button>
        )}
        <button
          disabled={!available}
          onClick={() => {
            const svg = canvas()
            if (svg) saveDiagram(svg)
          }}
        >
          <Download size={15} />
          Save SVG
        </button>
        <button
          onClick={async () => {
            if (full) {
              await document.exitFullscreen()
              return
            }
            try {
              await frame.current!.requestFullscreen()
            } catch {
              setFocus(true)
            }
          }}
        >
          {full ? <Minimize size={15} /> : <Maximize size={15} />}
          {full ? 'Exit fullscreen' : 'Fullscreen'}
        </button>
      </div>
      <Density.Provider value={size}>{children}</Density.Provider>
    </div>
  )
}
