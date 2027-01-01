import type { SyntaxNode } from '../../../../phase1/analysis'
import type { SymbolInfo } from '../../../../phase1/model'
import type { DefinitionInfo, Finding, CallSite } from './types'
import { codeName } from './definitions'
import { importsFor } from './languageImports'
import { masker, declarations, callPattern, endpoints } from './languageRules'

type Span = { symbol: SymbolInfo; start: number; end: number; last: number }
const controls = new Set(
  'if for switch while catch match when return new sizeof typeof function func fn def super require import'.split(
    ' ',
  ),
)
function params(header: string, lang: string) {
  const args = /^\s*\(([^()]*)\)/.exec(header)?.[1]
  if (!args) return []
  return args
    .split(',')

    .flatMap((arg) => {
      const words = arg.split(/[:=]/)[0].match(/[\w$]+/g)
      const name = /^(go|swift|kotlin|rust|scala|solidity|fsharp)$/.test(lang)
        ? words?.[0]
        : words?.at(-1)
      return name && codeName.test(name) ? [name] : []
    })
}

export function analyzeLanguage(
  path: string,
  lang: string,
  text: string,
  symbols: SymbolInfo[],
  nodes: SyntaxNode[],
  available: ReadonlySet<string>,
  add: (f: Finding) => void,
) {
  const imports = importsFor(path, lang, available)
  const raw = text.split('\n'),
    mask = masker(lang),
    code = raw.map(mask)
  const offsets: number[] = []
  let offset = 0
  const spans: Span[] = nodes.map((node, i) => {
    const end =
      node.type === 'function_signature' && node.nextNamedSibling?.type === 'function_body'
        ? node.nextNamedSibling
        : node
    return {
      symbol: symbols[i],
      start: node.startIndex,
      end: end.endIndex,
      last: end.endPosition.row + 1,
    }
  })
  const seen = new Set(symbols.map((s) => s.line + ':' + s.name))
  let active: Span | undefined,
    depth = 0,
    body = false
  for (const [i, line] of code.entries()) {
    offsets.push(offset)
    const dartClass =
      lang === 'dart'
        ? /^\s*(?:(?:abstract|base|final|interface|sealed|mixin)\s+)*class\s+(\w+)\b/.exec(line)
        : null
    const m = dartClass ?? declarations[lang]?.exec(line)
    if (m && !seen.has(i + 1 + ':' + m[1]) && codeName.test(m[1])) {
      active = {
        symbol: {
          name: m[1],
          line: i + 1,
          kind: dartClass || lang === 'systemrdl' ? 'class_declaration' : 'function_declaration',
        },
        start: offset + m.index,
        last: i + 1,
        end: offset + line.length,
      }
      spans.push(active)
      depth = 0
      body = false
    }
    if (active) {
      active.last = i + 1
      active.end = offset + line.length
      const lisp = lang === 'elisp' || lang === 'clojure'
      for (let j = active.start > offset ? active.start - offset : 0; j < line.length; j++) {
        if (line[j] === (lisp ? '(' : '{')) {
          depth++
          body = true
        }
        if (body && line[j] === (lisp ? ')' : '}') && --depth === 0) {
          active.end = offset + j + 1
          active = undefined
          break
        }
      }
      if (
        !body &&
        (/^\s*end\b/i.test(line) ||
          (lang === 'erlang' && /\.\s*$/.test(line)) ||
          (lang === 'sql' && /;\s*$/.test(line)))
      )
        active = undefined
    }
    offset += raw[i].length + 1
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  symbols.length = 0
  const definitions: DefinitionInfo[] = [],
    stack: number[] = [],
    starts: number[] = []
  const names = new Map<string, number | null>(),
    members = new Set<string>()
  for (const [i, s] of spans.entries()) {
    const { symbol } = s
    symbols.push(symbol)
    while (stack.length && spans[stack.at(-1)!].end < s.end) stack.pop()
    const parent = stack.at(-1) ?? null
    stack.push(i)
    const line = code[symbol.line - 1] ?? ''
    // A name such as "f" may also occur inside "func" or a return type.
    let at = line.indexOf(symbol.name, Math.max(0, s.start - offsets[symbol.line - 1]))
    while (
      at >= 0 &&
      (/[\w$]/.test(line[at - 1] ?? '') || /[\w$]/.test(line[at + symbol.name.length] ?? ''))
    )
      at = line.indexOf(symbol.name, at + 1)
    const after = at < 0 ? line.length : at + symbol.name.length
    starts.push(offsets[symbol.line - 1] + after)
    if (parent !== null && symbols[parent].kind === 'class_declaration') {
      if (symbol.kind === 'function_declaration') symbol.kind = 'method_definition'
      members.add(parent + ':' + symbol.name)
    }
    if (parent === null) names.set(symbol.name, names.has(symbol.name) ? null : i)
    definitions.push({
      end: s.last,
      parent,
      params: params(line.slice(after), lang),
      calls: [],
      exported:
        parent === null &&
        (lang !== 'go' || /^[A-Z]/.test(symbol.name)) &&
        !/\bprivate\b/.test(line.slice(Math.max(0, s.start - offsets[symbol.line - 1]), after)),
    })
  }
  stack.length = 0
  let next = 0
  const pattern = callPattern(lang)
  const openapi = lang === 'yaml' && /^(?:openapi|swagger):\s*['"]?[23]\./m.test(text)
  let paths = false,
    routePath = '',
    indent = 0
  // Both cursors advance in source order. An annotation may precede the name by several lines.
  let annotation = 0
  for (const [i, line] of code.entries()) {
    const number = i + 1
    imports.read(raw[i], line, number)
    if (openapi && line.trim()) {
      if (/^\S/.test(line)) paths = /^paths:\s*$/.test(line)
      if (paths) {
        const item = /^(\s+)(\/(?!\/)[\w./:{}-]{0,199}):\s*$/.exec(line)
        const method = /^(\s+)(get|post|put|patch|delete|head|options):/.exec(line)
        if (item) {
          routePath = item[2]
          indent = item[1].length
        } else if (line.search(/\S/) <= indent) routePath = ''
        else if (routePath && method)
          add({
            kind: 'route',
            path,
            line: number,
            label: method[2].toUpperCase() + ' ' + routePath,
            basis: 'OpenAPI operation',
          })
      }
    }
    const owner = (pos: number) => {
      while (next < spans.length && spans[next].start <= pos) {
        while (stack.length && spans[stack.at(-1)!].end <= spans[next].start) stack.pop()
        stack.push(next++)
      }
      while (stack.length && spans[stack.at(-1)!].end <= pos) stack.pop()
      const index = stack.at(-1)
      return index !== undefined &&
        starts[index] <= pos &&
        !/class|interface/.test(symbols[index].kind)
        ? index
        : undefined
    }
    const hits = endpoints(lang, raw[i], line)
    let cursor = 0
    function emit(until: number) {
      while (cursor < hits.length && hits[cursor].offset <= until) {
        const hit = hits[cursor++]
        let index = hit.client
          ? owner(offsets[i] + hit.offset)
          : hit.handler
            ? (names.get(hit.handler) ?? undefined)
            : undefined
        if (hit.annotation) {
          while (
            annotation < symbols.length &&
            (symbols[annotation].line < number || /class|interface/.test(symbols[annotation].kind))
          )
            annotation++
          const candidate = symbols[annotation]
          if (candidate && candidate.line - number <= 6) {
            const between = code.slice(i + 1, candidate.line - 1)
            if (between.every((x) => /^\s*(?:$|@|#?\[)/.test(x))) index = annotation
          }
        }
        if (
          hit.annotation &&
          raw[i].startsWith('@RequestMapping', hit.offset) &&
          index === undefined
        )
          continue
        if (index !== undefined && !hit.client) {
          const p = definitions[index].parent
          if (
            p !== null &&
            (definitions[p].parent !== null || symbols[index].kind !== 'method_definition')
          )
            index = undefined
        }
        add({
          kind: hit.client ? 'request' : 'route',
          path,
          line: number,
          label: hit.method + ' ' + hit.path,
          basis: 'Literal HTTP pattern',
          ...(index !== undefined ? { owner: index } : {}),
        })
      }
    }
    hits.sort((a, b) => a.offset - b.offset)
    for (const call of line.matchAll(pattern)) {
      emit(call.index!)
      const name = call[2],
        receiver = call[1]
      if (!codeName.test(name) || controls.has(name)) continue
      const pos = offsets[i] + call.index! + call[0].lastIndexOf(name)
      const index = owner(pos)
      if (index === undefined) continue
      const info = definitions[index]
      const site: CallSite = { name, line: number }
      if (
        (receiver && ['this', 'self', '$this'].includes(receiver)) ||
        (!receiver &&
          info.parent !== null &&
          members.has(info.parent + ':' + name) &&
          !info.params.includes(name))
      )
        site.receiver = 'this'
      else if (receiver) {
        const binding = imports.bindings.get(receiver)
        if (binding && codeName.test(receiver) && !info.params.includes(receiver))
          site.binding = {
            line: binding,
            name: /^(java|kotlin|scala|groovy|c_sharp)$/.test(lang) ? receiver : name,
          }
        else site.shadowed = true
      } else if (lang === 'rust' && imports.bindings.get(name) && !names.has(name)) {
        site.binding = { line: imports.bindings.get(name)!, name }
      } else if (/[.:]/.test(line[pos - offsets[i] - 1] ?? '')) site.shadowed = true
      info.calls.push(site)
    }
    emit(Infinity)
  }
  return { definitions, refs: imports.refs }
}
