import { Parser, Language, type Node } from 'web-tree-sitter'
import {
  SourceEncodingError,
  sourceDecoder,
  sourceText,
  filtered,
  language,
  type Entry,
  type SourceRead,
  type Input,
} from './input'
import type { FileInfo, Link, Notice, Report, SymbolInfo } from './model'

export type SyntaxNode = Node
export type EvidenceHooks = {
  signals?: (path: string, lang: string, text: string) => void
  aliases?: (source: string, spec: string) => string[]
  extended?: (
    path: string,
    lang: string,
    text: string,
    symbols: SymbolInfo[],
    nodes: Node[],
    available: ReadonlySet<string>,
  ) => Ref[]
  definitions?: (path: string, root: Node, nodes: Node[]) => void
  source: (
    path: string,
    lang: string,
    root: Node,
    onImport: (node: Node, spec?: string) => void,
  ) => void
  unresolved: (path: string, line: number, reason: string, spec?: string) => void
}
export const send = (msg: Notice) => self.postMessage(msg)
export const progress = (stage: string, done?: number, total?: number) =>
  send({ stage, done, total })
export type Ref = {
  aliases?: string[]
  extended?: boolean
  target?: string
  source: string
  line: number
  spec: string
  py: boolean
}
const parsers = new Map<string, Parser>()
const now = () => performance.now()
async function init(lang: string) {
  if (!parsers.size)
    await Parser.init({ locateFile: () => new URL('./tree-sitter.wasm', self.location.href).href })
  const grammar = await Language.load('./' + lang + '.wasm')
  const parser = new Parser()
  parser.setLanguage(grammar)
  parsers.set(lang, parser)
}

function inspect(path: string, lang: string, text: string, hooks?: EvidenceHooks) {
  const tree = parsers.get(lang)!.parse(text)
  if (!tree) throw Error('Parser returned no tree')
  const symbols: SymbolInfo[] = [],
    refs: Ref[] = []
  const definitions: Node[] = []
  const py = lang === 'python'
  function add(node: Node, spec?: string) {
    if (!spec || spec.length > 512) spec = ''

    const aliases = !py && spec && !spec.startsWith('.') ? hooks?.aliases?.(path, spec) : undefined
    refs.push({ source: path, line: node.startPosition.row + 1, spec, py, aliases })
  }
  try {
    if (tree.rootNode.hasError) {
      if (py) return null
      // Flow and newer TS syntax can break a whole tree. Salvage only explicit
      // exported headers, excluding comments and template/string contents.
      const hidden = tree.rootNode.descendantsOfType([
        'comment',
        'string',
        'template_string',
        'jsx_text',
      ])
      let next = 0
      for (const m of text.matchAll(
        /^export[ \t]+(?:default[ \t]+)?(?:async[ \t]+|abstract[ \t]+)?(class|function|interface)[ \t]+([a-zA-Z_$][\w$]{0,177})[ \t]*(?=[<({]|extends\b|implements\b)/gm,
      )) {
        while (next < hidden.length && hidden[next]!.endIndex <= m.index) next++
        if (next < hidden.length && hidden[next]!.startIndex <= m.index) continue
        const line = tree.rootNode.descendantForIndex(m.index)?.startPosition.row
        if (line !== undefined)
          symbols.push({ name: m[2], kind: m[1] + '_declaration', line: line + 1 })
      }
      return symbols.length ? { symbols, refs, recovered: true } : null
    }
    const selected = tree.rootNode.descendantsOfType(
      py
        ? ['class_definition', 'function_definition', 'import_statement', 'import_from_statement']
        : [
            'class_declaration',
            'function_declaration',
            'generator_function_declaration',
            'interface_declaration',
            'method_definition',
            'variable_declarator',
            'import_statement',
            'export_statement',
          ],
    )
    for (const node of selected) {
      if (!node) continue
      const name = node.childForFieldName('name')
      if (py && node.type === 'import_statement') {
        for (const child of node.namedChildren)
          if (child && child.type !== 'comment')
            add(child, (child.childForFieldName('name') ?? child).text)
      } else if (py && node.type === 'import_from_statement') {
        const mod = node.childForFieldName('module_name')?.text
        if (mod && /^\.+$/.test(mod)) {
          for (const child of node.childrenForFieldName('name'))
            if (child) add(child, mod + (child.childForFieldName('name') ?? child).text)
        } else if (mod) add(node, mod)
      } else if (node.type === 'import_statement' || node.type === 'export_statement') {
        const src = node.childForFieldName('source')
        if (src) add(node, src.text.slice(1, -1))
      } else if (name && name.text.length < 180 && name.type.endsWith('identifier')) {
        if (
          node.type === 'variable_declarator' &&
          !['arrow_function', 'function_expression'].includes(
            node.childForFieldName('value')?.type ?? '',
          )
        )
          continue
        if (hooks?.definitions) definitions.push(node)
        symbols.push({
          name: name.text,
          line: name.startPosition.row + 1,
          kind: node.type === 'generator_function_declaration' ? 'function_declaration' : node.type,
        })
      }
    }
    hooks?.definitions?.(path, tree.rootNode, definitions)
    hooks?.source(path, lang, tree.rootNode, add)
    return { symbols, refs }
  } finally {
    tree.delete()
  }
}

// Only link unambiguous imports whose target also parsed successfully.
function resolve(ref: Ref, paths: Set<string>, eligible: Set<string>, hooks?: EvidenceHooks) {
  const unknown = (reason: string) => {
    hooks?.unresolved(ref.source, ref.line, reason, ref.spec)
    return undefined
  }
  const dir = ref.source.split('/').slice(0, -1)
  if (ref.extended)
    return ref.target
      ? paths.has(ref.target)
        ? ref.target
        : unknown('Target skipped')
      : unknown('External or missing module')
  const spec = ref.spec
  if (!spec) return unknown('Dynamic target')
  let candidates: string[]
  if (ref.aliases?.length) candidates = ref.aliases
  else if (ref.py) {
    const dots = spec.match(/^\.+/)?.[0].length ?? 0
    if (dots > dir.length || !/^[\w.]+$/.test(spec)) return unknown('Invalid relative import')
    const base = [
      ...(dots ? dir.slice(0, dir.length - dots + 1) : []),
      ...spec.slice(dots).split('.'),
    ].join('/')
    candidates = (dots ? [base] : [base, 'src/' + base]).flatMap((p) => [
      p + '.py',
      p + '/__init__.py',
    ])
  } else {
    if (!/^\.{1,2}\//.test(spec)) return unknown('Package or alias')
    for (const part of spec.split('/')) {
      if (part === '..') {
        if (!dir.length) return unknown('Outside repository')
        dir.pop()
      } else if (part && part !== '.') dir.push(part)
    }
    const base = dir.join('/')
    const directoryOnly = spec.endsWith('/') || spec.endsWith('/..') || spec.endsWith('/.')
    candidates = directoryOnly
      ? ['.ts', '.tsx', '.js', '.jsx'].map((ext) => (base ? base + '/' : '') + 'index' + ext)
      : [
          base,
          ...['.ts', '.tsx', '.js', '.jsx'].flatMap((ext) => [base + ext, base + '/index' + ext]),
        ]
  }
  // TypeScript ESM sources commonly spell relative imports with the emitted suffix.
  // A real JS file wins. Never guess between multiple TS siblings.
  if (!ref.py && /\.(?:ts|tsx|mts|cts)$/i.test(ref.source) && /\.[cm]?js$/.test(spec)) {
    for (const p of [...candidates]) {
      if (!/\.[cm]?js$/.test(p) || eligible.has(p)) continue
      if (p.endsWith('.js')) candidates.push(p.slice(0, -3) + '.ts', p.slice(0, -3) + '.tsx')
      else candidates.push(p.slice(0, -2) + 'ts')
    }
  }
  const found = [...new Set(candidates)].filter((p) => eligible.has(p) && (ref.py || !p.endsWith('.py')))
  if (found.length > 1) return unknown('Ambiguous target')
  if (!found.length)
    return unknown(
      ref.py && !spec.startsWith('.') ? 'External or missing module' : 'No matching source',
    )
  if (!paths.has(found[0])) return unknown('Target skipped')
  return found[0]
}

async function* sequentialSources(
  input: Input,
  eligible: Entry[],
  notify: typeof progress,
): AsyncGenerator<SourceRead> {
  let attempts = 0,
    failed = false
  if (input.limit !== undefined)
    input.warning +=
      ' REST fallback budget: ' + input.limit + ' files. Use a local ZIP for wider coverage.'
  for (const [i, entry] of eligible.entries()) {
    if (input.limit === undefined && i % 25 === 0) notify('Parsing sources', i, eligible.length)
    if (entry.stream && entry.size > 65536) {
      yield { entry, chunks: entry.stream() }
      continue
    }
    if (input.limit !== undefined && (attempts >= input.limit || failed)) {
      yield { entry, reason: 'unavailable' }
      continue
    }
    if (input.limit !== undefined)
      notify('Reading GitHub sources', attempts, Math.min(input.limit, eligible.length))
    attempts++
    let data
    try {
      data = await entry.read()
    } catch (e) {
      if (input.limit === undefined) throw e
      failed = true
      yield { entry, reason: 'GitHub read failed' }
      input.warning =
        'Partial: GitHub file retrieval stopped. Check your connection or rate limit and try a ZIP. ' +
        (input.warning ?? '')
      continue
    }
    yield { entry, data }
  }
}

// Avoid allocating an array proportional to the line count.
function countLines(text: string) {
  let count = 1
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++
  return count
}

const fullAnalysis = new Set(['python', 'javascript', 'typescript', 'tsx'])
const structural = new Set(
  'bash c cpp c_sharp css dart elisp elixir embedded_template go html java kotlin lua objc ocaml php rescript ruby rust scala solidity swift systemrdl tlaplus toml vue zig'.split(
    ' ',
  ),
)
const unavailable = new Set<string>()
const namedKinds = new Map<string, string>([
  ...[
    'class',
    'class_definition',
    'class_declaration',
    'class_specifier',
    'struct_item',
    'struct_specifier',
    'enum_item',
    'enum_declaration',
    'object_declaration',
    'type_spec',
  ].map((k) => [k, 'class_declaration'] as const),
  ...[
    'function_declaration',
    'function_definition',
    'function_item',
    'function_signature',
    'function_statement',
    'function_declaration_statement',
    'local_function_statement',
  ].map((k) => [k, 'function_declaration'] as const),
  ...[
    'method',
    'method_declaration',
    'method_definition',
    'singleton_method',
    'constructor_declaration',
  ].map((k) => [k, 'method_definition'] as const),
  ['interface_declaration', 'interface_declaration'],
  ['trait_item', 'interface_declaration'],
])
function structuralSymbols(
  lang: string,
  text: string,
  path: string,
  available: Set<string>,
  hooks?: EvidenceHooks,
) {
  const tree = parsers.get(lang)!.parse(text)
  if (!tree) return
  try {
    if (tree.rootNode.hasError) return
    const symbols: SymbolInfo[] = [],
      nodes: Node[] = []
    for (const node of tree.rootNode.descendantsOfType([...namedKinds.keys()])) {
      if (!node) continue
      let name = node.childForFieldName('name')
      let declarator = node.childForFieldName('declarator')
      while (!name && declarator) {
        if (declarator.type.endsWith('identifier')) name = declarator
        declarator = declarator.childForFieldName('declarator')
      }
      if (!name && ['kotlin', 'swift', 'dart'].includes(lang))
        name = node.namedChildren.find((child) => child?.type.endsWith('identifier')) ?? null
      if (!name || !/^[\p{L}_$][\p{L}\p{N}_$!?]{0,177}$/u.test(name.text)) continue
      nodes.push(node)
      symbols.push({
        name: name.text,
        line: name.startPosition.row + 1,
        kind: namedKinds.get(node.type)!,
      })
    }
    return { symbols, refs: hooks?.extended?.(path, lang, text, symbols, nodes, available) ?? [] }
  } finally {
    tree.delete()
  }
}

// Stream bytes through a single decoder. Keep decoded text only for the current
// analysis, and avoid assembling a second full-size buffer for large ZIP members.
async function decodeChunks(chunks: AsyncIterable<Uint8Array>, retain: boolean) {
  const parts: string[] = []
  let lines = 1
  try {
    for await (const part of sourceText(chunks)) {
      if (part.includes('\0')) return { reason: 'binary' } as const
      if (retain) parts.push(part)
      else lines += countLines(part) - 1
    }
  } catch (error) {
    if (!(error instanceof SourceEncodingError)) throw error
    if (error.message.startsWith('utf-16')) return { reason: 'invalid UTF-16' } as const
    return { reason: 'invalid UTF-8' } as const
  }
  return { lines, text: parts.join('') }
}

export async function analyze(
  input: Input,
  onSkip?: (path: string, reason: string) => void,
  hooks?: EvidenceHooks,
  notify = progress,
  preview?: (entries: Entry[]) => (path: string, targets?: string[]) => void,
): Promise<Report> {
  const issues: Record<string, number> = {}
  const degraded = new Set<string>()
  let update: ReturnType<NonNullable<typeof preview>> | undefined
  const skip = (path: string, key: string) => {
    update?.(path)
    onSkip?.(path, key)
    issues[key] = (issues[key] ?? 0) + 1
  }
  const eligible = input.entries.filter((e) => !filtered(e.path) && language(e.path))
  const available = new Set(eligible.map((e) => e.path))
  update = preview?.(eligible)
  const files: FileInfo[] = [],
    refs: Ref[] = []
  let initMs = 0,
    parseMs = 0,
    fetched = 0
  const sources = input.sources
    ? input.sources(eligible)
    : sequentialSources(input, eligible, notify)
  for await (const result of sources) {
    if ('reason' in result) {
      skip(result.entry.path, result.reason)
      continue
    }
    const { entry } = result
    const lang = language(entry.path)!
    fetched++
    let text: string
    if ('chunks' in result) {
      const decoded = await decodeChunks(
        result.chunks,
        lang !== 'text' || /\.(graphqls?|gql|proto|prisma)$/i.test(entry.path),
      )
      if (decoded.reason) {
        skip(entry.path, decoded.reason)
        continue
      }
      if (lang === 'text' && !decoded.text) {
        files.push({
          path: entry.path,
          language: lang,
          symbols: [],
          lineCount: decoded.lines,
          scan: true,
        })
        update?.(entry.path, [])
        continue
      }
      text = decoded.text
    } else {
      if (input.limit !== undefined) input.bytes += result.data.length
      try {
        text = sourceDecoder(result.data).decode(result.data)
      } catch {
        skip(
          entry.path,
          sourceDecoder(result.data).encoding === 'utf-8' ? 'invalid UTF-8' : 'invalid UTF-16',
        )
        continue
      }
      if (text.includes('\0')) {
        skip(entry.path, 'binary')
        continue
      }
    }
    const deep = fullAnalysis.has(lang)
    const syntax = (deep || structural.has(lang)) && !unavailable.has(lang)
    if (syntax && !parsers.has(lang)) {
      notify('Loading ' + lang + ' parser')
      const start = now()
      try {
        await init(lang)
      } catch {
        unavailable.add(lang)
        degraded.add(lang)
      }
      initMs += now() - start
    }
    const start = now()
    const ready = syntax && parsers.has(lang)
    let parsed: { symbols: SymbolInfo[]; refs: Ref[]; recovered?: boolean } | undefined | null
    let failed = false
    if (ready) {
      try {
        parsed = deep
          ? inspect(entry.path, lang, text, hooks)
          : structuralSymbols(lang, text, entry.path, available, hooks)
      } catch (error) {
        failed = true
        degraded.add(lang)
        // Do not reuse a trapped scanner. Other languages remain independent.
        if (error instanceof WebAssembly.RuntimeError || error instanceof TypeError ||
            (error instanceof Error && error.message.startsWith('Scanner '))) unavailable.add(lang)
        try { parsers.get(lang)?.reset() } catch { unavailable.add(lang) }
      }
    }
    const fallback = !parsed && (!deep || failed || !ready) && lang !== 'text'
    try {
      if (fallback && hooks?.extended) {
        const symbols: SymbolInfo[] = []
        parsed = { symbols, refs: hooks.extended(entry.path, lang, text, symbols, [], available) }
      }
      if (parsed || lang === 'text' || fallback) hooks?.signals?.(entry.path, lang, text)
    } catch {
      degraded.add(lang)
      failed = true
    }
    parseMs += now() - start
    if (!parsed) {
      if (ready && deep && !failed) skip(entry.path, 'syntax or complexity')
      else {
        files.push({
          path: entry.path,
          language: lang,
          symbols: [],
          lineCount: countLines(text),
          scan: true,
        })
        update?.(entry.path, [])
      }
      continue
    }
    files.push({
      path: entry.path,
      language: lang,
      symbols: parsed.symbols,
      ...(fallback || failed || 'recovered' in parsed ? { scan: true } : {}),
      lineCount: countLines(text),
    })
    if (update) {
      // Resolve against the complete eligible list, including unparsed files.
      // The preview defers each link until both endpoints have parsed.
      const targets: string[] = []
      for (const ref of parsed.refs) {
        ref.target = resolve(ref, available, available)
        if (ref.target) targets.push(ref.target)
      }
      update(entry.path, targets)
    }
    for (const ref of parsed.refs) refs.push(ref)
  }
  if (onSkip)
    notify(
      input.limit === undefined ? 'Parsing sources' : 'Checked sources',
      eligible.length,
      eligible.length,
    )
  notify('Resolving imports')
  const paths = files.length === available.size ? available : new Set(files.map((f) => f.path))
  update = undefined
  const edges: Link[] = []
  for (const ref of refs) {
    const target =
      ref.target && paths.has(ref.target) ? ref.target : resolve(ref, paths, available, hooks)
    if (target) edges.push({ source: ref.source, line: ref.line, target })
  }
  const unknown = refs.length - edges.length
  refs.length = 0
  const scanned = files.filter((f) => f.scan).length
  const basic = files.filter((f) => !f.scan && !fullAnalysis.has(f.language)).length
  if (scanned || basic) {
    input.warning = [
      input.warning,
      degraded.size ? 'Parser fallback used for ' + [...degraded].join(', ') + '.' : '',
      basic
        ? basic + (basic === 1 ? ' file' : ' files') + ' with language-specific static analysis.'
        : '',
      scanned ? scanned + (scanned === 1 ? ' file' : ' files') + ' scanned as text.' : '',
      'Imports, calls and API findings may be incomplete.',
    ]
      .filter(Boolean)
      .join(' ')
  }
  return {
    name: input.name,
    commit: input.commit,
    warning: input.warning,
    partial:
      !!scanned ||
      !!basic ||
      files.length !== eligible.length ||
      !!input.warning?.startsWith('Partial:'),
    listed: input.entries.length,
    bytes: input.bytes,
    eligible: eligible.length,
    fetched,
    files,
    edges,
    unknown,
    issues,
    initMs,
    parseMs,
    transferStart: performance.timeOrigin + now(),
    workerHeap: (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
      ?.usedJSHeapSize,
  }
}

export function disposeParsers() {
  for (const parser of parsers.values()) {
    try { parser.delete() } catch { /* A trapped scanner is released with its worker. */ }
  }
  parsers.clear()
}
