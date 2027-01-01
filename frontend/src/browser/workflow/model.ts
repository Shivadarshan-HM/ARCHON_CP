import { httpLinks } from '../http/links'
import { schemaGraph, type Entity } from '../data/model'
import { usageIndex } from '../data/usage'
import type { DataFacts, Usage } from '../engine/dataFacts'
import type { Finding } from '../engine/types'
import { label, type Entry, type symbolGraph } from '../symbols/model'

export type Start = { title: string; path: string; line: number; entry?: Entry; route?: Finding }
export function startAt(entry: Entry): Start {
  return { title: label(entry), path: entry.path, line: entry.line, entry }
}
export function workflows(
  graph: ReturnType<typeof symbolGraph>,
  findings: Finding[],
  facts?: DataFacts,
) {
  const database = new Map<Entry, { entity: Entity; usage: Usage }[]>()
  if (facts?.uses.length) {
    const models = usageIndex(schemaGraph(findings).nodes, findings, graph, facts)
    const seen = new Set<Usage>()
    for (const [entity, rows] of models)
      for (const { owner, usage } of rows) {
        if (!owner || seen.has(usage)) continue
        seen.add(usage)
        const list = database.get(owner) ?? []
        list.push({ entity, usage })
        database.set(owner, list)
      }
  }
  const routes: Start[] = []
  const evidence = new Map<Entry, Finding[]>()
  for (const f of findings) {
    if (!f.line) continue
    const entry = f.owner === undefined ? undefined : graph.byFile.get(f.path)?.[f.owner]
    if (f.kind === 'route')
      routes.push({ title: f.label, path: f.path, line: f.line, entry, route: f })
    else if (entry && (f.kind === 'request' || f.kind === 'variable')) {
      const group = evidence.get(entry) ?? []
      group.push(f)
      evidence.set(entry, group)
    }
  }
  for (const group of evidence.values()) group.sort((a, b) => a.line! - b.line!)
  const starts = graph.entries
    .filter((e) => e.kind === 'function' || e.kind === 'method')
    .map(startAt)
  // Surface linked routes and branching functions first, retaining unsupported routes for inspection.
  return {
    evidence,
    links: { database, requests: httpLinks(findings).requests, byFile: graph.byFile },
    starts: [
      ...routes.filter((r) => r.entry),
      ...starts.filter((s) => s.entry!.outgoing.length),
      ...routes.filter((r) => !r.entry),
      ...starts.filter((s) => !s.entry!.outgoing.length),
    ],
  }
}
export function stopReason(path: Entry[], target?: Entry) {
  if (!target) return 'Unresolved target'
  const index = path.indexOf(target)
  if (index !== -1) return 'Cycle to step ' + (index + 1)
}
