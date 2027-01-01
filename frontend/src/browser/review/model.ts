import type { BrowserSnapshot as Snapshot } from '../engine/types'
import type { Issue, Point } from '../issues/model'
import { setupRows } from '../understand/setup'
import { httpLinks } from '../http/links'
export type Row = {
  path: string
  line?: number
  title: string
  note: string
  kind: string
  other?: string
  otherLine?: number
  correction?: string
}
const dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1)
const isTest = (p: string) =>
  /(^|\/)(__tests__|tests?|specs?)\/|[._](test|spec)\.|(^|\/)test_|_test\.|Test\.java$/i.test(p)
function resolve(doc: string, ref: string) {
  const parts = ref.startsWith('/') ? [] : dir(doc).split('/').filter(Boolean)
  for (const piece of ref.split('/')) {
    if (!piece || piece === '.') continue
    if (piece === '..') {
      if (!parts.length) return
      parts.pop()
    } else parts.push(piece)
  }
  return parts.join('/')
}
export function drift(s: Snapshot) {
  const rows: Row[] = []
  const paths = new Set(s.index.files.map((f) => f.path))
  const routes = new Set<string>(),
    variables = new Set<string>()
  const byPath = new Map<string, typeof s.evidence.findings>()
  for (const f of s.evidence.findings) {
    if (f.kind === 'variable') variables.add(f.label)
    if (f.kind !== 'route') continue
    routes.add(f.label)
    const key = f.label.split(' ')[1]
    const group = byPath.get(key) ?? []
    group.push(f)
    byPath.set(key, group)
  }
  for (const ref of s.review?.refs ?? []) {
    const { kind, value, path, line } = ref
    const row = { path, line, title: value, kind }
    if (kind === 'file') {
      const target = resolve(path, value)
      if (
        !target ||
        /(^|\/)(\.env.*|node_modules|dist|build|vendor|\.git)(\/|$)|secret|credential|\.pem$|\.key$/i.test(
          target,
        )
      )
        continue
      if (
        !paths.has(target) &&
        !paths.has(value) &&
        !s.repository.structure.directories.includes(target) &&
        !s.repository.structure.directories.includes(target + '/')
      )
        rows.push({ ...row, note: 'Target missing from the visible file index.' })
    } else if (kind === 'route' && !routes.has(value)) {
      const matches = byPath.get(value.split(' ')[1]) ?? []
      const alt = matches[0]
      rows.push({
        ...row,
        note: alt
          ? 'Different method found · ' + matches.map((f) => f.label).join(', ')
          : 'No matching endpoint detected.',
        other: alt?.path,
        otherLine: alt?.line,
        correction: matches.length === 1 ? alt.label : undefined,
      })
    } else if (kind === 'variable' && !variables.has(value))
      rows.push({ ...row, note: 'No matching configuration reference detected.' })
    else if (kind === 'package') {
      const manifest = dir(path) + 'package.json'
      const actual = s.review?.packages.get(manifest)?.get(value)
      if (actual && /^\d+\.\d+\.\d+$/.test(actual) && actual !== ref.version)
        rows.push({
          ...row,
          title: value + '@' + ref.version,
          note: 'Manifest pins ' + actual,
          correction: value + '@' + actual,
          other: manifest,
        })
    }
  }
  for (const doc of s.setupDocs ?? []) {
    const match = /^(?:npm|yarn|pnpm|bun) (?:run )?(dev|start|test|build|lint|preview)$/.exec(
      doc.command,
    )
    if (!match) continue
    const manifest = s.setup?.find((f) => f.path === dir(doc.path) + 'package.json')
    if (manifest && !manifest.scripts.includes(match[1]))
      rows.push({
        kind: 'script',
        title: doc.command,
        path: doc.path,
        line: doc.line,
        other: manifest.path,
        note: 'Script missing from this manifest.',
      })
  }
  return rows
}
export function reverse(s: Snapshot) {
  const graph = new Map<string, Set<string>>()
  function link(target: string, source: string) {
    if (source === target) return
    const group = graph.get(target) ?? new Set<string>()
    group.add(source)
    graph.set(target, group)
  }
  for (const e of s.dependencies)
    if (e.relation === 'imports' && e.kind === 'internal' && e.resolution_status === 'resolved')
      link(e.target, e.source)
  for (const [req, m] of httpLinks(s.evidence.findings).requests)
    if (m.route) link(m.route.path, req.path)
  return graph
}
export function affected(graph: ReturnType<typeof reverse>, seeds: string[]) {
  const seen = new Set(seeds)
  const rows: Row[] = []
  for (const path of seen)
    for (const p of graph.get(path) ?? []) {
      if (seen.has(p)) continue
      seen.add(p)
      rows.push({
        kind: isTest(p) ? 'test' : 'dependent',
        path: p,
        title: p,
        note: 'Depends on ' + path + ' by import or possible HTTP match',
      })
    }
  return rows
}
export function health(s: Snapshot) {
  const files = new Map<string, Row[]>()
  const definitions = new Map(s.source_analysis.map((f) => [f.path, f.symbols]))
  const graph = reverse(s)
  const marks = new Map<string, string>()
  const add = (path: string, kind: string, note: string, line?: number) => {
    const list = files.get(path) ?? []
    list.push({ path, title: path, kind, note, line })
    files.set(path, list)
  }
  for (const f of s.source_analysis) {
    const p = f.path
    const count = graph.get(p)?.size ?? 0
    if (count >= 5) add(p, 'hub', count + ' direct dependents')
    if (!count && !isTest(p) && !/(^|\/)(main|index|app|server|cli|page|layout|route)\./i.test(p))
      add(p, 'entry?', 'No detected importers. Check entry points and dynamic loading.')
    if (!isTest(p) && count >= 2 && ![...(graph.get(p) ?? [])].some(isTest))
      add(p, 'tests', 'No direct test importer detected.')
    const hash = s.review?.marks.get(p)
    if (hash && Number(hash.split('/')[0]) >= 160) {
      const first = marks.get(hash)
      if (first) add(p, 'duplicate', 'Possible identical source · ' + first)
      else marks.set(hash, p)
    }
  }
  for (const file of s.evidence.code ?? [])
    file.definitions.forEach((def, i) => {
      const sym = definitions.get(file.path)?.[i]
      if (sym && ['function', 'method'].includes(sym.kind) && def.end - sym.line >= 79)
        add(
          file.path,
          'long function',
          sym.name + ' · ' + (def.end - sym.line + 1) + ' lines',
          sym.line,
        )
    })
  for (const f of s.evidence.findings)
    if (f.kind === 'cycle' || f.kind === 'unresolved') add(f.path, f.kind, f.label, f.line)
  for (const d of drift(s)) add(d.path, 'docs', d.title + ' · ' + d.note, d.line)
  return [...files].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
}
function records(s: Snapshot) {
  const index = new Map<string, Row[]>()
  const add = (path: string, kind: string, title: string, line?: number) => {
    const list = index.get(path) ?? []
    list.push({ kind, title, path, line, note: '' })
    index.set(path, list)
  }
  for (const f of s.source_analysis)
    for (const sym of f.symbols) add(f.path, 'symbol', sym.kind + ' ' + sym.name, sym.line)
  for (const f of s.evidence.findings) {
    if (['variable', 'request', 'route', 'model'].includes(f.kind))
      add(f.path, f.kind, f.label, f.line)
    for (const c of f.schema?.columns ?? [])
      add(
        f.path,
        'field',
        [f.label + '.' + c.name, c.type, c.primary ? 'primary' : '', c.reference?.target]
          .filter(Boolean)
          .join(' '),
        c.line,
      )
  }
  for (const e of s.dependencies)
    if (e.relation === 'imports') add(e.source, 'import', e.target, e.line ?? undefined)
  for (const [path, deps] of s.review?.packages ?? [])
    for (const [key, version] of deps) add(path, 'dependency', key + (version ? ' ' + version : ''))
  return index
}
export type Change = { path: string; kind: string; details: Row[]; risk: boolean }
export function compare(base: Snapshot, next: Snapshot) {
  const a = records(base),
    b = records(next)
  const old = new Map(base.index.files.map((f) => [f.path, f])),
    fresh = new Map(next.index.files.map((f) => [f.path, f]))
  const changes: Change[] = []
  const rich = !!base.review && !!next.review
  // Example files are excluded from the source index. Compare key names only.
  for (const [items, files] of [
    [a, old],
    [b, fresh],
  ] as const)
    for (const path of items.keys()) {
      if (path.endsWith('.env.example') && !files.has(path))
        files.set(path, { path, status: 'unsupported', size: 0 })
    }
  const definitions = (s: Snapshot) => new Map(s.source_analysis.map((f) => [f.path, f.symbols]))
  const oldSymbols = definitions(base),
    newSymbols = definitions(next)
  for (const path of new Set([...old.keys(), ...fresh.keys()])) {
    const before = old.get(path),
      after = fresh.get(path)
    const x = base.review?.marks.get(path),
      y = next.review?.marks.get(path)
    const key = (r: Row) => r.kind + ' ' + r.title
    const prev = new Map((a.get(path) ?? []).map((r) => [key(r), r])),
      curr = new Map((b.get(path) ?? []).map((r) => [key(r), r]))
    const details: Row[] = []
    for (const [k, row] of prev)
      if (!curr.has(k) && (rich || row.kind !== 'dependency'))
        details.push({ ...row, note: 'Removed' })
    for (const [k, row] of curr)
      if (!prev.has(k) && (rich || row.kind !== 'dependency'))
        details.push({ ...row, note: 'Added' })
    const left = base.review?.definitions.get(path)
    const right = next.review?.definitions.get(path)
    if (left && right) {
      const signatures = (
        items: Snapshot['source_analysis'][number]['symbols'],
        marks: string[],
      ) => {
        const names = new Map<string, string | null>()
        items.forEach((item, i) => {
          const key = item.kind + ' ' + item.name
          names.set(key, names.has(key) ? null : (marks[i] ?? null))
        })
        return names
      }
      const previous = signatures(oldSymbols.get(path) ?? [], left)
      for (const [name, value] of signatures(newSymbols.get(path) ?? [], right)) {
        if (value && previous.get(name) && previous.get(name) !== value)
          details.push({ kind: 'symbol', title: name, path, note: 'Modified' })
      }
    }
    const kind = !before
      ? 'added'
      : !after
        ? 'removed'
        : before.status !== after.status
          ? 'coverage'
          : details.length || before.size !== after.size || (x && y && x !== y)
            ? 'modified'
            : x && y
              ? 'unchanged'
              : 'unverified'
    const risk = details.some(
      (d) =>
        d.note === 'Removed' && ['route', 'field', 'model', 'variable', 'symbol'].includes(d.kind),
    )
    changes.push({
      path,
      kind,
      details: kind === 'coverage' ? [] : details,
      risk: risk && kind !== 'coverage',
    })
  }
  const seeds = changes
    .filter((c) => ['added', 'removed', 'modified'].includes(c.kind))
    .map((c) => c.path)
  const links = reverse(base)
  for (const [path, group] of reverse(next)) {
    const set = links.get(path) ?? new Set()
    for (const target of group) set.add(target)
    links.set(path, set)
  }
  const downstream = affected(links, seeds)
  return { changes, downstream }
}
export function plan(s: Snapshot, issue: Issue, points: Point[]) {
  const path = points[0]?.path
  const downstream = path ? affected(reverse(s), [path]) : []
  const tests = downstream.filter((r) => r.kind === 'test')
  const commands = setupRows(s).filter((r) => r.command && /\btest\b/.test(r.command))
  const branch = s.review?.branches[0] ?? 'fix/'
  const slug = issue.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48)
    .replace(/-+$/, '')
  const scope = !path
    ? 'Unknown'
    : downstream.length >= 10
      ? 'Broad'
      : downstream.length >= 3
        ? 'Several files'
        : 'Focused'
  return {
    tests,
    downstream,
    commands,
    scope,
    branch: branch + (issue.number ? issue.number + '-' : '') + (slug || 'change'),
  }
}
