import { httpLinks } from '../http/links'
import type { BrowserSnapshot } from '../engine/types'
import { label, type symbolGraph } from '../symbols/model'

type Fact = { text: string; path?: string; line?: number; caption?: string }
export type Scope = 'Overview' | 'Current file' | 'Change review'
export const scopes: Scope[] = ['Overview', 'Current file', 'Change review']
const tasks: Record<Scope, string> = {
  Overview: 'Explain the architecture signals and suggest where a contributor could start reading.',
  'Current file': 'Explain what the selected file may do and which definitions to inspect.',
  'Change review':
    'Explain possible effects of changing the selected file and what to verify first.',
}
// Only fixed words and numeric counts cross the model boundary. Captions and
// source locations are browser-side keys and are never interpolated into a prompt.
function count(n: number, what: string) {
  return n + ' ' + what + (n === 1 ? '' : 's')
}
export function evidence(
  s: BrowserSnapshot,
  graph: ReturnType<typeof symbolGraph>,
  scope: Scope,
  path?: string,
  files = indexFiles(s),
): Fact[] {
  if (!s.source_analysis.length) return []
  const facts: Fact[] = []
  const { coverage: c, evidence: e } = s
  const partial = c.partial || e.limited || e.codeLimited
  facts.push({
    text:
      'Repository: ' +
      count(c.parsed, 'parsed file') +
      ', ' +
      c.eligible +
      ' eligible, ' +
      count(c.unknown, 'unresolved import') +
      '. ' +
      (partial ? 'Partial evidence.' : 'Static evidence only.'),
  })
  const overview = scope === 'Overview'
  const selected = path && files.get(path)
  if (!overview && !selected) return []
  const rows = overview
    ? [...files.values()]
        .sort(
          (a, b) =>
            b.routes - a.routes || b.users.size - a.users.size || b.imports.size - a.imports.size,
        )
        .slice(0, 6)
    : selected
      ? [selected]
      : []
  for (const row of rows) {
    const f = row.file
    const neighbors = rows.flatMap((target, i) =>
      row.imports.has(target.file.path) ? ['[' + (i + 2) + ']'] : [],
    )
    const counts = [
      count(f.symbols.length, 'definition'),
      count(row.imports.size, 'internal import'),
      count(row.users.size, 'importing file'),
      count(row.routes, 'route registration'),
      count(row.requests, 'HTTP request'),
      count(row.reads, 'environment read'),
      count(row.models, 'data model'),
      ...(row.matched ? [count(row.matched, 'possible local route match')] : []),
      ...(row.clients ? [count(row.clients, 'possible incoming HTTP request')] : []),
      ...(row.uncertain ? [count(row.uncertain, 'HTTP request needing review')] : []),
      ...(row.operations ? [count(row.operations, 'possible database operation')] : []),
    ]
    const language = ['JavaScript', 'TypeScript', 'Python'].includes(f.language)
      ? f.language
      : 'Source'
    facts.push({
      path: f.path,
      line: 1,
      caption: f.path,
      text:
        (overview ? '' : 'Selected ') +
        language +
        ' file: ' +
        counts.join(', ') +
        '.' +
        (neighbors.length ? ' Imports ' + neighbors.join(', ') + '.' : ''),
    })
  }
  if (selected && !overview) {
    if (scope === 'Change review') {
      for (const [from, line] of selected.users) {
        if (facts.length >= 7) break
        facts.push({
          path: from,
          line,
          caption: from,
          text:
            'Direct importer of the selected file. ' +
            (/(?:^|\/)(tests?|__tests__)\/|(?:\.test|\.spec)\.[jt]sx?$/i.test(from)
              ? 'Test-like path, coverage unknown.'
              : 'Usage unknown.'),
        })
      }
    }
    for (const entry of graph.byFile.get(selected.file.path) ?? []) {
      if (facts.length >= 9) break
      const kind = ['function', 'method', 'class', 'interface'].includes(entry.kind)
        ? entry.kind
        : 'definition'
      facts.push({
        path: entry.path,
        line: entry.line,
        caption: label(entry),
        text:
          'Selected file ' +
          kind +
          ': ' +
          [
            count(entry.info.params.length, 'named parameter'),
            count(entry.incoming.length, 'candidate incoming call'),
            count(entry.outgoing.length, 'outgoing call site'),
          ].join(', ') +
          '.',
      })
    }
  }
  return facts
}
export function promptFor(scope: Scope, facts: Fact[]) {
  return [
    tasks[scope],
    'Use only the numbered observations below. They are sampled, static and may be incomplete. Explain in plain English in at most 100 words. Cite supporting observations with [1], [2] etc. Refer to files and symbols only by observation number. Avoid invented names, runtime claims, commands, code and URLs. Mark uncertainty.',
    ...facts.map((f, i) => '[' + (i + 1) + '] ' + f.text),
  ].join('\n')
}
export function reviewed(text: string, count: number) {
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 2000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(text)
  )
    return
  const refs = Array.from(text.matchAll(/\[([^\]]*)\]/g), (m) => m[1])
  if (!refs.length || refs.some((n) => !/^[1-9]\d*$/.test(n) || Number(n) > count)) return
  return text.trim()
}

export function indexFiles(s: BrowserSnapshot) {
  const e = s.evidence
  const files = new Map(
    s.source_analysis.map((f) => [
      f.path,
      {
        file: f,
        imports: new Set<string>(),
        users: new Map<string, number>(),
        routes: 0,
        requests: 0,
        reads: 0,
        models: 0,
        clients: 0,
        matched: 0,
        uncertain: 0,
        operations: 0,
      },
    ]),
  )
  for (const d of s.dependencies) {
    if (
      !d.line ||
      d.source === d.target ||
      d.kind !== 'internal' ||
      d.relation !== 'imports' ||
      d.resolution_status !== 'resolved'
    )
      continue
    files.get(d.source)?.imports.add(d.target)
    files.get(d.target)?.users.set(d.source, d.line)
  }
  for (const f of e.findings) {
    const row = files.get(f.path)
    if (!row) continue
    if (f.kind === 'route') row.routes++
    if (f.kind === 'request') row.requests++
    if (f.kind === 'variable') row.reads++
    if (f.kind === 'model') row.models++
  }
  for (const [request, match] of httpLinks(e.findings).requests) {
    const row = files.get(request.path)
    if (match.route) {
      if (row) row.matched++
      const target = files.get(match.route.path)
      if (target) target.clients++
    } else if (row && match.alternatives) row.uncertain++
  }
  for (const use of s.dataFacts?.uses ?? []) {
    const row = files.get(use.path)
    if (row) row.operations++
  }
  return files
}
