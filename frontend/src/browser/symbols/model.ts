import type { BrowserSnapshot, DefinitionInfo, CallSite, ExportBinding } from '../engine/types'
export type Link = { source: Entry; site: CallSite; target?: Entry }
export type Entry = {
  path: string
  name: string
  kind: string
  line: number
  info: DefinitionInfo
  parent?: Entry
  children: Entry[]
  incoming: Link[]
  outgoing: Link[]
}
export const label = (entry: Entry) =>
  entry.parent ? entry.parent.name + '.' + entry.name : entry.name
export function symbolGraph(
  snapshot: Pick<BrowserSnapshot, 'source_analysis' | 'dependencies' | 'evidence'>,
) {
  const files = new Map(snapshot.evidence.code?.map((f) => [f.path, f.definitions]))
  const entries: Entry[] = []
  const byFile = new Map<string, Entry[]>()
  const targets = new Map<string, Entry | null>()
  const imports = new Map<string, string | null>()
  const key = (path: string, line: number) => JSON.stringify([path, line])
  for (const edge of snapshot.dependencies) {
    if (
      !edge.line ||
      edge.kind !== 'internal' ||
      edge.relation !== 'imports' ||
      edge.resolution_status !== 'resolved'
    )
      continue
    const k = key(edge.source, edge.line)
    imports.set(k, imports.has(k) ? null : edge.target)
  }
  const named = (path: string, name: string) => JSON.stringify([path, name])
  const members = new Map<Entry, Map<string, Entry | null>>()
  for (const file of snapshot.source_analysis) {
    const definitions = files.get(file.path)
    const group: Entry[] = []
    byFile.set(file.path, group)
    file.symbols.forEach((symbol, i) => {
      const info = definitions?.[i] ?? {
        end: symbol.line,
        parent: null,
        params: [],
        calls: [],
        exported: false,
      }
      const parent = info.parent === null ? undefined : group[info.parent]
      const entry: Entry = {
        name: symbol.name,
        path: file.path,
        line: symbol.line,
        kind: parent?.kind === 'class' && symbol.kind === 'function' ? 'method' : symbol.kind,
        info,
        parent,
        children: [],
        incoming: [],
        outgoing: [],
      }
      parent?.children.push(entry)
      group.push(entry)
      entries.push(entry)
      if (info.parent === null && entry.kind !== 'interface') {
        const k = named(file.path, symbol.name)
        targets.set(k, targets.has(k) ? null : entry)
      } else if (parent?.kind === 'class') {
        const index = members.get(parent) ?? new Map<string, Entry | null>()
        index.set(entry.name, index.has(entry.name) ? null : entry)
        members.set(parent, index)
      }
    })
  }

  // Follow only explicit exports. Missing, duplicate and cyclic bindings are unresolved.
  const redirects = new Map<string, ExportBinding | null>()
  for (const file of snapshot.evidence.code ?? [])
    for (const item of file.exports ?? []) {
      const id = named(file.path, item.name)
      redirects.set(id, redirects.has(id) ? null : item)
    }
  const resolved = new Map<string, Entry | null>()
  function resolveExport(path: string, name: string) {
    const seen = new Set<string>()
    let found: Entry | null = null
    for (;;) {
      const id = named(path, name)
      if (seen.has(id)) break
      if (resolved.has(id)) {
        found = resolved.get(id) ?? null
        break
      }
      seen.add(id)
      const direct = targets.get(id)
      const redirect = redirects.get(id)
      if (redirect === undefined) {
        if (direct && (direct.info.exported || path.endsWith('.py'))) found = direct
        break
      }
      if (!redirect || direct?.info.exported) break
      if (!redirect.remote) {
        found = targets.get(named(path, redirect.local)) ?? null
        break
      }
      const next = imports.get(key(path, redirect.line))
      if (!next) break
      path = next
      name = redirect.local
    }
    for (const id of seen) resolved.set(id, found)
    return found
  }
  let matched = 0,
    sites = 0
  for (const source of entries) {
    for (const site of source.info.calls) {
      const link: Link = { site, source }
      let target: Entry | null | undefined
      if (site.receiver) {
        if (
          source.kind === 'method' &&
          source.parent?.kind === 'class' &&
          (site.receiver === 'this' || source.info.params[0] === 'self')
        )
          target = members.get(source.parent)?.get(site.name)
        if (
          source.info.staticMethod !== undefined &&
          target?.info.staticMethod !== source.info.staticMethod
        )
          target = undefined
      } else if (
        !site.shadowed &&
        source.info.parent !== -1 &&
        !source.info.params.includes(site.name) &&
        !source.children.some((c) => c.name === site.name)
      ) {
        if (site.binding) {
          const path = imports.get(key(source.path, site.binding.line))
          const candidate = path && resolveExport(path, site.binding.name)
          if (candidate && (!site.binding.member || candidate.kind === 'class')) {
            const qualified =
              candidate.kind === 'class' &&
              candidate.name !== site.name &&
              /\.(java|kt|kts|scala|sc|groovy|cs)$/i.test(source.path)
            target =
              qualified || site.binding.member ? members.get(candidate)?.get(site.name) : candidate
            if (
              site.binding.member &&
              target?.info.staticMethod !== (site.binding.member === 'static')
            )
              target = undefined
          }
        } else target = targets.get(named(source.path, site.name))
      }
      if (target) {
        link.target = target
        target.incoming.push(link)
        matched++
      }
      source.outgoing.push(link)
      sites++
    }
  }
  entries.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  return { entries, matched, sites, byFile }
}
export function findSymbols(entries: Entry[], scope: string, query: string, kind: string) {
  const q = query.trim().toLowerCase()
  return entries.filter(
    (e) =>
      (!scope || (scope.endsWith('/') ? e.path.startsWith(scope) : e.path === scope)) &&
      (!kind || e.kind === kind) &&
      (!q || label(e).toLowerCase().includes(q) || e.path.toLowerCase().includes(q)),
  )
}

// Static links describe a possible target, never observed execution.
export function callConfidence({ site, target, source }: Link) {
  if (!target)
    return site.shadowed ? 'Unresolved · shadowed binding' : 'Unresolved · no unique target'
  if (site.binding)
    return (
      (/\.(?:[cm]?[jt]sx?|py)$/i.test(source.path) ? 'Strong inference' : 'Possible') +
      ' · import at ' +
      source.path +
      ':' +
      site.binding.line
    )
  if (site.receiver) return 'Strong inference · same class'
  return 'Possible · unique local name'
}
