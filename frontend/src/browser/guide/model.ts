import type { BrowserSnapshot, Finding } from '../engine/types'
import type { symbolGraph } from '../symbols/model'

type Snapshot = Pick<BrowserSnapshot, 'index' | 'source_analysis' | 'dependencies' | 'evidence'>
type Test = { path: string; line: number }
type Candidate = {
  path: string
  test: boolean
  entryName: boolean
  importers: Set<string>
  tests: Test[]
  routes: Finding[]
  route?: Finding
  environment: boolean
  model: boolean
  request: boolean
}
const testPath =
  /(?:^|\/)(?:tests?|__tests__|specs?)\/|(?:^|\/)test_[^/]+\.py$|_test\.py$|\.(?:test|spec)\.[jt]sx?$/i
const entryName = /(?:^|\/)(?:main|__main__|app|server|index|cli|manage)\.(?:py|[jt]sx?)$/i
const directory = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

export function contributorIndex(s: Snapshot) {
  const items = new Map<string, Candidate>()
  for (const { path } of s.source_analysis)
    items.set(path, {
      path,
      test: testPath.test(path),
      entryName: entryName.test(path),
      importers: new Set(),
      tests: [],
      routes: [],
      environment: false,
      model: false,
      request: false,
    })
  for (const f of s.evidence.findings) {
    const item = items.get(f.path)
    if (!item) continue
    if (f.kind === 'route' && f.line) item.routes.push(f)
    if (
      f.kind === 'route' &&
      f.line &&
      (!item.route || (item.route.owner === undefined && f.owner !== undefined))
    )
      item.route = f
    if (f.kind === 'request') item.request = true
    if (f.kind === 'variable') item.environment = true
    if (f.kind === 'model' && f.schema) item.model = true
  }
  for (const edge of s.dependencies) {
    if (
      edge.kind !== 'internal' ||
      edge.relation !== 'imports' ||
      edge.resolution_status !== 'resolved' ||
      !edge.line ||
      edge.source === edge.target
    )
      continue
    const target = items.get(edge.target),
      source = items.get(edge.source)
    if (!target || !source || target.importers.has(source.path)) continue
    target.importers.add(source.path)
    if (source.test) target.tests.push({ path: source.path, line: edge.line })
  }
  const ranked = [...items.values()].sort(
    (a, b) =>
      Number(a.test) - Number(b.test) ||
      Number(!!b.route) - Number(!!a.route) ||
      Number(b.entryName) - Number(a.entryName) ||
      b.importers.size - a.importers.size ||
      a.path.localeCompare(b.path),
  )
  return { ranked, files: s.index.files.map((f) => f.path) }
}
export function inScope(items: Candidate[], scope: string) {
  return items.filter(
    (item) => !scope || (scope.endsWith('/') ? item.path.startsWith(scope) : item.path === scope),
  )
}
// Keep the preferred route first, but make every observed registration searchable.
export function guideTargets(items: Candidate[], scope: string) {
  return inScope(items, scope).flatMap((item) => [
    item,
    ...item.routes.filter((r) => r !== item.route).map((route) => ({ ...item, route })),
  ])
}
export function rationale(item: Candidate) {
  if (item.test) return 'The path follows a test naming convention.'
  if (item.route) return 'Contains a registration for ' + item.route.label + '.'
  if (item.entryName) return 'The filename suggests a possible entry point. Verify how it starts.'
  if (item.importers.size)
    return (
      'Imported by ' +
      item.importers.size +
      (item.importers.size === 1 ? ' parsed file.' : ' parsed files.')
    )
  return 'Parsed source. No specific entry point was identified.'
}

// Use only ancestor manifests and conventional repository policy locations.
// A path is evidence of a file's presence, never evidence of its instructions.
export function resources(files: string[], target = '') {
  const dir = directory(target)
  const ranked = files.flatMap((path) => {
    const parent = directory(path)
    const name = path.slice(parent.length).toLowerCase()
    const ancestor = dir.startsWith(parent)
    const special = parent === '.github/' || parent === 'docs/'
    if ((ancestor || special) && /^contributing(?:\.(md|rst|txt))?$/.test(name))
      return [{ path, rank: 0 }]
    if ((ancestor || special) && /^readme(?:\.(md|rst|txt))?$/.test(name))
      return [{ path, rank: 1 }]
    if (
      ancestor &&
      /^(package\.json|requirements\.txt|pyproject\.toml|pom\.xml|build\.gradle(?:\.kts)?|cargo\.toml|go\.mod)$/.test(
        name,
      )
    )
      return [{ path, rank: 2 }]
    if (parent === '.github/' && name === 'pull_request_template.md') return [{ path, rank: 3 }]
    return []
  })
  return ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      directory(b.path).length - directory(a.path).length ||
      a.path.localeCompare(b.path),
  )
}
export function traceStart(item: Candidate, graph: ReturnType<typeof symbolGraph>) {
  const entries = graph.byFile.get(item.path) ?? []
  if (item.route) return item.route.owner === undefined ? undefined : entries[item.route.owner]
  const functions = entries.filter((e) => e.kind === 'function' || e.kind === 'method')
  return functions.find((e) => e.outgoing.some((l) => l.target)) ?? functions[0]
}
export function testing(item: Candidate) {
  if (item.tests.length)
    return 'Review the test candidates that import this file. An import alone does not establish coverage.'
  if (item.test)
    return 'Inspect the assertions and the code they exercise before changing expectations.'
  return 'No direct imports from recognized test paths were found. Look for indirect coverage and add a focused regression test if needed.'
}
