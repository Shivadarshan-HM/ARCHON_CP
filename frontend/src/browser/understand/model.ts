import type { BrowserSnapshot, Finding } from '../engine/types'
import { codeFindings, type Cache } from '../issues/model'
import { contributorIndex, rationale } from '../guide/model'
import { label, type Entry, type symbolGraph } from '../symbols/model'
import type { Start, workflows } from '../workflow/model'
import { buildWalk, ancestors, type Step } from '../workflow/walk'

export type Flow = ReturnType<typeof workflows>
export type Hit = {
  kind: string
  title: string
  path: string
  line?: number
  why?: string
  start?: Start
  site?: Finding
  entry?: Entry
  issue?: string
  status?: string
}
export type Destination =
  | '.workflow'
  | '.guide'
  | '.http'
  | '.env-map'
  | '.symbol-map'
  | '.data-map'
  | '.issues'
  | '.evidence-toggle'
  | 'architecture'
  | 'source'
const base = (p: string) => p.split('/').pop()!
const kinds = {
  route: 'api',
  request: 'api',
  variable: 'env',
  model: 'model',
  tech: 'tech',
} as const
export function catalog(
  s: BrowserSnapshot,
  g: ReturnType<typeof symbolGraph>,
  flow: Flow,
  cache?: Cache,
) {
  const hits: Hit[] = []
  const bySite = new Map<Finding, Start>(),
    byEntry = new Map<Entry, Start>()
  for (const start of flow.starts) {
    if (start.route) bySite.set(start.route, start)
    else if (start.entry) byEntry.set(start.entry, start)
  }
  for (const site of s.evidence.findings) {
    if (!(site.kind in kinds)) continue
    const owner = site.owner === undefined ? undefined : g.byFile.get(site.path)?.[site.owner]
    hits.push({
      kind: kinds[site.kind as keyof typeof kinds],
      title: site.label,
      path: site.path,
      line: site.line,
      why: site.basis,
      site,
      start: site.kind === 'route' ? bySite.get(site) : owner ? byEntry.get(owner) : undefined,
    })
  }
  for (const entry of g.entries)
    hits.push({
      kind: entry.kind === 'method' ? 'function' : entry.kind,
      title: label(entry),
      entry,
      start: byEntry.get(entry),
      path: entry.path,
      line: entry.line,
      why: entry.kind + ' definition',
    })
  for (const f of s.index.files)
    hits.push({ kind: 'file', title: base(f.path), path: f.path, why: f.status })
  for (const e of s.dependencies)
    if (e.relation === 'imports')
      hits.push({
        kind: 'imports',
        title: e.target,
        path: e.source,
        line: e.line ?? undefined,
        why: e.resolution_status,
      })
  for (const i of codeFindings(s))
    hits.push({
      kind: 'issue',
      title: i.title,
      path: i.path ?? '',
      line: i.line,
      issue: i.id,
      why: i.labels.join(' · '),
    })
  for (const [status, page] of Object.entries(cache?.remote ?? {}).concat([
    ['pasted', { items: cache?.manual ?? [], page: 1, more: false }],
  ])) {
    for (const i of page?.items ?? [])
      hits.push({
        kind: 'issue',
        title: i.title,
        path: '',
        issue: i.id,
        status,
        why: i.number ? '#' + i.number : 'Pasted issue',
      })
  }
  return hits
}
export function searchHits(hits: Hit[], query: string, feature = false) {
  const q = query.trim().toLowerCase()
  const filter = /^(api|function|file|imports|issue|model|env|tech|class):\s*/.exec(q)
  const term = q.slice(filter?.[0].length ?? 0)
  const words = term.split(/\s+/)
  const groups: Hit[][] = [[], [], [], []]
  for (const hit of hits) {
    if (filter && hit.kind !== filter[1]) continue
    if (feature && !hit.start && !['file', 'model', 'env', 'api'].includes(hit.kind)) continue
    const name = hit.title.toLowerCase()
    const score =
      name === term
        ? 0
        : words.every((w) => name.includes(w))
          ? 1
          : words.every((w) => (name + ' ' + hit.path.toLowerCase()).includes(w))
            ? 2
            : 3
    if (score === 3) continue
    groups[score + Number(feature && !hit.start)].push(hit)
  }
  return groups.flat()
}
export function featurePath(start: Start, flow: Flow, site?: Finding) {
  let steps = buildWalk(start, flow.evidence, flow.links)
  // A function may contain several calls. Keep the selected request's branch.
  if (site && (site.kind === 'request' || site.kind === 'variable')) {
    const selected = steps.find(
      (n) =>
        n.kind === site.kind &&
        n.line === site.line &&
        n.path === site.path &&
        n.title === site.label,
    )
    if (selected) {
      const branch = new Set(ancestors(selected))
      for (const node of steps)
        if (
          node.id > selected.id &&
          node.parent &&
          node.parent.id >= selected.id &&
          branch.has(node.parent)
        )
          branch.add(node)
      steps = [...branch]
    }
  }
  let best = steps[0]
  for (const step of steps) {
    if (step.revisit || step.kind === 'unknown') continue
    if (step.kind === 'model') {
      best = step
      break
    }
    if (!best || step.depth > best.depth) best = step
  }
  return { steps, path: best ? ancestors(best) : [] }
}
export function related(s: BrowserSnapshot, hit: Hit, steps: Step[]) {
  const paths = new Set([hit.path, ...steps.map((step) => step.path)])
  const rows: Hit[] = []
  for (const f of s.evidence.findings)
    if (
      paths.has(f.path) &&
      ['variable', 'route', 'request', 'model'].includes(f.kind) &&
      f !== hit.site
    )
      rows.push({
        kind: f.kind,
        title: f.label,
        path: f.path,
        line: f.line,
        why: 'Same file',
        site: f,
      })
  for (const e of s.dependencies)
    if (e.kind === 'internal' && e.relation === 'imports' && e.resolution_status === 'resolved') {
      if (paths.has(e.target) && !paths.has(e.source))
        rows.push({
          kind: /(^|\/)(__tests__|tests?|specs?)\/|[._](test|spec)\.|(^|\/)test_/i.test(e.source)
            ? 'test'
            : 'importer',
          title: base(e.source),
          path: e.source,
          line: e.line ?? undefined,
          why: 'Imports ' + e.target,
        })
      else if (paths.has(e.source) && !paths.has(e.target))
        rows.push({
          kind: 'import',
          title: base(e.target),
          path: e.target,
          why: 'Imported by ' + e.source,
        })
    }
  return rows
}
export function story(s: BrowserSnapshot, hits: Hit[], flow: Flow) {
  const ranked = contributorIndex(s).ranked
  const top = ranked[0]
  const client = hits.find(
    (h) => h.site?.kind === 'request' && h.start && flow.links.requests.get(h.site)?.route,
  )
  const first = client?.start ?? flow.starts[0]
  const trace = first ? featurePath(first, flow, client?.site).path : []
  const tech = new Map<string, Hit>()
  const folders = new Map<string, Hit>()
  for (const h of hits) {
    if (h.kind === 'tech' && !tech.has(h.title)) tech.set(h.title, h)
    if (h.kind === 'file' && h.why === 'parsed') {
      const folder = h.path.includes('/') ? h.path.split('/')[0] + '/' : 'Root'
      if (!folders.has(folder)) folders.set(folder, { ...h, title: folder })
    }
  }
  const models = hits.filter((h) => h.kind === 'model')
  const count = s.coverage.parsed
  const routes = flow.starts.filter((st) => st.route).length
  const clients = flow.links.requests.size
  const summary = [
    count + ' files analyzed',
    routes ? routes + ' routes' : '',
    clients ? clients + ' requests' : '',
    s.coverage.partial ? 'Partial coverage' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    {
      title: s.repository.name,
      body: summary,
      rows: ranked
        .slice(0, 3)
        .map((i) => ({ kind: 'file', title: base(i.path), path: i.path, why: rationale(i) })),
      target: 'architecture',
      action: 'Open architecture',
    },
    {
      title: 'Technology',
      body: s.repository.detected_languages.join(' · ') || 'No languages identified',
      rows: [...tech.values()],
      target: '.evidence-toggle',
      action: 'Review evidence',
    },
    {
      title: 'Structure',
      body: 'Top-level groups with parsed files',
      rows: [...folders.values()],
      target: 'architecture',
      action: 'Explore folders',
    },
    {
      title: 'Follow a path',
      body: first ? 'Possible connections from source code' : 'No traceable starting point',
      rows: trace.map((step) => ({ ...step, why: step.reason })),
      target: '.workflow',
      start: first,
      action: 'Open workflow',
    },
    {
      title: 'Data models',
      body: models.length ? models.length + ' model findings' : 'No model definitions detected',
      rows: models,
      target: '.data-map',
      action: 'Explore models',
    },
    {
      title: 'Where to start',
      body: top ? rationale(top) : 'Check the repository guidelines.',
      rows: top
        ? [
            { kind: 'file', title: base(top.path), path: top.path },
            ...top.tests.map((t) => ({ ...t, title: base(t.path), kind: 'test' })),
          ]
        : [],
      target: '.guide',
      action: 'Contributor guide',
    },
  ] satisfies {
    title: string
    body: string
    rows: Hit[]
    target: Destination
    start?: Start
    action: string
  }[]
}
