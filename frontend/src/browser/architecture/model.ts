import type { DependencyEdge, SourceFileAnalysis } from '../../types/api'

export type Citation = { source: string; target: string; line: number }
export type Vertex = {
  path: string
  name: string
  kind: 'folder' | 'file'
  count: number
  languages: string[]
  internal: number
  incoming: number
  outgoing: number
}
export type Branch = {
  annotation?: { detail: string; accessible: string; symbol: boolean }
  node: Vertex
  direction: 'contains' | 'in' | 'out' | 'both'
  citations: Citation[]
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const parentOf = (path: string) =>
  path.slice(0, path.replace(/\/$/, '').lastIndexOf('/') + 1)

const compareLinks = (a: Citation, b: Citation) =>
  compare(a.source, b.source) || a.line - b.line || compare(a.target, b.target)
export function buildMap(files: SourceFileAnalysis[], edges: DependencyEdge[]) {
  const nodes = new Map<string, Vertex>()
  const adjacency = new Map<string, Citation[]>()
  for (const { path, language } of files) {
    if (nodes.has(path)) throw Error('Duplicate source path')
    nodes.set(path, {
      path,
      name: path.split('/').at(-1)!,
      kind: 'file',
      count: 1,
      languages: [language],
      internal: 0,
      incoming: 0,
      outgoing: 0,
    })
    adjacency.set(path, [])
  }
  const links: Citation[] = []
  for (const { source, target, line, kind, relation, resolution_status } of edges) {
    const from = nodes.get(source),
      to = nodes.get(target)
    if (
      !from ||
      !to ||
      kind !== 'internal' ||
      relation !== 'imports' ||
      resolution_status !== 'resolved' ||
      !line ||
      !Number.isSafeInteger(line) ||
      line < 1
    )
      continue
    const link = { source, target, line }
    links.push(link)
    adjacency.get(source)!.push(link)
    if (source === target) from.internal++
    else {
      adjacency.get(target)!.push(link)
      from.outgoing++
      to.incoming++
    }
  }
  // Build one sorted path index only when a folder is explored. A binary
  // search skips siblings outside its range, even for similarly named paths.
  let sorted: string[] | undefined
  const sortedPaths = () => (sorted ??= [...nodes.keys()].sort(compare))
  function lower(paths: string[], key: string) {
    let lo = 0,
      hi = paths.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (paths[mid] < key) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  function* pathsIn(folder: string) {
    if (!folder) {
      yield* nodes.keys()
      return
    }
    const paths = sortedPaths()
    for (let i = lower(paths, folder); i < paths.length && paths[i].startsWith(folder); i++)
      yield paths[i]
  }
  function* childrenOf(folder: string) {
    const paths = sortedPaths()
    let i = lower(paths, folder)
    while (i < paths.length && paths[i].startsWith(folder)) {
      const path = paths[i]
      const slash = path.indexOf('/', folder.length)
      if (slash < 0) {
        yield { path, count: 1 }
        i++
        continue
      }
      // '0' immediately follows '/' in the UTF-16 order used by compare.
      const end = lower(paths, path.slice(0, slash) + '0')
      yield { path: path.slice(0, slash + 1), count: end - i }
      i = end
    }
  }
  return { nodes, links, adjacency, pathsIn, childrenOf, sortedPaths }
}
export type MapData = ReturnType<typeof buildMap>

// Partition parsed files by the next real path component. Each resolved import
// belongs to one internal group or crosses exactly one pair at this level.
export function structure(data: MapData, prefix: string) {
  const children = new Map<string, Vertex>()
  const owner = new Map<string, Vertex>()
  let total = 0
  for (const path of data.pathsIn(prefix)) {
    const file = data.nodes.get(path)!
    total++
    const slash = file.path.indexOf('/', prefix.length)
    if (slash < 0) {
      children.set(file.path, { ...file, internal: 0, incoming: 0, outgoing: 0 })
      owner.set(file.path, children.get(file.path)!)
    } else {
      const path = file.path.slice(0, slash + 1)
      let folder = children.get(path)
      if (!folder) {
        folder = {
          path,
          name: path.slice(prefix.length, -1),
          kind: 'folder',
          count: 0,
          languages: [],
          internal: 0,
          incoming: 0,
          outgoing: 0,
        }
        children.set(path, folder)
      }
      folder.count++
      if (!folder.languages.includes(file.languages[0])) folder.languages.push(file.languages[0])
      owner.set(file.path, folder)
    }
  }
  let internal = 0,
    boundary = 0
  const crossLinks: Citation[] = []
  // Count internal edges at the source, plus incoming boundary edges.
  function* scopedLinks() {
    if (!prefix) {
      yield* data.links
      return
    }
    for (const path of owner.keys()) {
      for (const edge of data.adjacency.get(path)!)
        if (edge.source === path || !owner.has(edge.source)) yield edge
    }
  }
  for (const link of scopedLinks()) {
    const { source, target } = link
    const a = owner.get(source),
      b = owner.get(target)
    if (!a && !b) continue
    if (a && a === b) {
      a.internal++
      internal++
      continue
    }
    if (a) a.outgoing++
    if (b) b.incoming++
    if (a && b) crossLinks.push(link)
    else boundary++
  }
  const branches: Branch[] = Array.from(children.values(), (node) => {
    node.languages.sort()
    return { node, direction: 'contains', citations: [] }
  })
  branches.sort(
    (a, b) =>
      Number(b.node.kind === 'folder') - Number(a.node.kind === 'folder') ||
      b.node.count - a.node.count ||
      compare(a.node.path, b.node.path),
  )
  return {
    branches,
    total,
    internal,
    crossing: crossLinks.length,
    crossLinks: crossLinks.sort(compareLinks),
    boundary,
  }
}

// A neighbour with imports in both directions gets one spoke and two arrows.
// Self-imports stay in the evidence list, never a second copy of the centre.
export function neighborhood(data: MapData, path: string) {
  const groups = new Map<string, Branch>()
  const citations = [...(data.adjacency.get(path) ?? [])].sort(compareLinks)
  for (const link of citations) {
    const out = link.source === path
    const other = out ? link.target : link.source
    if (other === path) continue
    const direction = out ? 'out' : 'in'
    let group = groups.get(other)
    if (!group) {
      group = { node: data.nodes.get(other)!, direction, citations: [] }
      groups.set(other, group)
    }
    if (direction !== group.direction) group.direction = 'both'
    group.citations.push(link)
  }
  return {
    branches: Array.from(groups.values()).sort((a, b) => compare(a.node.path, b.node.path)),
    citations,
  }
}

export const pageSize = 6
// Fixed lanes keep labels apart. Narrow displays use a single vertical branch.
export function layout(width: number, count: number) {
  const narrow = width < 620
  const height = narrow ? Math.max(205, 127 + count * 77) : Math.max(354,Math.ceil(count/2)*105+39)
  const cx = width / 2,
    cy = narrow ? 60 : height / 2
  const cardWidth = narrow ? width - 68 : Math.min(226, Math.floor(width * 0.276))
  const positions = Array.from({ length: count }, (_, i) => {
    if (narrow) return { x: width - 16 - cardWidth, y: 160 + i * 77 }
    const right = i % 2 === 1
    const rows = right ? Math.floor(count / 2) : Math.ceil(count / 2)
    return {
      x: right ? width - 20 - cardWidth : 20,
      y: cy + (Math.floor(i / 2) - (rows - 1) / 2) * 105,
    }
  })
  return { narrow, width, height, cx, cy, cardWidth, positions }
}

export function ancestors(folder: string) {
  const paths: string[] = []
  for (let path = folder; path; path = parentOf(path)) paths.push(path)
  return paths.reverse()
}

// Index only parsed paths. A trailing slash distinguishes a folder from a file.
export function hierarchy(data: MapData) {
  const paths = new Map<string, number>()
  for (const path of data.nodes.keys()) {
    paths.set(path, 1)
    for (const dir of ancestors(parentOf(path))) paths.set(dir, (paths.get(dir) ?? 0) + 1)
  }
  return [...paths].sort(([a], [b]) => compare(a, b))
}
export function outline(
  entries: ReturnType<typeof hierarchy>,
  expanded: Set<string>,
  query: string,
) {
  const term = query.trim().toLowerCase()
  const open = new Set([''])
  return entries.filter(([path]) => {
    if (term) return path.toLowerCase().includes(term)
    if (!open.has(parentOf(path))) return false
    if (expanded.has(path)) open.add(path)
    return true
  })
}

export function inspectModule(data: MapData, folder: string) {
  const incoming: Citation[] = [],
    outgoing: Citation[] = []
  const languages = new Map<string, number>()
  const files = []
  for (const path of data.pathsIn(folder)) {
    const file = data.nodes.get(path)!
    const lang = file.languages[0]
    languages.set(lang, (languages.get(lang) ?? 0) + 1)
    const importers = new Set<string>()
    for (const edge of data.adjacency.get(file.path)!) {
      if (edge.source === edge.target) continue
      if (edge.target === file.path) {
        importers.add(edge.source)
        if (!edge.source.startsWith(folder)) incoming.push(edge)
      } else if (!edge.target.startsWith(folder)) outgoing.push(edge)
    }
    files.push({ path: file.path, usedBy: importers.size })
  }
  files.sort((a, b) => b.usedBy - a.usedBy || compare(a.path, b.path))
  return {
    incoming: incoming.sort(compareLinks),
    outgoing: outgoing.sort(compareLinks),
    languages: [...languages].sort(([a, n], [b, m]) => m - n || compare(a, b)),
    files,
  }
}
