import { layoutGraph3D } from '../frontend/src/graph3dLayout.js'
import type { Notice, Report } from './model'

const el = (id: string) => document.getElementById(id)!
const files = el('files') as HTMLSelectElement
const picker = el('picker') as HTMLInputElement
const field = document.querySelector<HTMLInputElement>('input[type=url]')!
const status = el('status')
const svg = (name: string, attrs: Record<string, string | number>) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  return node
}
let active: Worker | undefined, timeout: number
function reset(message: string, state = 'idle') {
  active?.terminate()
  active = undefined
  window.clearTimeout(timeout)
  status.dataset.state = state
  status.textContent = message
  for (const id of ['results', 'cancel', 'clear']) el(id).hidden = true
  for (const id of ['files', 'facts', 'scene', 'name', 'coverage', 'timings', 'notice', 'caption'])
    el(id).replaceChildren()
  el('prev').onclick = el('next').onclick = null
  el('page').textContent = ''
  files.onchange = el('rotate').onclick = null
  picker.value = ''
  field.value = ''
}
function render(r: Report, started: number, transfer: number) {
  reset(
    r.partial
      ? 'Partial analysis'
      : r.files.length
        ? 'Eligible files parsed'
        : 'No eligible sources',
    'done',
  )
  el('results').hidden = el('clear').hidden = false
  el('name').textContent = r.name
  el('coverage').textContent = [
    r.listed + ' files listed',
    r.eligible + ' eligible',
    r.fetched + ' read',
    r.files.length + ' parsed',
    r.eligible - r.files.length + ' eligible skipped',
    r.edges.length + ' resolved imports',
    r.unknown + ' external or unresolved',
  ].join(' · ')
  el('notice').textContent = [
    r.commit,
    r.warning,
    ...Object.entries(r.issues).map(([k, v]) => k + ' (' + v + ')'),
  ]
    .filter(Boolean)
    .join(' · ')
  const index = new Map(r.files.map((f) => [f.path, f]))
  const pages = el('pages'),
    prev = el('prev') as HTMLButtonElement,
    next = el('next') as HTMLButtonElement
  const pageSize = 80
  let page = -1
  pages.hidden = r.files.length <= pageSize
  function showPage(n: number) {
    if (page === n) return
    page = n
    const options = document.createDocumentFragment()
    for (const f of r.files.slice(n * pageSize, (n + 1) * pageSize))
      options.append(new Option(f.path, f.path))
    files.replaceChildren(options)
    prev.disabled = n === 0
    next.disabled = (n + 1) * pageSize >= r.files.length
    el('page').textContent = n + 1 + ' / ' + Math.ceil(r.files.length / pageSize)
  }
  prev.onclick = () => select(r.files[(page - 1) * pageSize].path)
  next.onclick = () => select(r.files[(page + 1) * pageSize].path)
  files.disabled = !r.files.length
  let angle = 0
  function select(path: string) {
    showPage(Math.max(0, Math.floor(r.files.findIndex((f) => f.path === path) / pageSize)))
    files.value = path
    const details = el('facts')
    details.replaceChildren()
    const f = index.get(path)
    const edges = r.edges.filter((e) => e.source === path || e.target === path)
    const ids = [...new Set([path, ...edges.flatMap((e) => [e.source, e.target])])]
      .filter(Boolean)
      .slice(0, 9)
    const links = edges.filter((e) => ids.includes(e.source) && ids.includes(e.target)).slice(0, 30)
    const layout = layoutGraph3D(
      ids.map((id) => ({ id })),
      links,
    )
    const scene = el('scene')
    scene.replaceChildren()
    // Use the legacy 3D layout, projecting the immediate neighborhood around the selection.
    const neighbors = ids.slice(1).sort((a, b) => layout.get(a)![0] - layout.get(b)![0])
    const points = new Map([[path, [300, 188]]])
    for (const [i, id] of neighbors.entries()) {
      const t = angle + (i * 2 * Math.PI) / neighbors.length
      const z = layout.get(id)![2]
      points.set(id, [300 + (202 + Math.tanh(z) * 14) * Math.cos(t), 188 + 142 * Math.sin(t)])
    }
    for (const { source, target } of links) {
      const [x, y] = points.get(source)!,
        [a, b] = points.get(target)!
      const theta = Math.atan2(b - y, a - x)
      scene.append(
        svg('line', {
          x1: x,
          y1: y,
          x2: a - 16 * Math.cos(theta),
          y2: b - 16 * Math.sin(theta),
          stroke: '#96c778',
          'stroke-width': 2,
          'marker-end': 'url(#arrow)',
        }),
      )
    }
    for (const id of ids) {
      const [x, y] = points.get(id)!
      const g = svg('g', { 'data-path': id, transform: 'translate(' + x + ' ' + y + ')' })
      const label = svg('text', { y: 32, 'text-anchor': 'middle' })
      label.textContent = id.split('/').pop()!.slice(-16)
      const title = svg('title', {})
      title.textContent = id
      g.append(title, svg('circle', { r: 15, fill: id === path ? '#beed91' : '#7ed4c6' }), label)
      g.onclick = () => select(id)
      scene.append(g)
    }
    el('caption').textContent = f
      ? 'Arrows point to imported files. Showing ' +
        links.length +
        ' of ' +
        edges.length +
        ' adjacent links.'
      : 'No parsed files to map.'
    ;(el('rotate') as HTMLButtonElement).disabled = !neighbors.length
    if (!f) return
    const summary = document.createElement('p')
    summary.textContent =
      f.language + ' · ' + f.symbols.length + (f.symbols.length === 1 ? ' definition · ' : ' definitions · ') + edges.length + (edges.length === 1 ? ' link' : ' links')
    details.append(summary)
    for (const edge of edges.slice(0, 100)) {
      const button = document.createElement('button')
      button.textContent = edge.source + ':' + edge.line + ' → ' + edge.target
      button.onclick = () => select(edge.source === path ? edge.target : edge.source)
      details.append(button)
    }
    for (const symbol of f.symbols.slice(0, 100)) {
      const row = document.createElement('p')
      row.textContent = 'L' + symbol.line + '   ' + symbol.name
      details.append(row)
    }
    if (edges.length > 100 || f.symbols.length > 100)
      details.append('Showing the first 100 of each kind.')
  }
  files.onchange = () => select(files.value)
  el('rotate').onclick = () => {
    angle += Math.PI / 6
    select(files.value)
  }
  select(r.edges[0]?.source ?? r.files[0]?.path ?? '')
  const metrics = {
    ...r,
    files: r.files.length,
    edges: r.edges.length,
    transferMs: transfer,
    elapsedMs: performance.now() - started,
  }
  el('timings').textContent =
    'Parser setup ' +
    r.initMs.toFixed(0) +
    ' ms · parsing ' +
    r.parseMs.toFixed(0) +
    ' ms · total ' +
    metrics.elapsedMs.toFixed(0) +
    ' ms'
  // Phase 1 test signal. Keep file contents out of metrics.
  window.dispatchEvent(new CustomEvent('analysis-complete', { detail: metrics }))
}
function start(data: File | string) {
  reset('Starting worker', 'busy')
  el('cancel').hidden = false
  const started = performance.now()
  const worker = (active = new Worker('./worker.js', { type: 'module' }))
  timeout = window.setTimeout(() => reset('Analysis timed out. Try a smaller ZIP.', 'error'), 90000)
  worker.onerror = () => {
    if (worker === active) reset('Worker failed to load or run.', 'error')
  }
  worker.onmessage = ({ data: msg }: { data: Notice }) => {
    if (worker !== active) return
    if ('error' in msg) reset(msg.error, 'error')
    else if ('result' in msg)
      render(
        msg.result,
        started,
        performance.timeOrigin + performance.now() - msg.result.transferStart,
      )
    else status.textContent = msg.stage + (msg.total ? ' · ' + msg.done + ' / ' + msg.total : '')
  }
  worker.postMessage(data)
}
document.querySelector('form')!.onsubmit = (e) => {
  e.preventDefault()
  start(field.value)
}
el('local').onclick = () => picker.click()
picker.onchange = () => {
  if (picker.files?.length) start(picker.files[0])
}
el('cancel').onclick = () => reset('Analysis cancelled.')
el('clear').onclick = () => reset('Results cleared.')
