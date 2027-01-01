import type { Finding } from './types'
export type Operation = 'Create' | 'Read' | 'Update' | 'Delete' | 'Upsert'
export type Usage = {
  path: string
  line: number
  model: string
  operation: Operation
  fields: string[]
  sql: boolean
}
export type FieldMeta = { flags: string[]; type?: string }
export type DataFacts = { fields: Map<string, FieldMeta>; uses: Usage[]; enums: Set<string> }
export const fieldKey = (path: string, line: number, name: string) =>
  JSON.stringify([path, line, name])
const ops: Record<string, Operation> = {
  create: 'Create',
  createMany: 'Create',
  insertMany: 'Create',
  find: 'Read',
  findAll: 'Read',
  findOne: 'Read',
  findById: 'Read',
  findUnique: 'Read',
  findFirst: 'Read',
  findMany: 'Read',
  count: 'Read',
  update: 'Update',
  updateMany: 'Update',
  updateOne: 'Update',
  delete: 'Delete',
  destroy: 'Delete',
  deleteMany: 'Delete',
  deleteOne: 'Delete',
  upsert: 'Upsert',
  get: 'Read',
  filter: 'Read',
  all: 'Read',
}
export function dataReader(path: string, lang: string, facts: DataFacts) {
  let pending: { usage: Usage; depth: number } | undefined
  function capture(usage: Usage, code: string, depth: number) {
    for (const match of code.matchAll(/[()]|\b([A-Za-z_]\w*)\s*[:=]/g)) {
      if (match[0] === '(') depth++
      else if (match[0] === ')') {
        if (--depth === 0) return
      } else if (depth > 0) usage.fields.push(match[1])
    }
    if (depth > 0) pending = { usage, depth }
  }
  return (code: string, line: number) => {
    if (path.endsWith('.prisma')) {
      const name = /^\s*enum\s+(\w+)/.exec(code)?.[1]
      if (name) facts.enums.add(JSON.stringify([path, name]))
      return
    }
    if (lang === 'sql') {
      const m = /^\s*(SELECT\b.*?\bFROM|UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+(\w+)\b/i.exec(code)
      if (m) {
        const operation: Operation = /^SELECT/i.test(m[1])
          ? 'Read'
          : /^INSERT/i.test(m[1])
            ? 'Create'
            : /^DELETE/i.test(m[1])
              ? 'Delete'
              : 'Update'
        facts.uses.push({
          path,
          line,
          model: m[2],
          operation,
          fields: code.match(/\b\w+\b/g) ?? [],
          sql: true,
        })
      }
      return
    }
    if (!/^(typescript|tsx|javascript|python)$/.test(lang)) return
    if (pending) {
      const prev = pending
      pending = undefined
      capture(prev.usage, code, prev.depth)
    }
    for (const m of code.matchAll(
      /\b(?:(prisma|db)\s*\.\s*)?([A-Za-z_]\w*)\s*\.\s*(objects\s*\.\s*)?(\w+)\s*\(/g,
    )) {
      const operation = ops[m[4]]
      if (
        !Object.hasOwn(ops, m[4]) ||
        (!m[1] && !m[3] && !/^[A-Z]/.test(m[2])) ||
        (!m[3] && ['get', 'filter', 'all'].includes(m[4]))
      )
        continue
      const usage: Usage = { path, line, operation, model: m[2], fields: [], sql: false }
      facts.uses.push(usage)
      capture(usage, code.slice(m.index! + m[0].length), 1)
    }
  }
}

// Keep only schema identifiers and constraint categories, never default literals.
export function enrichModels(findings: Finding[], facts: DataFacts) {
  for (const f of findings) {
    const schema = f.schema
    if (!schema) continue
    for (const column of schema.columns) {
      const field = facts.fields.get(fieldKey(f.path, column.line, column.name))
      if (field?.type && facts.enums.has(JSON.stringify([f.path, field.type])))
        field.flags.push('Enum')
    }
  }
}
