// Transient comparison hints. Never retain script bodies, variable values or source text.
export type Reference = {
  path: string
  line: number
  kind: 'route' | 'file' | 'variable' | 'package'
  value: string
  version?: string
}
export type ReviewFacts = {
  definitions: Map<string, string[]>
  marks: Map<string, string>
  refs: Reference[]
  packages: Map<string, Map<string, string>>
  branches: string[]
}
export function reviewFacts(): ReviewFacts {
  return { definitions: new Map(), marks: new Map(), refs: [], packages: new Map(), branches: [] }
}
// Two non-security checksums for change and duplicate candidates only.
export function mark(text: string) {
  let a = 2166136261,
    b = 0
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i)
    a = Math.imul(a ^ n, 16777619)
    b = (Math.imul(b, 31) + n) | 0
  }
  return text.length + '/' + a + '/' + b
}
export function readPackages(data: Record<string, unknown>) {
  const deps = new Map<string, string>()
  for (const key of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    for (const [name, value] of Object.entries(data[key] ?? {})) {
      if (typeof value !== 'string' || !/^(@[\w.-]+\/)?[\w.-]+$/.test(name)) continue
      deps.set(name, /^[~^<>=*0-9.x |+-]{1,48}$/.test(value) ? value : '')
    }
  }
  return deps
}
export function readReferences(facts: ReviewFacts, path: string, text: string) {
  facts.marks.set(path, mark(text))
  const guide = /contributing/i.test(path)
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const add = (kind: Reference['kind'], value: string, version?: string) =>
      facts.refs.push({ kind, path, line: i + 1, value, version })
    for (const m of line.matchAll(
      /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[\w.:/{\}-]*)(?=[\s\x60)]|$)/g,
    ))
      add('route', m[1] + ' ' + m[2])
    for (const m of line.matchAll(
      /\]\(([^()\s#]+)(?:#[^)\s]*)?\)|\x60((?:\.{0,2}\/)?[\w./-]+\.(?:ts|js|tsx|jsx|go|py|rs|java|md|json|css|html))\x60/g,
    )) {
      const value = m[1] ?? m[2]
      if (!/^[\w./-]+$/.test(value) || value.endsWith('/') || value.includes('..//')) continue
      add('file', value)
    }
    for (const m of line.matchAll(
      /(?:process\.env\.|os\.environ\[['"]|^\s*(?:export\s+)?(?=[A-Z_]\w*\s*=))([A-Z_][A-Z_0-9]*)/g,
    ))
      add('variable', m[1])
    for (const m of line.matchAll(/\x60((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)\x60/g))
      add('package', m[1], m[2])
    if (guide && /branch/i.test(line)) {
      const branch = line.match(/\b(feat|feature|fix|bugfix|chore|issue)\/(?:<[^>]+>|[\w-]+)/i)
      if (branch) facts.branches.push(branch[1] + '/')
    }
  }
}
