import type { Finding } from '../engine/types'

export const categories = ['API keys', 'Credentials', 'Connections', 'Settings'] as const
export type Category = (typeof categories)[number]
export function classify(name: string): Category {
  if (
    /(?:^|_)(?:API_?KEY|API_?KEYS|PUBLISHABLE_KEY|ACCESS_KEY_ID)(?:_|$)/.test(name) &&
    !/(?:^|_)(?:SECRET|PASSWORD|PRIVATE)(?:_|$)/.test(name)
  )
    return 'API keys'
  if (
    /(?:^|_)(?:TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|SIGNING_KEY|AUTH_KEY|CREDENTIALS?)(?:_|$)/.test(
      name,
    )
  )
    return 'Credentials'
  if (/(?:^|_)(?:URL|URI|HOST|DSN|ENDPOINT|PORT|CONNECTION_STRING)(?:_|$)/.test(name))
    return 'Connections'
  return 'Settings'
}
// Match complete namespace segments on repository identifiers.
function hasClientPrefix(name: string) {
  const [first, second, third] = name.split('_', 3)
  if (first === 'VITE' || first === 'PUBLIC') return !!second
  return (
    !!third &&
    ((first === 'NEXT' && second === 'PUBLIC') || (first === 'REACT' && second === 'APP'))
  )
}
export type Variable = {
  name: string
  category: Category
  clientHint: boolean
  reads: number
  files: Map<string, Finding[]>
}
export function variables(findings: Finding[], scope: string) {
  const names = new Map<string, Variable>()
  for (const f of findings) {
    if (f.kind !== 'variable' || !f.line) continue
    if (scope && (scope.endsWith('/') ? !f.path.startsWith(scope) : f.path !== scope)) continue
    const name = f.label
    let v = names.get(name)
    if (!v) {
      v = {
        name,
        category: classify(name),
        clientHint: hasClientPrefix(name),
        reads: 0,
        files: new Map(),
      }
      names.set(name, v)
    }
    if (f.basis.startsWith('import.meta.env ')) v.clientHint = true
    v.reads++
    const sites = v.files.get(f.path) ?? []
    sites.push(f)
    v.files.set(f.path, sites)
  }
  for (const v of names.values())
    for (const sites of v.files.values()) sites.sort((a, b) => a.line! - b.line!)
  return [...names.values()].sort(
    (a, b) =>
      b.files.size - a.files.size ||
      b.reads - a.reads ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  )
}
export function filterVariables(all: Variable[], query: string) {
  const q = query.trim().toLowerCase()
  return q
    ? all.filter(
        (v) =>
          v.name.toLowerCase().includes(q) ||
          [...v.files.keys()].some((p) => p.toLowerCase().includes(q)),
      )
    : all
}
