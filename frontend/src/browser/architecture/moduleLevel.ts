import { label, type Entry, type symbolGraph } from '../symbols/model'
import { parentOf, neighborhood, type MapData, type Branch, type Citation } from './model'

export type Symbols = ReturnType<typeof symbolGraph>
export type Target = string | Entry
export type Mode = 'contents' | 'definitions' | 'imports' | 'calls'
export type Place = { target: Target; mode: Mode; query: string; page: number; proof: number }

export function place(target: Target, mode?: Mode): Place {
  const fallback =
    typeof target === 'string'
      ? !target || target.endsWith('/')
        ? 'contents'
        : 'definitions'
      : target.children.length
        ? 'definitions'
        : 'calls'
  return { target, mode: mode ?? fallback, query: '', page: 0, proof: 0 }
}
export const location = (target: Target) => (typeof target === 'string' ? target : target.path)
export const up = (target: Target): Target =>
  typeof target === 'string' ? parentOf(target) : (target.parent ?? target.path)

export type Item = {
  target: Target
  name: string
  detail: string
  direction?: Branch['direction']
}
export type Proof = { path: string; line: number; description: string }

function definition(e: Entry): Item {
  return { target: e, name: label(e), detail: e.kind + ' · L' + e.line }
}
function importProof(c: Citation): Proof {
  return { path: c.source, line: c.line, description: 'Imports ' + c.target }
}

// Group repeated call sites by the actual symbol object. Same-name definitions
// and overloads must remain distinct. Recursion stays in the evidence list.
function calls(entry: Entry) {
  const connected = new Map<Entry, Item>()
  const proof: Proof[] = []
  let unknown = 0
  for (const link of entry.outgoing) {
    if (!link.target) unknown++
    proof.push({
      path: entry.path,
      line: link.site.line,
      description: link.target ? 'Calls ' + label(link.target) : 'Unresolved · ' + link.site.name,
    })
  }
  for (const { source, site } of entry.incoming) {
    if (source !== entry)
      proof.push({ path: source.path, line: site.line, description: 'Called by ' + label(source) })
  }
  function add(other: Entry, direction: 'in' | 'out') {
    if (other === entry) return
    const item = connected.get(other)
    if (!item) connected.set(other, { ...definition(other), direction })
    else if (item.direction !== direction) item.direction = 'both'
  }
  for (const { target } of entry.outgoing) if (target) add(target, 'out')
  for (const { source } of entry.incoming) add(source, 'in')
  for (const [other, item] of connected) {
    item.detail =
      (item.direction === 'out' ? 'Calls' : item.direction === 'in' ? 'Called by' : 'Mutual') +
      ' · L' +
      other.line
  }
  return { items: [...connected.values()], proof, unknown }
}

// Each invocation describes one selected level. Navigation history stores
// only the place, never its generated rows or source text.
export function moduleLevel(data: MapData, symbols: Symbols, target: Target, mode: Mode) {
  const items: Item[] = []
  const result = { items, proof: [] as Proof[], unknown: 0 }
  if (typeof target !== 'string') {
    if (mode === 'calls') return calls(target)
    for (const child of target.children) items.push(definition(child))
  } else if (mode === 'imports') {
    const links = neighborhood(data, target)
    for (const { node, direction, citations } of links.branches)
      items.push({
        target: node.path,
        name: node.name,
        direction,
        detail:
          (direction === 'out' ? 'Imports' : direction === 'in' ? 'Imported by' : 'Mutual') +
          ' · ' +
          citations.length,
      })
    result.proof = links.citations.map(importProof)
  } else if (mode === 'definitions') {
    if (!target || target.endsWith('/')) {
      for (const path of data.pathsIn(target)) {
        for (const e of symbols.byFile.get(path) ?? []) items.push(definition(e))
      }
    } else {
      for (const e of symbols.byFile.get(target) ?? []) if (!e.parent) items.push(definition(e))
    }
  } else {
    for (const { path, count } of data.childrenOf(target)) {
      const folder = path.endsWith('/')
      const n = folder ? count : (symbols.byFile.get(path)?.length ?? 0)
      items.push({
        target: path,
        name: path.slice(target.length),
        detail: folder
          ? n + (n === 1 ? ' file' : ' files')
          : n + (n === 1 ? ' definition' : ' definitions'),
      })
    }
  }
  return result
}

export function nodeFor(item: Item, index: number): Branch {
  const { target, name, detail } = item
  const symbol = typeof target !== 'string'
  const path = symbol ? target.path + ':' + target.line + ' ' + name + ' #' + (index + 1) : target
  return {
    node: {
      path,
      name,
      kind: !symbol && path.endsWith('/') ? 'folder' : 'file',
      count: 1,
      languages: [],
      internal: 0,
      incoming: 0,
      outgoing: 0,
    },
    direction: item.direction ?? 'contains',
    citations: [],
    annotation: {
      detail,
      accessible: detail + ' ' + (symbol ? name + ' ' + target.path + ':' + target.line : path),
      symbol,
    },
  }
}
