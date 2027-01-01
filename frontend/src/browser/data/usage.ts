import { fieldKey, type DataFacts, type Usage } from '../engine/dataFacts'
import type { Finding, ColumnInfo } from '../engine/types'
import type { symbolGraph, Entry } from '../symbols/model'
import type { Entity, Edge } from './model'

export function meta(facts: DataFacts | undefined, n: Entity, c: ColumnInfo) {
  return facts?.fields.get(fieldKey(n.path, c.line, c.name))
}

export function relationship(edge: Edge, facts?: DataFacts) {
  const unique =
    edge.column.primary || meta(facts, edge.source, edge.column)?.flags.includes('Unique')
  return unique ? '1:1' : '1:N'
}
export type Match = { usage: Usage; owner?: Entry; route?: Finding; indirect?: boolean }
// Propagate only unique route origins. A second distinct origin invalidates the
// candidate downstream, including across recursive calls.
function origins(routes: Map<Entry, Finding[]>) {
  const index = new Map<Entry, Finding | null>()
  const queue: Entry[] = []
  function record(e: Entry, f: Finding | null) {
    if (!index.has(e)) {
      index.set(e, f)
      queue.push(e)
    } else if (index.get(e) && index.get(e) !== f) {
      index.set(e, null)
      queue.push(e)
    }
  }
  for (const [entry, sites] of routes) record(entry, sites.length === 1 ? sites[0] : null)
  for (const entry of queue)
    for (const link of entry.outgoing ?? []) if (link.target) record(link.target, index.get(entry)!)
  return index
}
// Sweep inclusive symbol ranges once per file. Keep the original order of
// operations for display and never guess an owner inside nested functions.
function usageOwners(uses: Usage[], files: Map<string, Entry[]>) {
  const owners = new Map<Usage, Entry>()
  const grouped = new Map<string, Usage[]>()
  for (const usage of uses) {
    const group = grouped.get(usage.path) ?? []
    group.push(usage)
    grouped.set(usage.path, group)
  }
  for (const [path, group] of grouped) {
    const starts = (files.get(path) ?? [])
      .filter((e) => e.kind === 'function' || e.kind === 'method')
      .sort((a, b) => a.line - b.line)
    const ends = [...starts].sort((a, b) => a.info.end - b.info.end)
    const active = new Set<Entry>()
    let start = 0,
      end = 0
    for (const usage of group.sort((a, b) => a.line - b.line)) {
      while (start < starts.length && starts[start].line <= usage.line) active.add(starts[start++])
      while (end < ends.length && ends[end].info.end < usage.line) active.delete(ends[end++])
      if (active.size === 1) owners.set(usage, active.values().next().value!)
    }
  }
  return owners
}
export function usageIndex(
  nodes: Entity[],
  findings: Finding[],
  symbols: ReturnType<typeof symbolGraph>,
  facts?: DataFacts,
) {
  const index = new Map<Entity, Match[]>()
  if (!facts?.uses.length) return index
  const models = new Map<string, Entity | null>()
  for (const n of nodes) {
    for (const name of new Set([n.name, n.schema.table])) {
      const k = name.toLowerCase()
      if (models.get(k) !== n) models.set(k, models.has(k) ? null : n)
    }
  }
  const routes = new Map<Entry, Finding[]>()
  for (const f of findings) {
    if (f.kind !== 'route' || f.owner === undefined) continue
    const handler = symbols.byFile.get(f.path)?.[f.owner]
    if (handler) {
      const list = routes.get(handler) ?? []
      list.push(f)
      routes.set(handler, list)
    }
  }
  const inherited = origins(routes)
  const owners = usageOwners(facts.uses, symbols.byFile)
  for (const usage of facts.uses) {
    const node = models.get(usage.model.toLowerCase())
    if (!node) continue
    if (!symbols.byFile.has(usage.path)) continue
    const owner = owners.get(usage)
    const linked = owner ? routes.get(owner) : undefined
    const rows = index.get(node) ?? []
    if (linked) for (const route of linked) rows.push({ usage, owner, route })
    else if (owner && inherited.get(owner))
      rows.push({ usage, owner, route: inherited.get(owner)!, indirect: true })
    else rows.push({ usage, owner })
    index.set(node, rows)
  }
  return index
}
