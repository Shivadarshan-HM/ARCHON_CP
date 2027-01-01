import type { Citation, MapData } from './model'

export const maxClusters = 6
export type Grouping = 'folders' | 'imports'
export type Range = { start: number; end: number }
export type Cluster = Range & {
  name: string
  incoming: number
  outgoing: number
  internal: number
  outside: number
}
export type Order = { paths: string[]; mode: Grouping }
export function largeGraph(data: MapData) {
  return data.nodes.size >= 500 || data.links.length >= 2000
}

// A deterministic breadth-first walk keeps neighbours close even when files
// share no folder. Direction is ignored only for ordering, never for counts.
export function clusterOrder(data: MapData, mode: Grouping): Order {
  const sorted = data.sortedPaths()
  if (mode === 'folders' || !data.links.length) return { paths: sorted, mode }
  const paths: string[] = []
  const seen = new Set<string>()
  const next: string[] = []
  let cursor = 0
  for (const seed of sorted) {
    if (seen.has(seed)) continue
    seen.add(seed)
    paths.push(seed)
    while (cursor < paths.length) {
      const path = paths[cursor++]
      next.length = 0
      for (const edge of data.adjacency.get(path) ?? []) {
        const other = edge.source === path ? edge.target : edge.source
        if (!seen.has(other)) {
          seen.add(other)
          next.push(other)
        }
      }
      if (next.length > 1) next.sort()
      for (const other of next) paths.push(other)
    }
  }
  return { paths, mode }
}

function sharedFolder(first: string, last: string) {
  let slash = -1
  for (let i = 0; i < first.length && first[i] === last[i]; i++) if (first[i] === '/') slash = i
  return first.slice(0, slash + 1)
}

// Ranges reference the same path array at every depth. Even very wide, flat
// folders can be expanded until every member is reachable as an individual file.
function partition({ paths, mode }: Order, { start, end }: Range, capacity: number) {
  const groups: Cluster[] = []
  if (end <= start) return groups
  const add = (a: number, b: number, name: string) =>
    groups.push({ start: a, end: b, name, internal: 0, incoming: 0, outgoing: 0, outside: 0 })
  if (mode === 'imports') {
    const n = Math.min(capacity, end - start)
    for (let i = 0; i < n; i++) {
      const a = start + Math.floor((i * (end - start)) / n),
        b = start + Math.floor(((i + 1) * (end - start)) / n)
      add(a, b, b - a === 1 ? paths[a] : 'Group ' + (i + 1))
    }
    return groups
  }
  const prefix = sharedFolder(paths[start], paths[end - 1])
  const cuts = [start]
  const part = (p: string) => {
    const slash = p.indexOf('/', prefix.length)
    return p.slice(prefix.length, slash < 0 ? undefined : slash + 1)
  }
  let previous = part(paths[start])
  for (let i = start + 1; i < end; i++) {
    const name = part(paths[i])
    if (name !== previous) {
      cuts.push(i)
      previous = name
    }
  }
  cuts.push(end)
  const units = cuts.length - 1,
    n = Math.min(capacity, units)
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * units) / n),
      b = Math.floor(((i + 1) * units) / n)
    const first = part(paths[cuts[a]])
    add(cuts[a], cuts[b], b === a + 1 ? first : first + ' … ' + part(paths[cuts[b - 1]]))
  }
  return groups
}

export function clusterLevel(data: MapData, order: Order, range: Range, capacity = maxClusters) {
  const groups = partition(order, range, capacity)
  const boundary = groups.map(() => [] as Citation[])
  const links: Citation[][][] = groups.map(() => groups.map(() => []))
  if (!data.links.length) return { groups, links, inside: 0, between: 0, outside: 0, boundary }
  const owner = new Map<string, number>()
  groups.forEach(({ start, end }, i) => {
    for (let j = start; j < end; j++) owner.set(order.paths[j], i)
  })
  let inside = 0,
    between = 0,
    outside = 0
  for (const [path, i] of owner) {
    const group = groups[i]
    for (const edge of data.adjacency.get(path) ?? []) {
      if (edge.source !== path) {
        // A link within this level is counted at its source exactly once.
        if (!owner.has(edge.source)) {
          boundary[i].push(edge)
          group.outside++
          outside++
        }
        continue
      }
      const j = owner.get(edge.target)
      if (j === undefined) {
        boundary[i].push(edge)
        group.outside++
        outside++
        continue
      }
      links[i][j].push(edge)
      if (i === j) {
        group.internal++
        inside++
      } else {
        group.outgoing++
        groups[j].incoming++
        between++
      }
    }
  }
  return { groups, links, inside, between, outside, boundary }
}
export type Level = ReturnType<typeof clusterLevel>

// Bound retention to two root views for this immutable analysis. Nested levels
// are transient, so browsing every folder never retains a tree of citations.
export function createClusterIndex(data: MapData, capacity = maxClusters) {
  const roots = new Map<Grouping, { order: Order; level: Level }>()
  function root(mode: Grouping) {
    let view = roots.get(mode)
    if (!view) {
      const order = clusterOrder(data, mode)
      view = {
        order,
        level: clusterLevel(data, order, { start: 0, end: order.paths.length }, capacity),
      }
      roots.set(mode, view)
    }
    return view
  }
  return root
}
