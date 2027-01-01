import type { Finding } from '../engine/types'
export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export type Verb = (typeof methods)[number]
export type Side = 'route' | 'request'
export type Endpoint = { method: Verb; path: string; sites: Finding[] }
type Paths = Map<string, Map<Verb, Endpoint>>

// Group literal declarations and fetch sites independently. Never normalize a
// placeholder, infer a mount prefix or infer that a request reaches a handler.
export function endpointParts(f: Finding) {
  if (
    (f.kind !== 'route' && f.kind !== 'request') ||
    !Number.isSafeInteger(f.line) ||
    !f.line ||
    f.line < 1
  )
    return
  const [method, path, ...extra] = f.label.split(' ')
  if (
    !methods.includes(method as Verb) ||
    !path ||
    extra.length ||
    !/^\/(?!\/)[\w./:{}-]*$/.test(path)
  )
    return
  const verb = method as Verb
  return { verb, path, side: f.kind }
}
export function collect(findings: Finding[], scope: string) {
  const index: Record<Side, Paths> = { route: new Map(), request: new Map() }
  for (const f of findings) {
    const parts = endpointParts(f)
    if (!parts) continue
    if (scope && (scope.endsWith('/') ? !f.path.startsWith(scope) : scope !== f.path)) continue
    const { verb, path, side } = parts
    const paths = index[side]
    const row = paths.get(path) ?? new Map<Verb, Endpoint>()
    paths.set(path, row)
    const item = row.get(verb) ?? { method: verb, path, sites: [] }
    item.sites.push(f)
    row.set(verb, item)
  }
  return index
}
export function summarize(paths: Paths, query: string) {
  const q = query.trim().toLowerCase()
  const totals = new Map<Verb, number>()
  const rows = []
  let pairs = 0
  for (const [path, verbs] of paths) {
    const entries: Endpoint[] = []
    for (const verb of methods) {
      const item = verbs.get(verb)
      if (!item) continue
      if (
        q &&
        !item.sites.some((f) => [f.label, f.path, f.basis].some((v) => v.toLowerCase().includes(q)))
      )
        continue
      entries.push(item)
      totals.set(verb, (totals.get(verb) ?? 0) + 1)
      pairs++
    }
    if (entries.length) rows.push({ path, entries })
  }
  rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { rows, totals, pairs }
}
