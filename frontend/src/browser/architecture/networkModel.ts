import type { Finding } from '../engine/types'
import { parentOf, type MapData } from './model'

export const nameOf = (path: string) => path.split('/').at(-1) || path

export function testFile(path: string) {
  return /(^|\/)(__tests__|tests?|specs?)(\/|$)|(^|\/)(test_|spec_)|[._-](test|spec)s?\.[^/]+$/i.test(
    path,
  )
}
function role(path: string, routes: Set<string>, models: Set<string>) {
  if (testFile(path)) return 'Tests'
  if (routes.has(path)) return 'API'
  if (models.has(path)) return 'Data'
  const tokens = path
    .toLowerCase()
    .split(/[\/_.-]+/)
    .reverse()
  for (const t of tokens) {
    if (/^(preprocess(ing|or|ors)?|transforms?|transformers|cleaning)$/.test(t))
      return 'Preprocessing'
    if (/^(train(ing|er|ers)?|fit|tuning)$/.test(t)) return 'Training'
    if (/^(eval(uat(e|ion|or))?|metrics?|scoring)$/.test(t)) return 'Evaluation'
    if (/^(pipeline[s]?|workflows?)$/.test(t)) return 'Pipelines'
    if (/^(config(s|uration)?|settings|pyproject|tsconfig)$/.test(t)) return 'Config'
    if (/^(templates?|docs?|examples?|utils?|scripts?)$/.test(t))
      return t[0].toUpperCase() + t.slice(1)
  }
  if (/(^|\/)(api|routes?|handlers?|controllers?|endpoints?)(\/|\.)/i.test(path)) return 'API'
  if (
    /(^|\/)(db|database|data|repositories|models|schemas?|migrations?|storage)(\/|\.)|\.(sql|prisma)$/i.test(
      path,
    )
  )
    return 'Data'
  if (/(^|\/)(ml|ai|training|inference|embeddings|datasets?|llms?)(\/|\.)/i.test(path)) return 'ML'
  if (
    /(^|\/)(frontend|client|components?|views?|pages|ui|web)(\/|\.)|\.(jsx|tsx|vue|svelte|html|css)$/i.test(
      path,
    )
  )
    return 'Frontend'
  if (/(^|\/)(services?|domain|backend|server|core|business|workers?)(\/|\.)/i.test(path))
    return 'Services'
  return (
    path
      .split('/')
      .slice(0, -1)
      .find((t) => !['src', 'lib', 'packages', 'app'].includes(t)) ||
    (path.includes('/') ? 'Source' : 'Root')
  )
}
export function networkIndex(graph: MapData, findings: Finding[]) {
  const routes = new Set<string>(),
    models = new Set<string>()
  for (const f of findings) {
    if (f.kind === 'route') routes.add(f.path)
    if (f.kind === 'model') models.add(f.path)
  }
  const incoming = new Map<string, Map<string, number>>(),
    outgoing = new Map<string, Map<string, number>>()
  function add(map: typeof incoming, a: string, b: string, line: number) {
    let links = map.get(a)
    if (!links) map.set(a, (links = new Map()))
    if (!links.has(b)) links.set(b, line)
  }
  for (const { source, target, line } of graph.links)
    if (source !== target) {
      add(outgoing, source, target, line)
      add(incoming, target, source, line)
    }
  const layer = new Map<string, string>(),
    degree = new Map<string, number>()
  const paths = graph.sortedPaths().slice()
  for (const p of paths) {
    layer.set(p, role(p, routes, models))
    const adjacent = new Set(outgoing.get(p)?.keys())
    incoming.get(p)?.forEach((_, q) => adjacent.add(q))
    degree.set(p, adjacent.size)
  }
  paths.sort((a, b) => degree.get(b)! - degree.get(a)!)
  const ranked = paths.map((p) => degree.get(p)!).filter(Boolean)
  const high = Math.max(2, ranked[Math.floor(ranked.length * 0.1)] ?? 1)
  const medium = Math.min(high, Math.max(2, ranked[Math.floor(ranked.length * 0.4)] ?? 1))
  return { layer, paths, incoming, outgoing, degree, cuts: [medium, high] }
}
export type Net = ReturnType<typeof networkIndex>
// Store a predecessor per file instead of copying every path in a long chain.
export function walk(start: string, links: Net['incoming']) {
  const queue = [start],
    via = new Map<string, string>()
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]
    links.get(p)?.forEach((_, q) => {
      if (q !== start && !via.has(q)) {
        via.set(q, p)
        queue.push(q)
      }
    })
  }
  const direct = links.get(start)?.size ?? 0
  return {
    via,
    direct: queue.slice(1, direct + 1),
    indirect: queue.slice(direct + 1),
    path(end: string) {
      const result = [end]
      while (via.has(end)) {
        end = via.get(end)!
        result.push(end)
      }
      return result.reverse()
    },
  }
}
export function heat(degree: number, cuts: number[]) {
  return !degree ? 0 : degree >= cuts[1] ? 3 : degree >= cuts[0] ? 2 : 1
}
export type Block = { label: string; files: string[]; degree: number }
export type Shelf = { label: string; files: string[]; blocks: Block[] }
type Links = Map<Block, Map<Block, number>>
function link(map: Links, a?: Block, b?: Block) {
  if (!a || !b || a === b) return
  let row = map.get(a)
  if (!row) map.set(a, (row = new Map()))
  row.set(b, (row.get(b) ?? 0) + 1)
}
// Expand from high-degree seeds along actual imports, then fill disconnected
// space in directory order. Bounded batches keep every drill-down smaller.
function clustersFor(net: Net, paths: string[], slots: number) {
  const remaining = new Set(paths)
  const ordered = paths.slice().sort()
  let cursor = 0
  const batches: string[][] = []
  for (const seed of paths) {
    if (!remaining.delete(seed)) continue
    const batch = [seed],
      limit = Math.ceil((remaining.size + 1) / (slots - batches.length))
    const visit = (_: number, p: string) => {
      if (batch.length < limit && remaining.delete(p)) batch.push(p)
    }
    for (let i = 0; i < limit; i++) {
      if (!batch[i]) {
        while (!remaining.has(ordered[cursor])) cursor++
        batch.push(ordered[cursor])
        remaining.delete(ordered[cursor++])
      }
      net.outgoing.get(batch[i])?.forEach(visit)
      net.incoming.get(batch[i])?.forEach(visit)
    }
    batches.push(batch)
  }
  return batches
}
type Walk = ReturnType<typeof walk>
export function layout(
  net: Net,
  files: string[],
  selected: string,
  layers: boolean,
  clusters: boolean,
  trace: string[],
  page: number,
  compact = false,
  grid = { cols: compact ? 3 : 6, rows: 4 },
  indirect?: [Walk, Walk],
) {
  const { cols, rows } = grid,
    size = cols * rows
  const shelves: Shelf[] = [],
    owner = new Map<string, Block>(),
    edges: Links = new Map(),
    lit: Links = new Map()
  let pages = 1
  function block(paths: string[], label = ''): Block {
    const b = { files: paths, label: paths.length === 1 ? nameOf(paths[0]) : label, degree: 0 }
    for (const p of paths) {
      owner.set(p, b)
      b.degree = Math.max(b.degree, net.degree.get(p)!)
    }
    return b
  }
  function shelf(label: string, paths: string[], blocks: Block[]) {
    for (let i = 0; i < blocks.length; i += cols)
      shelves.push({ label, files: paths, blocks: blocks.slice(i, i + cols) })
  }
  const pairs: [string, string][] = []
  if (trace.length) {
    const step = Math.max(1, Math.ceil((trace.length - 2) / (size - 2)))
    const blocks = [block([trace[0]])]
    for (let i = 1; i < trace.length - 1; i += step) {
      const part = trace.slice(i, Math.min(i + step, trace.length - 1))
      blocks.push(block(part, 'Steps ' + (i + 1) + '–' + (i + part.length)))
    }
    blocks.push(block([trace[trace.length - 1]]))
    shelf('Path', trace, blocks)
    for (let i = 1; i < trace.length; i++) pairs.push([trace[i - 1], trace[i]])
  } else {
    const priority = new Set([selected])
    if (indirect) {
      // One predecessor per reachable node, including only first hops
      // which actually lead to indirect targets.
      const seen = new Set<string>()
      indirect.forEach((tree, index) => {
        seen.clear()
        for (const end of tree.indirect) {
          let p = end
          while (p !== selected && !seen.has(p)) {
            seen.add(p)
            const prev = tree.via.get(p)!
            priority.add(prev)
            priority.add(p)
            pairs.push(index ? [prev, p] : [p, prev])
            p = prev
          }
        }
      })
    } else {
      net.incoming.get(selected)?.forEach((_, p) => {
        pairs.push([p, selected])
        priority.add(p)
      })
      net.outgoing.get(selected)?.forEach((_, p) => {
        pairs.push([selected, p])
        priority.add(p)
      })
    }
    const scope = new Set(files)
    const focus = [...priority].filter((p) => scope.has(p))
    const rest = files.filter((p) => !priority.has(p))
    if (!clusters) {
      const pinned = focus.slice(0, Math.min(size - 1, Math.max(3, Math.floor(size / 2))))
      const others = focus.slice(pinned.length).concat(rest)
      const room = size - pinned.length
      pages = Math.max(1, Math.ceil(others.length / room))
      const start = Math.min(page, pages - 1) * room
      const visible = pinned.concat(others.slice(start, start + room))
      for (let i = 0; i < visible.length; i += cols) {
        const row = visible.slice(i, i + cols)
        const roles = new Set(row.map((p) => net.layer.get(p)!))
        shelf(
          layers && roles.size === 1 ? [...roles][0] : 'Files',
          row,
          row.map((p) => block([p])),
        )
      }
    } else {
      const groups = new Map<string, string[]>()
      for (const p of focus.concat(rest)) {
        const key = layers ? net.layer.get(p)! : 'Files'
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(p)
      }
      const entries = [...groups]
      if (entries.length > rows)
        entries.push(['More', entries.splice(rows - 1).flatMap(([, ps]) => ps)])
      const allocations = entries.map(() => 1)
      for (let i = entries.length; i < rows && entries.length; i++) {
        let best = 0
        entries.forEach(([, ps], j) => {
          if (ps.length / allocations[j] > entries[best][1].length / allocations[best]) best = j
        })
        allocations[best]++
      }
      entries.forEach(([label, ps], i) => {
        const cap = allocations[i] * cols
        if (ps.length <= cap) {
          shelf(
            label,
            ps,
            ps.map((p) => block([p])),
          )
          return
        }
        const singles = ps.filter((p) => priority.has(p)).slice(0, cap - 1)
        const used = new Set(singles)
        const blocks = singles.map((p) => block([p]))
        for (const batch of clustersFor(
          net,
          ps.filter((p) => !used.has(p)),
          Math.min(cap - blocks.length, Math.ceil((ps.length - blocks.length) / 4)),
        )) {
          const seed = batch[0],
            dir = parentOf(seed)
          const title =
            dir && batch.every((p) => parentOf(p) === dir)
              ? nameOf(dir.replace(/\/$/, ''))
              : nameOf(seed)
          blocks.push(block(batch, title + ' · ' + batch.length))
        }
        shelf(label, ps, blocks)
      })
    }
  }
  for (const [p, a] of owner) net.outgoing.get(p)?.forEach((_, q) => link(edges, a, owner.get(q)))
  for (const [p, q] of pairs) link(lit, owner.get(p), owner.get(q))
  const names = new Map<string, Block[]>()
  for (const b of new Set(owner.values())) {
    const list = names.get(b.label) ?? []
    list.push(b)
    names.set(b.label, list)
  }
  for (const list of names.values())
    if (list.length > 1) {
      let suffixes: string[] = []
      for (let n = 2; n <= 16; n++) {
        suffixes = list.map((b) =>
          b.files[0]
            .split('/')
            .slice(b.files.length > 1 ? 1 - n : -n)
            .join('/'),
        )
        if (new Set(suffixes).size === list.length) break
      }
      list.forEach((b, i) => {
        b.label = suffixes[i] + (b.files.length > 1 ? ' · ' + b.files.length : '')
      })
    }
  return {
    shelves,
    owner,
    edges,
    lit,
    pages,
    cuts: net.cuts,
    shown: pairs.filter(([p, q]) => owner.has(p) && owner.has(q)).length,
    total: pairs.length,
  }
}
