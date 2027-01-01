// Keep code offsets stable so lexical candidates can be checked against syntax ranges.
export function masker(lang: string) {
  const hash = /^(python|ruby|bash|elixir|perl|r|julia|powershell|yaml|toml|php)$/.test(lang)
  const dash = /^(sql|lua|luaText|haskell|elm)$/.test(lang)
  const semi = /^(clojure|elisp|assembly)$/.test(lang)
  let close = ''
  return (raw: string) => {
    let code = '',
      i = 0
    while (i < raw.length) {
      if (close) {
        const end = raw.indexOf(close, i)
        if (end < 0) break
        i = end + close.length
        code = code.padEnd(i)
        close = ''
        continue
      }
      const c = raw[i]
      if (
        (hash && c === '#' && !raw.startsWith('#[', i)) ||
        (dash && raw.startsWith('--', i)) ||
        (semi && c === ';') ||
        (lang === 'fortran' && c === '!') ||
        (!dash && !hash && raw.startsWith('//', i)) ||
        (lang === 'php' && raw.startsWith('//', i))
      )
        break
      if (raw.startsWith('/*', i)) {
        close = '*/'
        i += 2
        continue
      }
      if (raw.startsWith('<!--', i)) {
        close = '-->'
        i += 4
        continue
      }
      if (raw.startsWith('\"\"\"', i)) {
        close = '\"\"\"'
        i += 3
        continue
      }
      if (
        c === '"' ||
        (c === "'" && !semi && lang !== 'rust' && lang !== 'ocaml') ||
        (c === '`' && lang !== 'systemrdl')
      ) {
        code += c
        i++
        while (i < raw.length && raw[i] !== c) i += raw[i] === '\\' ? 2 : 1
        if (i < raw.length) i++
        code = code.padEnd(i)
      } else {
        code += c
        i++
      }
    }
    return code
  }
}

// Supplemental declarations for grammars with unnamed fields and text-based languages.
export const declarations: Record<string, RegExp> = {
  elisp: /^\s*\(defun\s+([\w-]+)/,
  clojure: /^\s*\(defn-?\s+([\w-]+)/,
  elixir: /^\s*defp?\s+(\w+)/,
  ocaml: /^\s*let\s+(?:rec\s+)?(\w+)\s+[^=]+=/,
  fsharp: /^\s*let\s+(?:rec\s+)?(\w+)\s+[^=]+=/,
  rescript: /^\s*let\s+(\w+)\s*=.*=>/,
  sql: /^\s*create\s+(?:or\s+replace\s+)?(?:procedure|function)\s+(\w+)/i,
  r: /^\s*(\w+)\s*(?:<-|=)\s*function\b/,
  julia: /^\s*function\s+(\w+)/,
  perl: /^\s*sub\s+(\w+)/,
  powershell: /^\s*function\s+([\w-]+)/i,
  haskell: /^([a-z]\w*)\s+[^=]*=/,
  elm: /^([a-z]\w*)\s+[^=]*=/,
  ql: /^\s*(?:private\s+)?predicate\s+(\w+)/,
  fortran: /^\s*(?:(?:integer|real)\s+)?(?:subroutine|function)\s+(\w+)/i,
  erlang: /^(\w+)\s*\(.*\)\s*->/,
  assembly: /^(\w+):/,
  groovy: /^\s*(?:static\s+)?def\s+(\w+)\s*\(/,
  luaText: /^\s*(?:local\s+)?function\s+(\w+)/,
  lua: /^\s*(?:local\s+)?function\s+(\w+)/,
  tlaplus: /^\s*(\w+)\s*(?:\([^)]*\))?\s*==/,
  systemrdl: /^\s*(?:addrmap|reg|regfile|field)\s+(\w+)\s*\{/,
  objc: /^\s*[-+]\s*\([^)]*\)\s*(\w+)/,
  svelte: /\bfunction\s+(\w+)/,
  vue: /\bfunction\s+(\w+)/,
  embedded_template: /\bfunction\s+(\w+)/,
  solidity: /\bfunction\s+(\w+)/,
  zig: /\bfn\s+(\w+)/,
  rust: /\bfn\s+(\w+)/,
  kotlin: /\bfun\s+(\w+)/,
  swift: /\bfunc\s+(\w+)/,
  scala: /\bdef\s+(\w+)/,
  ruby: /^\s*def\s+(\w+)/,
  bash: /^\s*(?:function\s+)?(\w+)\s*\(\s*\)\s*\{/,
  go: /^\s*func\s+(?:\([^)]*\)\s*)?(\w+)/,
  php: /\bfunction\s+(\w+)/,
  dart: /^\s*\w+\s+(\w+)\s*\([^)]*\)\s*(?:\{|=>)/,
}
export function callPattern(lang: string) {
  if (lang === 'elisp' || lang === 'clojure') return /\(()([\w-]+)\b/g
  if (lang === 'assembly') return /\b(?:call|bl|jal)\s+()(\w+)/gi
  if (lang === 'powershell' || lang === 'bash') return /(?:^|[;{|])\s*()([\w-]+)/g
  if (/^(elm|haskell|fsharp|ocaml)$/.test(lang)) return /\b()([a-z]\w*)(?=[ 	]+[\w(])/g
  return /(?<![\w$])(?:([\w$]+)\s*(?:\.|::|->))?\b([a-zA-Z_]\w*)\s*\(/g
}

export type EndpointHit = {
  method: string
  path: string
  offset: number
  handler?: string
  annotation?: boolean
  client?: boolean
}
export function endpoints(lang: string, raw: string, code: string) {
  const hits: EndpointHit[] = []
  if (!code.trim() || !/[/]/.test(raw)) return hits
  function add(m: RegExpMatchArray, method: string, path: string, extra: Partial<EndpointHit>) {
    if (!code[m.index!] || !code[m.index!].trim() || !/^\/(?!\/)[\w./:{}-]{0,199}$/.test(path))
      return
    hits.push({ method: method.toUpperCase(), path, offset: m.index!, ...extra })
  }
  // Spring annotation arguments may be in either order. Reject computed paths,
  // multi-method expressions and class-level prefixes rather than inventing a verb.
  if (/^(java|kotlin|groovy)$/.test(lang)) {
    for (const m of raw.matchAll(/@RequestMapping\s*\(([^()\n]*)\)/g)) {
      const args = m[1].split(',').map((s) => s.trim())
      if (args.length !== 2) continue
      const method = args
        .map(
          (x) =>
            /^method\s*=\s*RequestMethod\.(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.exec(x)?.[1],
        )
        .find(Boolean)
      const route = args
        .map((x) => /^(?:(?:path|value)\s*=\s*)?"([^"]+)"$/.exec(x)?.[1])
        .find(Boolean)
      if (
        method &&
        route &&
        !/^\s*(?:public\s+)?(?:class|interface)\b/.test(raw.slice(m.index! + m[0].length))
      )
        add(m, method, route, { annotation: true })
    }
  }
  if (/^(java|kotlin|groovy|c_sharp|rust|scala)$/.test(lang)) {
    for (const m of raw.matchAll(
      /(?:@|\[Http|#\[)(get|post|put|delete|patch|options|head)(?:Mapping)?\s*\(\s*(?:(?:value|path)\s*=\s*)?"([^"]+)"\s*[,)]/gi,
    ))
      add(m, m[1], m[2], { annotation: true })
  }
  if (lang === 'go')
    for (const m of raw.matchAll(
      /\b\w+\.HandleFunc\(\s*"(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD) ([^"]+)"\s*,\s*(\w+)\s*\)/g,
    ))
      add(m, m[1], m[2], { handler: m[3] })
  if (
    /^(go|php|ruby|kotlin|swift|scala|elixir|rust|dart|groovy|lua|luaText|c_sharp|julia|perl|cpp)$/.test(
      lang,
    )
  ) {
    for (const m of raw.matchAll(
      /\b(router\.|r\.|app\.|server\.|mux\.|Route::|HTTP\.|http\.|client\.|axios\.|requests\.)?(?:Map)?(get|post|put|patch|delete|head|options)(?:\s*\(\s*|\s+)["']([^"']+)["']\s*(?=[,){]|do\b|$)(?:,\s*(['"]?)(\w+)\4\s*\))?/gi,
    )) {
      if (
        !m[1] &&
        (!/^(ruby|kotlin|scala|elixir|perl)$/.test(lang) || /[.:\w]/.test(raw[m.index! - 1] ?? ''))
      )
        continue
      add(m, m[2], m[3], {
        client: /^(?:http|client|axios|requests)\./i.test(m[1]),
        handler: !m[4] || lang === 'php' ? m[5] : undefined,
      })
    }
  }
  if (lang === 'rust')
    for (const m of raw.matchAll(
      /\.route\(\s*"([^"]+)"\s*,\s*(get|post|put|delete|patch|options|head)\(\s*(\w+)\s*\)\s*\)/g,
    ))
      add(m, m[2], m[1], { handler: m[3] })
  if (/^(vue|svelte|embedded_template|html)$/.test(lang)) {
    for (const m of raw.matchAll(/\bfetch\(\s*["']([^"']+)["']\s*\)/g))
      add(m, 'GET', m[1], { client: true })
    for (const m of raw.matchAll(/<form\b[^>]*>/gi)) {
      const path = /\baction=["']([^"']+)["']/i.exec(m[0])?.[1]
      const method = /\bmethod=["'](get|post)["']/i.exec(m[0])?.[1]
      if (path && method) add(m, method, path, { client: true })
    }
  }
  if (lang === 'bash')
    for (const m of raw.matchAll(
      /\bcurl\s+-X\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+["'](\/[^"']+)["']/g,
    ))
      add(m, m[1], m[2], { client: true })
  return hits
}
