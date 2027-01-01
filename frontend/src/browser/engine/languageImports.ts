import { suffixes } from '../../../../phase1/input'
import type { Ref } from '../../../../phase1/analysis'

// A rule's first capture is a literal module path, never an evaluated expression.
const rules: Record<string, RegExp> = {}
function rule(keys: string, pattern: RegExp) {
  for (const key of keys.split(' ')) rules[key] = pattern
}
rule('c cpp objc systemrdl', /[#\x60]\s*(?:include|import)\s*["<]([^">]+)[">]/g)
rule('java kotlin scala groovy swift elm ql haskell', /\bimport\s+(?:qualified\s+)?([\w.]+)/g)
rule('c_sharp', /^\s*using\s+(?:static\s+)?([\w.]+)\s*;/g)
rule('fsharp ocaml rescript', /\bopen\s+([\w.]+)|#load\s+"([^"]+)"/g)
rule('rust', /\b(?:mod|use)\s+(?:crate::|self::)?([\w:]+)/g)
rule('ruby', /\brequire(?:_relative)?\s*\(?\s*['"]([^'"]+)['"]/g)
rule('php', /\b(?:require|include)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]|\buse\s+([\w\\]+)/g)
rule('lua luaText', /\brequire\s*\(?\s*['"]([^'"]+)['"]/g)
rule('bash', /^\s*(?:source|\.)\s+["']?([\w./-]+)/g)
rule('elixir', /\b(?:alias|import|require)\s+([\w.]+)/g)
rule('elisp', /\(require\s+'([\w-]+)/g)
rule('clojure', /:(?:require|use)\s+\[?([\w.-]+)/g)
rule('fortran', /^\s*(?:use\s+(\w+)|include\s+['"]([^'"]+)['"])/gi)
rule('perl', /^\s*(?:use|require)\s+['"]?([\w.:/]+)/g)
rule('erlang', /-(?:include|import)\s*\(\s*"?([\w./]+)/g)
rule('sql', /^\s*(?:\\i|source)\s+['"]?([\w./-]+)/gi)
rule('assembly', /^\s*[.%#]?include\s+["']([^"']+)["']/gi)
rule('powershell', /^\s*(?:Import-Module|\.)\s+['"]?([\w.\\/-]+)/gi)
rule('julia r', /\b(?:include|source)\s*\(\s*['"]([^'"]+)['"]/g)
rule(
  'dart solidity vue svelte',
  /\b(?:import|export|part)\s+(?:[^;"']*?\bfrom\s*)?["']([^"']+)["']/g,
)
rule('zig', /@import\("([^"]+)"\)/g)
rule('css', /@import\s+(?:url\()?\s*["']([^'"]+)["']/g)
rule('html embedded_template', /<(?:script|link|include)\b[^>]*?\b(?:src|href)=["']([^'"]+)["']/gi)
rule('toml', /\bpath\s*=\s*"([^"]+)"/g)
rule('yaml', /\b(?:uses|include|\$ref):\s*['"]?(\.[\w./-]+)/g)
rule('tlaplus', /\b(?:EXTENDS|INSTANCE)\s+(\w+)/g)
rule('go', /\bimport\s+(?:\w+\s+)?"([^"]+)"/g)

// Index one basename per path. Split only ambiguous buckets when a lookup
// needs the parent directory, avoiding all suffix strings for every file.
type Bucket = string | string[] | Map<string, Bucket>
const indexes = new WeakMap<ReadonlySet<string>, Map<string, Bucket>>()
function group(paths: Iterable<string>, depth: number) {
  const result = new Map<string, Bucket>()
  for (const path of paths) {
    const key = depth === 0 ? path.slice(path.lastIndexOf('/') + 1) : path.split('/').at(-1 - depth)
    if (!key) continue
    const old = result.get(key)
    if (!old) result.set(key, path)
    else if (typeof old === 'string') result.set(key, [old, path])
    else if (Array.isArray(old)) old.push(path)
  }
  return result
}
function lookup(paths: ReadonlySet<string>, key: string) {
  let index = indexes.get(paths)
  if (!index) {
    index = group(paths, 0)
    indexes.set(paths, index)
  }
  const parts = key.split('/')
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]
    const value: Bucket | undefined = index.get(part)
    if (!value) return
    if (typeof value === 'string')
      return value === key || value.endsWith('/' + key) ? value : undefined
    if (i === 0) return null
    if (Array.isArray(value)) {
      const children = group(value, parts.length - i)
      index.set(part, children)
      index = children
    } else index = value
  }
}
function resolve(paths: ReadonlySet<string>, source: string, lang: string, spec: string) {
  const relative = spec.startsWith('.')
  let base = spec.replace(/\\/g, '/').replace(/::/g, '/')
  const extensions = suffixes[lang].split(' ')
  if (
    !relative &&
    !base.includes('/') &&
    !extensions.some((x) => base.endsWith('.' + x)) &&
    /^(java|kotlin|scala|groovy|swift|elm|ql|haskell|c_sharp|fsharp|ocaml|rescript|lua|luaText|elixir|clojure)$/.test(
      lang,
    )
  )
    base = base.replace(/\./g, '/')
  const parts = source.split('/').slice(0, -1)
  for (const part of base.split('/')) {
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  const local = parts.join('/')
  const candidates = (s: string) => {
    const list = [s, ...extensions.map((ext) => s + '.' + ext)]
    if (lang === 'rust') list.push(s + '/mod.rs')
    if (lang === 'lua') list.push(s + '/init.lua')
    if (lang === 'vue' || lang === 'svelte') list.push(s + '.js', s + '.ts')
    if (lang === 'go') list.push(s + '/' + s.split('/').pop() + '.go')
    return list
  }
  const exact = candidates(local).filter((x) => paths.has(x))
  if (exact.length || relative) return exact.length === 1 ? exact[0] : undefined
  const found = new Set<string>()
  for (const key of candidates(base)) {
    const hit = lookup(paths, key)
    if (hit === null) return
    if (hit) found.add(hit)
  }
  return found.size === 1 ? [...found][0] : undefined
}
export function importsFor(path: string, lang: string, available: ReadonlySet<string>) {
  const refs: Ref[] = []
  const bindings = new Map<string, number | null>()
  let group = false
  function read(raw: string, code: string, line: number) {
    let pattern = rules[lang]
    if (lang === 'go') {
      if (/^\s*import\s*\(/.test(code)) group = true
      else if (group && /^\s*\)/.test(code)) group = false
      else if (group) pattern = /^\s*(?:\w+\s+)?"([^"]+)"/g
    }
    if (!pattern) return
    for (const match of raw.matchAll(pattern)) {
      const spec = match[1] ?? match[2]
      if (
        !spec ||
        !/^[-\w./:\\]{1,512}$/.test(spec) ||
        spec.startsWith('/') ||
        spec.includes('://')
      )
        continue
      if (
        !code.slice(match.index, match.index! + match[0].length).trim() &&
        !(group && lang === 'go' && code.includes('"'))
      )
        continue
      if (
        /[+]/.test(
          raw
            .slice(match.index! + match[0].length)
            .trimStart()
            .slice(0, 1),
        )
      )
        continue
      let target = resolve(available, path, lang, spec)
      if (lang === 'rust' && !target && spec.includes('::'))
        target = resolve(available, path, lang, spec.slice(0, spec.lastIndexOf('::')))

      refs.push({ source: path, line, spec, py: false, extended: true, target })
      const goAlias =
        lang === 'go' ? /^(?:\s*import\s+)?\s*(\w+)\s+"/.exec(match[0])?.[1] : undefined
      if (goAlias === '_') continue
      const alias =
        (goAlias === 'import' ? undefined : goAlias) ??
        (/^(?:lua|luaText|zig)$/.test(lang)
          ? /\b(\w+)\s*=\s*$/.exec(code.slice(0, match.index))?.[1]
          : undefined)
      const key =
        alias ??
        spec
          .split(/::|\/|\\/)
          .pop()!
          .split('.')
          .pop()!
      bindings.set(key, bindings.has(key) ? null : line)
    }
  }
  return { refs, bindings, read }
}
