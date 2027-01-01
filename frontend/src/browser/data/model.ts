import type { Finding, ColumnInfo, TableInfo } from '../engine/types'
export type Entity = { basis?: string; path: string; line: number; name: string; schema: TableInfo }
export type Edge = { source: Entity; column: ColumnInfo; target?: Entity; reason?: string }

// Resolve against the entire parsed repository before applying UI filters.
// Duplicate names can belong to separate schemas or databases.
export function schemaGraph(findings: Finding[]) {
  const nodes: Entity[] = []
  const tables = new Map<string, Entity[]>()
  const incoming = new Map<Entity, Edge[]>()
  const outgoing = new Map<Entity, Edge[]>()
  for (const f of findings) {
    if (f.kind !== 'model' || !f.schema || !f.line) continue
    const entity = { basis: f.basis, name: f.label, line: f.line, path: f.path, schema: f.schema }
    nodes.push(entity)
    const group = tables.get(f.schema.table) ?? []
    group.push(entity)
    tables.set(f.schema.table, group)
    incoming.set(entity, [])
    outgoing.set(entity, [])
  }
  nodes.sort(
    (a, b) =>
      a.schema.table.localeCompare(b.schema.table) ||
      a.path.localeCompare(b.path) ||
      a.line - b.line,
  )
  let matched = 0,
    unresolved = 0
  for (const source of nodes)
    for (const column of source.schema.columns) {
      if (!column.reference) continue
      const edge: Edge = { source, column }
      const [table, field] = column.reference.target?.split('.') ?? []
      const candidates = tables.get(table) ?? []
      if (!table) edge.reason = 'Dynamic or unsupported target'
      else if (!candidates.length) edge.reason = 'Table not detected'
      else if (candidates.length > 1) edge.reason = 'Ambiguous table'
      else {
        const target = candidates[0]
        const fields = target.schema.columns.filter((c) => c.name === field)
        if (fields.length !== 1)
          edge.reason = fields.length ? 'Ambiguous column' : 'Column not detected'
        else {
          edge.target = target
          incoming.get(target)!.push(edge)
          matched++
        }
      }
      if (!edge.target) unresolved++
      outgoing.get(source)!.push(edge)
    }
  return { nodes, incoming, outgoing, matched, unresolved }
}
export function findTables(nodes: Entity[], scope: string, search: string) {
  const term = search.trim().toLowerCase()
  return nodes.filter(
    (n) =>
      (!scope || (scope.endsWith('/') ? n.path.startsWith(scope) : n.path === scope)) &&
      (!term ||
        [n.name, n.path, n.schema.table, ...n.schema.columns.map((c) => c.name)].some((s) =>
          s.toLowerCase().includes(term),
        )),
  )
}
