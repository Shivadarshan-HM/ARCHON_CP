import { httpLinks, matchReason } from '../http/links'
import type { BrowserSnapshot, Session } from '../engine/types'
import type { Entry, symbolGraph } from '../symbols/model'
import { schemaGraph } from '../data/model'

export type Issue = {
  id: string
  title: string
  body: string
  labels: string[]
  number?: number
  state?: string
  path?: string
  line?: number
}
export type Remote = { items: Issue[]; page: number; more: boolean }
export type Cache = {
  session: Session
  manual: Issue[]
  remote: Partial<Record<string, Remote>>
  selected?: string
  tab?: string
  status?: string
}

export function githubRepo(repo: BrowserSnapshot['repository']) {
  if (repo.origin !== 'github') return
  const [owner, name] = repo.name.split('/')
  if (
    /^[a-z0-9-]{1,39}$/i.test(owner) &&
    name &&
    /^[\w.-]{1,100}$/.test(name) &&
    !/^\.+$/.test(name)
  )
    return owner + '/' + name
}

export async function loadPage(
  repo: string,
  status: string,
  page: number,
  signal: AbortSignal,
): Promise<Remote> {
  const url = new URL('https://api.github.com/repos/' + repo + '/issues')
  url.search = new URLSearchParams({ state: status, per_page: '50', page: String(page) }).toString()
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!response.ok)
    throw Error(
      [403, 429].includes(response.status)
        ? 'GitHub limited access. Retry later or paste an issue.'
        : 'Could not load public issues. Retry or paste an issue.',
    )
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw Error('Unexpected GitHub response.')
  const items: Issue[] = []
  for (const row of data) {
    if (
      !row ||
      row.pull_request ||
      !Number.isSafeInteger(row.number) ||
      row.number <= 0 ||
      typeof row.title !== 'string'
    )
      continue
    const labels = Array.isArray(row.labels)
      ? row.labels.flatMap((l: unknown) =>
          typeof l === 'string'
            ? [l]
            : l && typeof l === 'object' && 'name' in l && typeof l.name === 'string'
              ? [l.name]
              : [],
        )
      : []
    items.push({
      id: 'gh' + row.number,
      number: row.number,
      title: row.title,
      body: typeof row.body === 'string' ? row.body : '',
      labels,
      state: row.state === 'closed' ? 'closed' : 'open',
    })
  }
  const link = response.headers.get('link')
  return { items, page, more: link !== null ? link.includes('rel="next"') : data.length === 50 }
}

export function codeFindings(snapshot: BrowserSnapshot) {
  const rows: Issue[] = []
  function add(kind: string, title: string, body: string, path: string, line = 1) {
    rows.push({ id: 'finding' + rows.length, title, body, path, line, labels: [kind] })
  }
  for (const f of snapshot.evidence.findings) {
    if (f.kind === 'cycle')
      add(
        'Import cycle',
        'Circular imports in ' + base(f.path),
        f.label +
          '. These files can reach one another through imports. Verify their initialization order.',
        f.path,
        f.line,
      )
    if (f.kind === 'unresolved' && f.label !== 'Package or alias')
      add('Import', f.label + ' in ' + base(f.path), f.basis, f.path, f.line)
  }
  for (const [request, match] of httpLinks(snapshot.evidence.findings).requests) {
    if (
      !match.alternatives ||
      (match.kind === 'method' &&
        request.label.startsWith('HEAD ') &&
        match.alternatives.some((r) => r.label.startsWith('GET ')))
    )
      continue
    const examples = match.alternatives
      .slice(0, 3)
      .map((r) => r.label + ' at ' + r.path + ':' + r.line)
      .join(', ')
    add(
      match.kind === 'method' ? 'HTTP method' : 'Ambiguous route',
      request.label + ' needs review',
      matchReason(match) + ' Candidates include ' + examples + '. This is a static review hint.',
      request.path,
      request.line,
    )
  }
  const schema = schemaGraph(snapshot.evidence.findings)
  for (const edges of schema.outgoing.values())
    for (const edge of edges) {
      if (!edge.target)
        add(
          'Model reference',
          edge.source.name + '.' + edge.column.name + ' has an unresolved reference',
          (edge.reason ?? 'Unknown target') +
            '. Check the declared key ' +
            (edge.column.reference?.target ?? 'in the schema') +
            '.',
          edge.source.path,
          edge.column.reference?.line ?? edge.column.line,
        )
    }
  for (const f of snapshot.index.files)
    if (f.status === 'skipped') add('Coverage', 'Skipped ' + base(f.path), f.reason, f.path)
  return rows
}
export const base = (path: string) => path.split('/').at(-1)!
type Graph = ReturnType<typeof symbolGraph>
const ignore = new Set([
  'this',
  'from',
  'with',
  'when',
  'where',
  'cannot',
  'should',
  'function',
  'file',
  'code',
  'test',
  'error',
  'issue',
  'return',
  'undefined',
  'null',
  'true',
  'false',
  'does',
  'that',
  'have',
  'using',
  'after',
  'before',
  'user',
  'index',
  'main',
  'data',
  'page',
  'there',
])
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[a-z0-9_]+/g)
    ?.filter((w) => w.length > 2 && !ignore.has(w)) ?? []
const isTest = (path: string) =>
  /(^|\/)(tests?|__tests__|spec)\/|[._](test|spec)\.|\/test_/i.test(path)
export type Point = {
  path: string
  line: number
  entry?: Entry
  note: string
  title: string
  kind: 'file' | 'symbol' | 'dependency' | 'test'
  solid: boolean
}
export function issueIndex(snapshot: BrowserSnapshot, graph: Graph) {
  const lookup = new Map<string, Set<string>>()
  const imports = new Map<string, { path: string; line: number }[]>()
  const tests = new Map<string, { path: string; line: number }[]>()
  function index(key: string, path: string) {
    const k = key.toLowerCase()
    const set = lookup.get(k) ?? new Set()
    set.add(path)
    lookup.set(k, set)
  }
  for (const [path, entries] of graph.byFile) {
    index(path, path)
    index(base(path), path)
    for (const word of words(base(path).split('.')[0])) index(word, path)
    for (const e of entries) {
      index(e.name, path)
      for (const word of words(e.name)) index(word, path)
    }
  }
  for (const e of snapshot.dependencies) {
    if (e.resolution_status !== 'resolved' || e.kind !== 'internal' || e.relation !== 'imports')
      continue
    const group = imports.get(e.source) ?? []
    group.push({ path: e.target, line: e.line ?? 1 })
    imports.set(e.source, group)
    if (isTest(e.source)) {
      const list = tests.get(e.target) ?? []
      list.push({ path: e.source, line: e.line ?? 1 })
      tests.set(e.target, list)
    }
  }
  const routes = snapshot.evidence.findings.filter(
    (f) => f.kind === 'route' && f.line && graph.byFile.has(f.path),
  )
  function matches(issue: Issue) {
    if (issue.path) return [issue.path]
    const scores = new Map<string, number>()
    const text = issue.title + ' ' + issue.body
    const lower = text.toLowerCase()
    for (const route of routes) {
      if (lower.includes(route.label.toLowerCase())) scores.set(route.path, 250)
    }
    const tokens = new Set([
      ...(text.toLowerCase().match(/[\w./-]+/g) ?? []).map((s) =>
        s.replace(/^\.\//, '').replace(/\.+$/, ''),
      ),
      ...words(text),
    ])
    for (const token of tokens) {
      if (ignore.has(token) || token.length < 3) continue
      const hits = lookup.get(token)
      if (!hits) continue
      for (const path of hits) {
        const points =
          path.toLowerCase() === token
            ? 1000
            : base(path).toLowerCase() === token
              ? 200
              : graph.byFile.get(path)?.some((e) => e.name.toLowerCase() === token)
                ? 80
                : 4
        scores.set(path, (scores.get(path) ?? 0) + points)
      }
    }
    return Array.from(scores.keys()).sort(
      (a, b) =>
        scores.get(b)! - scores.get(a)! ||
        Number(isTest(a)) - Number(isTest(b)) ||
        a.localeCompare(b),
    )
  }
  function points(issue: Issue, path: string): Point[] {
    const entries = graph.byFile.get(path) ?? []
    const text = (issue.title + ' ' + issue.body).toLowerCase()
    const terms = new Set(words(issue.title + ' ' + issue.body))
    const identifiers = new Set(text.match(/[\w$]+/g))
    const route = routes.find((r) => r.path === path && text.includes(r.label.toLowerCase()))
    const score = (e: Entry) =>
      issue.path
        ? e.line <= issue.line! && issue.line! <= e.info.end
          ? 1
          : 0
        : route?.owner !== undefined && entries[route.owner] === e
          ? 120
          : identifiers.has(e.name.toLowerCase()) &&
              e.name.length >= 3 &&
              !ignore.has(e.name.toLowerCase())
            ? 100
            : words(e.name).filter((w) => terms.has(w)).length
    let entry: Entry | undefined,
      best = 0
    for (const e of entries) {
      const n = score(e)
      if (n > best) {
        best = n
        entry = e
      }
    }
    const explicit = text.includes(base(path).toLowerCase())
    const line = issue.line ?? route?.line ?? entry?.line ?? 1
    const result: Point[] = [
      {
        path,
        line,
        title: base(path),
        kind: 'file',
        note: issue.path
          ? 'The analyzer recorded this finding here.'
          : route
            ? 'This file declares ' + route.label + '.'
            : explicit
              ? 'The issue mentions this filename.'
              : 'The file or one of its symbols shares terms with the issue.',
        solid: !!issue.path,
      },
    ]
    if (entry)
      result.push({
        path,
        line: entry.line,
        entry,
        kind: 'symbol',
        title: entry.name,
        note: issue.path
          ? 'This definition contains the reported line.'
          : best === 120
            ? 'Possible handler for ' + route?.label + '.'
            : best === 100
              ? 'The issue names this symbol. Verify its behavior.'
              : 'The name shares words with the report. Verify this candidate.',
        solid: true,
      })
    const call = entry?.outgoing.find((l) => l.target && l.target !== entry)?.target
    const dep = imports.get(path)?.[0]
    if (call)
      result.push({
        path: call.path,
        line: call.line,
        entry: call,
        title: call.name,
        kind: 'dependency',
        note: 'Possible call from ' + entry!.name + ' based on static analysis.',
        solid: false,
      })
    else if (dep)
      result.push({
        path: dep.path,
        line: 1,
        title: base(dep.path),
        kind: 'dependency',
        note: base(path) + ' imports this file at line ' + dep.line + '.',
        solid: !entry,
      })
    const test = tests.get(path)?.[0]
    if (test)
      result.push({
        path: test.path,
        line: test.line,
        title: base(test.path),
        kind: 'test',
        note:
          'A test file imports ' + base(path) + '. Verify whether it covers the reported behavior.',
        solid: !entry,
      })
    return result
  }
  return { matches, points }
}
