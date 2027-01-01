import { httpLinks, matchReason } from '../http/links'
import { manifest } from '../engine/manifests'
import { contributorIndex, resources, rationale, testing } from '../guide/model'
import type { BrowserSnapshot, Finding } from '../engine/types'
import { callConfidence, label, type symbolGraph } from '../symbols/model'

export type DocumentFile = { name: string; markdown: string }
// Keep repository text inside a single Markdown code span. No raw HTML,
// relative links, repository commands or source snippets are emitted.
export function literal(s: string) {
  return (
    '`' +
    s
      .replace(/[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ')
      .replaceAll('`', 'ˋ')
      .replaceAll('<', '‹')
      .replaceAll('>', '›') +
    '`'
  )
}
function count(n: number, noun: string) {
  return n + ' ' + noun + (n === 1 ? '' : 's')
}
function section<T>(title: string, rows: T[], format: (item: T) => string = String) {
  const empty = 'No matching evidence in the analyzed files.'
  const shown = rows.map(format)
  return ['## ' + title, '', ...(rows.length ? shown.map((s) => '- ' + s) : [empty])].join('\n')
}
export function documents(
  s: BrowserSnapshot,
  graph: ReturnType<typeof symbolGraph>,
): DocumentFile[] {
  const { repository: r, coverage: c, evidence: e } = s
  if (!c.parsed) return []
  const location = (path: string, line?: number | null) => literal(path + (line ? ':' + line : ''))
  const facts = (kind: Finding['kind']) => e.findings.filter((f) => f.kind === kind)
  const describe = (f: Finding) =>
    literal(f.label) + ' — ' + location(f.path, f.line) + ' · ' + literal(f.basis)
  const coverage =
    (c.partial || e.limited || e.codeLimited ? 'Partial coverage. ' : '') +
    c.parsed +
    ' of ' +
    count(c.eligible, 'eligible file') +
    (c.textScans ? ' inspected (' + c.textScans + ' text only) · ' : ' parsed · ') +
    c.listed +
    ' listed · ' +
    count(c.unknown, 'unresolved import') +
    '.'
  const header =
    'Repository ' +
    literal(r.name) +
    (r.commit_sha ? ' · Commit ' + literal(r.commit_sha) : '') +
    '\n\n' +
    coverage +
    '\n\nStatic evidence only. Runtime behavior and values are unknown.' +
    (r.origin === 'portable'
      ? ' Restored from a portable session. The source was not rechecked.'
      : '')
  const docs: DocumentFile[] = []
  function add(name: string, title: string, ...sections: string[]) {
    docs.push({
      name: name + '.md',
      markdown: ['# ' + title, header, ...sections].join('\n\n') + '\n',
    })
  }
  const languages = new Map<string, number>()
  for (const file of s.source_analysis)
    languages.set(file.language, (languages.get(file.language) ?? 0) + 1)
  const routes = facts('route'),
    requests = facts('request')
  const guide = contributorIndex(s)
  const candidate = guide.ranked[0]
  const api = routes.length + requests.length > 0
  add(
    'README',
    'Repository guide',
    'The analysis found ' +
      count(s.dependencies.length, 'resolved import') +
      ', ' +
      count(graph.entries.length, 'named definition') +
      ' and ' +
      count(graph.matched, 'possible call link') +
      '. HTTP findings include ' +
      count(routes.length, 'route registration') +
      ' and ' +
      count(requests.length, 'outgoing request') +
      '.',

    section(
      c.textScans ? 'Languages by inspected file count' : 'Languages by parsed file count',
      [...languages].map(([name, count]) => literal(name) + ' · ' + count),
    ),
    section(
      'Detected technologies',
      Array.from(new Set(facts('tech').map((f) => literal(f.label)))),
    ),
    section('Contributor starting point', [
      'Inspect ' +
        location(candidate.path, candidate.route?.line) +
        '. ' +
        literal(rationale(candidate)),
      ...resources(guide.files, candidate.path).map(
        (d) => 'Check the original ' + location(d.path) + ' for project instructions or setup.',
      ),
      'Review direct importers and indirect dependents in Change impact.',
      testing(candidate),
      ...candidate.tests.map((t) => 'Inspect the test import at ' + location(t.path, t.line) + '.'),
      'Confirm commands in the original repository and document what you verified in the pull request.',
    ]),
    section('Included reports', [
      'PROJECT_OVERVIEW.md — coverage and evidence',
      'ARCHITECTURE.md — structure and imports',
      'INSTALLATION.md — setup evidence',
      ...(api ? ['API_DOCUMENTATION.md — routes and requests'] : []),
      'CODE_EXPLANATION.md — definitions and possible calls',
    ]),
  )
  add(
    'PROJECT_OVERVIEW',
    'Project overview',
    section('Analysis scope', [
      count(c.fetched, 'file') + ' read',
      count(c.skipped, 'eligible file') + ' skipped',
      c.outsideScope + ' outside language scope',
      count(e.manifestsRead, 'manifest') + ' inspected',
      count(e.manifestsSkipped, 'manifest') + ' skipped',
    ]),
    section('Technology evidence', facts('tech').map(describe)),
    section('Project structure', facts('insight').map(describe)),
    section(
      'Data models',
      facts('model').map(
        (f) =>
          describe(f) +
          (f.schema
            ? ' · table ' +
              literal(f.schema.table) +
              ' · ' +
              count(f.schema.columns.length, 'detected column')
            : ''),
      ),
    ),
    section(
      'Skipped sources',
      s.index.files.flatMap((f) =>
        f.status === 'skipped' ? [location(f.path) + ' · ' + literal(f.reason)] : [],
      ),
    ),
  )
  add(
    'ARCHITECTURE',
    'Architecture',
    section(
      c.textScans ? 'Inspected files' : 'Parsed files',
      s.source_analysis.map(
        (f) =>
          location(f.path) +
          ' · ' +
          literal(f.language) +
          ' · ' +
          count(f.symbols.length, 'definition'),
      ),
    ),
    section(
      'Resolved imports',
      s.dependencies,
      (d) => location(d.source, d.line) + ' imports ' + location(d.target),
    ),
    section(
      'Import cycles',
      facts('cycle').map((f) => location(f.path, f.line) + ' · ' + literal(f.label)),
    ),
    section('Unresolved imports', facts('unresolved').map(describe)),
  )
  add(
    'INSTALLATION',
    'Setup evidence',
    'Install and start commands, required versions and credential providers are unverified. Check the project instructions before running commands.',
    section(
      'Manifest locations',
      s.index.files.filter((f) => manifest.test(f.path)).map((f) => location(f.path)),
    ),
    section('Environment reads', facts('variable').map(describe)),
    'Set required lookups in your local environment. Confirm example keys and fallback behavior with the project documentation. Values are excluded.',
  )
  if (api)
    add(
      'API_DOCUMENTATION',
      'HTTP evidence',
      'Paths are observed literals. Mount prefixes, authentication requirements and live availability are unknown.',
      section('Registered routes', routes.map(describe)),
      section('Outgoing requests', requests.map(describe)),
      section(
        'Request and route candidates',
        Array.from(httpLinks(s.evidence.findings).requests),
        ([request, match]) =>
          location(request.path, request.line) +
          ' ' +
          literal(request.label) +
          ' ' +
          matchReason(match) +
          (match.route ? ' See ' + location(match.route.path, match.route.line) : ''),
      ),
    )
  add(
    'CODE_EXPLANATION',
    'Code relationships',
    'Calls are static candidates. A matching definition does not establish execution order.',
    section(
      'Definitions',
      graph.entries,
      (n) =>
        literal(label(n)) +
        ' · ' +
        n.kind +
        ' · ' +
        location(n.path, n.line) +
        ' · ' +
        count(n.incoming.length, 'candidate incoming call site'),
    ),
    section(
      'Calls',
      graph.entries.flatMap((n) => n.outgoing),
      (link) =>
        location(link.source.path, link.site.line) +
        ' · ' +
        literal(label(link.source)) +
        ' calls ' +
        literal(link.site.name) +
        (link.target
          ? ' → candidate ' +
            literal(label(link.target)) +
            ' at ' +
            location(link.target.path, link.target.line)
          : ' · unresolved') +
        ' · ' +
        literal(callConfidence(link)),
    ),
  )
  return docs
}
