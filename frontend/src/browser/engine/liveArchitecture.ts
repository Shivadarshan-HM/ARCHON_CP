import type { Entry } from '../../../../phase1/input'
import { checkPath, filtered } from '../../../../phase1/input'

export type LiveGroup = {
  path: string
  eligible: number
  parsed: number
  skipped: number
  sample: string[]
}
export type LiveMap = {
  name: string
  prefix: string
  eligible: number
  parsed: number
  skipped: number
  imports: number
  totalGroups: number
  groups: LiveGroup[]
  // Directed import counts between the displayed groups, including self-imports.
  links: (Record<number, number> | number[])[]
}
const denseThreshold = 24
const count = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max
function safe(path: string) {
  if (typeof path !== 'string') return false
  const p = path.replace(/\/$/, '')
  try {
    checkPath(p)
    return !filtered(p)
  } catch {
    return false
  }
}
export function validLiveMap(m: LiveMap) {
  if (
    !m ||
    typeof m.name !== 'string' ||
    m.name.length > 512 ||
    typeof m.prefix !== 'string' ||
    (m.prefix && (!m.prefix.endsWith('/') || !safe(m.prefix))) ||
    !count(m.eligible, Number.MAX_SAFE_INTEGER) ||
    !count(m.parsed, m.eligible) ||
    !count(m.skipped, m.eligible - m.parsed) ||
    !count(m.imports, Number.MAX_SAFE_INTEGER) ||
    !count(m.totalGroups, m.eligible) ||
    !Array.isArray(m.groups) ||
    m.groups.length !== m.totalGroups ||
    !Array.isArray(m.links) ||
    m.links.length !== m.groups.length
  )
    return false
  const paths = new Set<string>()
  let total = 0,
    parsed = 0,
    skipped = 0,
    links = 0
  for (const [i, g] of m.groups.entries()) {
    if (
      !g ||
      !safe(g.path) ||
      !g.path.startsWith(m.prefix) ||
      paths.has(g.path) ||
      !count(g.eligible, m.eligible) ||
      !g.eligible ||
      !count(g.parsed, g.eligible) ||
      !count(g.skipped, g.eligible - g.parsed) ||
      !Array.isArray(g.sample) ||
      g.sample.length > Math.min(g.parsed, 3) ||
      !g.sample.every((s) => safe(s) && s.startsWith(g.path))
    )
      return false
    paths.add(g.path)
    total += g.eligible
    parsed += g.parsed
    skipped += g.skipped
    const row = m.links[i]
    if (
      !row ||
      typeof row !== 'object' ||
      (Array.isArray(row) ? row.length !== m.groups.length : m.groups.length <= denseThreshold)
    )
      return false
    for (const [k, n] of Object.entries(row)) {
      const j = Number(k)
      if (String(j) !== k || !count(j, m.groups.length - 1)) return false
      if (!count(n, m.imports) || (n && (!g.parsed || !m.groups[j]?.parsed))) return false
      links += n
    }
  }
  return total === m.eligible && parsed === m.parsed && skipped === m.skipped && links === m.imports
}

// Sparse counts keep wide repositories linear in the number of groups and actual links.
export function liveArchitecture(
  name: string,
  send: (map: LiveMap) => void,
  interval: number,
  now = () => performance.now(),
) {
  return (entries: Entry[]) => {
    let prefix = entries[0]?.path ?? ''
    prefix = prefix.slice(0, prefix.lastIndexOf('/') + 1)
    for (const { path } of entries) {
      while (prefix && !path.startsWith(prefix))
        prefix = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    }
    const key = (p: string) => {
      const slash = p.indexOf('/', prefix.length)
      return slash < 0 ? p : p.slice(0, slash + 1)
    }
    const counts = new Map<string, number>()
    for (const e of entries) {
      const k = key(e.path)
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    const groups: LiveGroup[] = [...counts]
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, eligible]) => ({ path, eligible, parsed: 0, skipped: 0, sample: [] }))
    const ids = new Map(groups.map((g, i) => [g.path, i]))
    const map: LiveMap = {
      name: name.slice(0, 512),
      prefix,
      eligible: entries.length,
      parsed: 0,
      skipped: 0,
      imports: 0,
      totalGroups: counts.size,
      groups,
      links: groups.map(() => (groups.length <= denseThreshold ? groups.map(() => 0) : {})),
    }
    counts.clear()
    const parsed = new Set<string>()
    const pending = new Map<string, number[]>()
    function link(from: number, to: number) {
      map.imports++
      if (from >= 0 && to >= 0) map.links[from][to] = (map.links[from][to] ?? 0) + 1
    }
    // postMessage snapshots synchronously. Never keep a queue of old maps.
    // Scale the delay with graph size and measured structured-clone cost.
    // Milestones below always bypass pacing, even on low-memory devices.
    const base = interval * Math.min(4, 1 + Math.floor(groups.length / 1000))
    let last = 0,
      delay = base
    function publish(time: number) {
      send(map)
      last = now()
      delay = Math.max(base, Math.min(1500, (last - time) * 8))
    }
    publish(now())
    return (path: string, targets?: string[]) => {
      const id = ids.get(key(path)) ?? -1
      const group = groups[id]
      const before = map.imports
      if (targets) {
        map.parsed++
        parsed.add(path)
        if (group) {
          group.parsed++
          if (group.sample.length < 3) group.sample.push(path)
        }
        for (const from of pending.get(path) ?? []) link(from, id)
        for (const target of targets) {
          if (parsed.has(target)) link(id, ids.get(key(target)) ?? -1)
          else {
            const sources = pending.get(target) ?? []
            sources.push(id)
            pending.set(target, sources)
          }
        }
      } else {
        map.skipped++
        if (group) group.skipped++
      }
      pending.delete(path)
      const time = now()
      if (
        map.parsed + map.skipped === map.eligible ||
        (targets && map.parsed === 1) ||
        (!before && map.imports) ||
        time - last >= delay
      ) {
        publish(time)
      }
    }
  }
}
