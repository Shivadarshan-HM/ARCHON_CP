import type { workflows } from '../workflow/model'
import { httpLinks } from '../http/links'
import type { BrowserSnapshot } from '../engine/types'
import { label, type Entry, type symbolGraph } from '../symbols/model'

export type Target = string | Entry
export type Item = {
  title: string
  path: string
  line: number
  kind: 'file' | 'symbol' | 'route'
  entry?: Entry
  incoming: Edge[]
}
type Edge = {
  from: Item
  line: number
  relation: 'imports' | 'may call' | 'may dispatch to' | 'may request' | 'may access model in'
}
export type Step = { item: Item; depth: number; via?: Edge; parent?: Step }
// Keep import and caller relationships separate. Importing a file does not
// establish which definitions the importer uses.
export function impactIndex(
  snapshot: Pick<BrowserSnapshot, 'source_analysis' | 'dependencies' | 'evidence'>,
  graph: ReturnType<typeof symbolGraph>,
  links?: ReturnType<typeof workflows>['links'],
) {
  const files = new Map<string, Item>()
  const symbols = new Map<Entry, Item>()
  for (const { path } of snapshot.source_analysis)
    files.set(path, { path, title: path, line: 1, kind: 'file', incoming: [] })
  for (const edge of snapshot.dependencies) {
    const from = files.get(edge.source)
    if (
      from &&
      edge.kind === 'internal' &&
      edge.relation === 'imports' &&
      edge.resolution_status === 'resolved' &&
      edge.line
    )
      files.get(edge.target)?.incoming.push({ from, line: edge.line, relation: 'imports' })
  }
  for (const entry of graph.entries) {
    if (entry.kind === 'interface') continue
    symbols.set(entry, {
      title: label(entry),
      path: entry.path,
      line: entry.line,
      kind: 'symbol',
      entry,
      incoming: [],
    })
  }
  for (const [entry, node] of symbols) {
    for (const link of entry.incoming) {
      const from = symbols.get(link.source)
      if (from) node.incoming.push({ from, line: link.site.line, relation: 'may call' })
    }
  }
  const { clients, requests } = httpLinks(snapshot.evidence.findings)
  for (const [request, match] of requests) {
    const from = files.get(request.path)
    if (from && match.route && request.line && request.path !== match.route.path)
      files
        .get(match.route.path)
        ?.incoming.push({ from, line: request.line, relation: 'may request' })
  }
  if (links)
    for (const group of links.database.values())
      for (const { entity, usage } of group) {
        const from = files.get(usage.path)
        if (from && entity.path !== usage.path)
          files
            .get(entity.path)
            ?.incoming.push({ from, line: usage.line, relation: 'may access model in' })
      }
  for (const route of snapshot.evidence.findings) {
    if (route.kind !== 'route' || route.owner === undefined || !route.line) continue
    const handler = graph.byFile.get(route.path)?.[route.owner]
    const callers: Edge[] = []
    for (const request of clients.get(route) ?? []) {
      const owner =
        request.owner === undefined ? undefined : graph.byFile.get(request.path)?.[request.owner]
      const caller = owner && symbols.get(owner)
      if (caller && request.line)
        callers.push({ from: caller, line: request.line, relation: 'may request' })
    }
    if (handler)
      symbols.get(handler)?.incoming.push({
        from: {
          title: route.label,
          path: route.path,
          line: route.line,
          kind: 'route',
          entry: handler,
          incoming: callers,
        },
        line: route.line,
        relation: 'may dispatch to',
      })
  }
  return { files, symbols }
}
export function roots(index: ReturnType<typeof impactIndex>, target: Target) {
  if (typeof target === 'string' && target.endsWith('/'))
    return [...index.files.values()].filter((n) => n.path.startsWith(target))
  const item = typeof target === 'string' ? index.files.get(target) : index.symbols.get(target)
  return item ? [item] : []
}

// Breadth-first traversal keeps one shortest evidence chain per dependent.
// Look one edge beyond the depth boundary to distinguish exhausted paths from truncation.
export function* walkImpact(items: Item[], depth: number) {
  const limit = Number.isInteger(depth) ? Math.max(1, depth) : 1
  const seen = new Set(items)
  const queue: Step[] = Array.from(seen, (item) => ({ item, depth: 0 }))
  const results: Step[] = []
  let scanned = 0,
    deeper = false
  for (const current of queue) {
    for (const edge of current.item.incoming) {
      if (++scanned % 4096 === 0) yield scanned
      if (seen.has(edge.from)) continue
      if (current.depth >= limit) {
        deeper = true
        continue
      }
      seen.add(edge.from)
      const step = { item: edge.from, depth: current.depth + 1, parent: current, via: edge }
      results.push(step)
      queue.push(step)
    }
  }
  return { results, deeper }
}
export function impact(items: Item[], depth: number) {
  const walker = walkImpact(items, depth)
  let state = walker.next()
  while (!state.done) state = walker.next()
  return state.value
}
export function reasons(step: Step) {
  const chain = []
  for (let s: Step | undefined = step; s?.via && s.parent; s = s.parent)
    chain.push({ ...s.via, to: s.parent.item })
  return chain
}
