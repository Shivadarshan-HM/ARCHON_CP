import type { FileRecord } from '../engine/types'
export type Dependency = {
  kind: 'Local import' | 'External package' | 'Unresolved'
  name: string
  line: number
}
export function base(path: string) {
  return path.replace(/\/$/, '').split('/').at(-1)!
}
export function parents(path: string) {
  const result = ['']
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1))
    if (i < path.length - 1) result.push(path.slice(0, i + 1))
  return result
}
type Row = { path: string; depth: number; file?: FileRecord }
export function treeRows(files: FileRecord[]) {
  const folders = new Map<string, Row[]>([['', []]])
  for (const file of files) {
    const chain = parents(file.path)
    for (let i = 1; i < chain.length; i++)
      if (!folders.has(chain[i])) {
        folders.set(chain[i], [])
        folders.get(chain[i - 1])!.push({ path: chain[i], depth: i })
      }
    folders.get(chain.at(-1)!)!.push({ path: file.path, file, depth: chain.length })
  }
  for (const children of folders.values())
    children.sort((a, b) => Number(!!a.file) - Number(!!b.file))
  return {
    folders: Array.from(folders.keys()),
    visible(expanded: Set<string>) {
      const rows: Row[] = [],
        stack: Row[] = [{ path: '', depth: 0 }]
      while (stack.length) {
        const node = stack.pop()!
        rows.push(node)
        if (!expanded.has(node.path)) continue
        const children = folders.get(node.path)
        if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
      }
      return rows
    },
  }
}
