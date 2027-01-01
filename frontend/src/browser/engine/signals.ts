import { httpLinks } from '../http/links'
import { dataReader, type DataFacts } from './dataFacts'
import { masker } from './languageRules'
import { modelReader } from './models'
import type { Finding } from './types'

const env: Record<string, RegExp> = {
  go: /\bos\.(?:Getenv|LookupEnv)\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  java: /\bSystem\.getenv\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  kotlin: /\bSystem\.getenv\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  rust: /\benv::var\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  c_sharp: /\bEnvironment\.GetEnvironmentVariable\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  php: /\b(?:getenv|env)\(\s*['"]([A-Z_][A-Z0-9_]{0,99})['"]\s*[,)]/g,
  ruby: /\bENV(?:\.fetch\(|\[)\s*['"]([A-Z_][A-Z0-9_]{0,99})['"]\s*[\]),]/g,
  c: /\bgetenv\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  cpp: /\bgetenv\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
  lua: /\bos\.getenv\(\s*"([A-Z_][A-Z0-9_]{0,99})"\s*\)/g,
}
const processable = /\.(?:graphqls?|gql|proto|prisma)$/i
export function signals(
  path: string,
  lang: string,
  text: string,
  add: (f: Finding) => void,
  facts?: DataFacts,
) {
  if (lang === 'text' && !processable.test(path)) return
  const mask = masker(lang),
    model = modelReader(path, lang, add, facts)
  const readData = facts && dataReader(path, lang, facts)
  const info = (line: number, label: string, basis: string) =>
    add({ path, line, label, basis, kind: 'insight' })
  let line = 0,
    start = 0
  while (start < text.length) {
    const end = text.indexOf('\n', start)
    const raw = text.slice(start, end < 0 ? text.length : end)
    start = end < 0 ? text.length : end + 1
    line++
    if (!raw.trim()) continue
    const code = mask(raw)
    if (!code.trim()) continue
    model(code, line)
    readData?.(code, line)
    if (env[lang])
      for (const m of raw.matchAll(env[lang])) {
        if (!code[m.index!]?.trim()) continue
        const tail = code.slice(m.index! + m[0].length)
        const basis =
          (lang === 'rust' && /^\.(?:unwrap|expect)\(/.test(tail)) ||
          (lang === 'ruby' && m[0].startsWith('ENV.fetch') && m[0].endsWith(')'))
            ? 'Required lookup'
            : lang === 'rust' && /^\.unwrap_or/.test(tail)
              ? 'Fallback supplied'
              : 'Environment reference'
        add({ path, line, kind: 'variable', label: m[1], basis })
      }
    const cls = /\b(?:class|interface)\s+(\w{1,120})\s+(extends|implements)\s+(\w{1,120})/.exec(
      code,
    )
    if (cls) info(line, cls[1] + ' ' + cls[2] + ' ' + cls[3], 'Declared type relationship')
    if (lang === 'python') {
      const base = /^\s*class\s+(\w{1,120})\s*\(\s*([\w.]{1,120})\s*[,)]/.exec(code)
      if (base) info(line, base[1] + ' extends ' + base[2], 'Python base class')
      if (/^\s*if __name__\s*==/.test(code) && /==\s*["']__main__["']\s*:/.test(raw))
        info(line, 'Entry point', 'Python main guard')
    }
    if (
      /\b(?:func|fn|void|int|fun)\s+(?:main|Main)\s*\(/.test(code) &&
      /^(go|rust|c|cpp|c_sharp|java|kotlin|swift|dart|zig)$/.test(lang)
    )
      info(line, 'Entry point candidate', 'Named main declaration')
    if (/\.(graphqls?|gql)$/i.test(path)) {
      const op = /^\s*(type|query|mutation|subscription)\s+(\w{1,120})\b/.exec(code)
      if (op) info(line, 'GraphQL ' + op[1] + ' ' + op[2], 'Schema or operation declaration')
    }
    if (/\.proto$/i.test(path)) {
      const rpc =
        /\brpc\s+(\w{1,80})\s*\(\s*([\w.]{1,80})\s*\)\s*returns\s*\(\s*([\w.]{1,80})/.exec(code)
      if (rpc) info(line, 'gRPC ' + rpc[1], 'Request ' + rpc[2] + ' / response ' + rpc[3])
    }
    if (/\bnew\s+WebSocket\s*\(/.test(code))
      info(line, 'WebSocket client', 'Constructor call. Address withheld.')
  }
}

export function matchRequests(findings: Finding[]) {
  for (const [f, match] of httpLinks(findings).requests) {
    const target = match.route
    if (target)
      findings.push({
        kind: 'insight',
        path: f.path,
        line: f.line,
        label: f.label + ' candidate match',
        basis:
          (match.kind === 'literal'
            ? 'Same method and literal path at '
            : 'Same method and parameterized path at ') +
          target.path.slice(0, 165) +
          ' line ' +
          target.line +
          '. Runtime host unverified.',
      })
  }
}
