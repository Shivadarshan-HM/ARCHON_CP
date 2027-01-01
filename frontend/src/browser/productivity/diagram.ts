import { pdf } from './pdf'
import type { imports } from './model'
import { literal } from '../exports/documents'

type Edges = ReturnType<typeof imports>
function safe(s: string) {
  return s
    .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
export function mermaid(edges: Edges) {
  const ids = new Map<string, string>()
  function id(path: string) {
    if (!ids.has(path)) ids.set(path, 'f' + ids.size)
    return ids.get(path)
  }
  const lines = edges.map((e) => id(e.source) + ' --> ' + id(e.target))
  const nodes = Array.from(
    ids,
    ([path, key]) =>
      key +
      '["' +
      path.replace(/[^\p{L}\p{N} _./-]/gu, (ch) => '#' + ch.codePointAt(0) + ';') +
      '"]',
  )
  return ['flowchart LR', ...nodes, ...lines].join('\n')
}
export function render(name: string, edges: Edges, animated = false, c?: CanvasRenderingContext2D) {
  const out = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 440" width="800" height="440" font-family="monospace">',
  ]
  function box(x: number, y: number, w: number, h: number, color: string) {
    out.push(
      '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        w +
        '" height="' +
        h +
        '" fill="' +
        color +
        '" rx="10"/>',
    )
    if (c) {
      c.fillStyle = color
      c.beginPath()
      c.roundRect(x, y, w, h, 10)
      c.fill()
    }
  }
  function text(s: string, x: number, y: number, size: number, color: string, max: number) {
    const label = s.length > max ? '…' + s.slice(1 - max) : s
    out.push(
      '<text x="' +
        x +
        '" y="' +
        y +
        '" font-size="' +
        size +
        '" fill="' +
        color +
        '"><title>' +
        safe(s) +
        '</title>' +
        safe(label) +
        '</text>',
    )
    if (c) {
      c.font = size + 'px monospace'
      c.fillStyle = color
      c.fillText(label, x, y, max * size * 0.62)
    }
  }
  box(0, 0, 800, 440, '#f3f7ff')
  box(0, 0, 800, 62, '#103ee4')
  text('ARCHON  /  ' + name, 20, 39, 18, 'white', 68)
  text('SOURCE', 22, 94, 14, '#385286', 30)
  text('IMPORTS', 476, 94, 14, '#385286', 30)
  edges.forEach(({ source, target }, i) => {
    const y = 112 + i * 80
    out.push(animated ? '<g opacity="0">' : '<g>')
    if (animated)
      out.push(
        '<animate attributeName="opacity" values="0;1" dur="0.6s" begin="' +
          i +
          's" fill="freeze"/>',
      )
    box(20, y, 310, 58, 'white')
    box(470, y, 310, 58, '#dbe7ff')
    text(source, 30, y + 35, 14, '#172649', 33)
    text(target, 480, y + 35, 14, '#12328a', 33)
    box(330, y + 28, 126, 2, '#103ee4')
    text('▶', 450, y + 35, 18, '#103ee4', 2)
    if (animated)
      out.push(
        '<circle cy="' +
          (y + 29) +
          '" r="5" fill="#103ee4" opacity="0"><animate attributeName="cx" from="330" to="450" dur="1s" begin="' +
          i +
          's"/><set attributeName="opacity" to="1" begin="' +
          i +
          's" dur="1s"/></circle>',
      )
    out.push('</g>')
  })
  return out.join('') + '</svg>'
}
export const formats = ['SVG', 'PNG', 'PDF', 'Mermaid', 'Markdown', 'Animated SVG']
export async function diagram(name: string, edges: Edges, format: string) {
  if (format === 'Markdown' || format === 'Mermaid') {
    const graph = mermaid(edges)
    const md =
      '# Imports for ' +
      literal(name) +
      '\n\n~~~mermaid\n' +
      graph +
      '\n~~~\n\n' +
      edges.map((e) => '- ' + literal(e.source) + ' → ' + literal(e.target)).join('\n')
    return new Blob([format === 'Markdown' ? md : graph], { type: 'text/plain' })
  }
  if (format.includes('SVG'))
    return new Blob([render(name, edges, format === 'Animated SVG')], { type: 'image/svg+xml' })
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = 880
  const c = canvas.getContext('2d')
  if (!c) throw Error()
  c.scale(2, 2)
  render(name, edges, false, c)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject()),
      format === 'PNG' ? 'image/png' : 'image/jpeg',
      0.95,
    ),
  )
  return format === 'PNG'
    ? blob
    : pdf(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height)
}
