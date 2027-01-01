import type { SyntaxNode as Node } from '../../../../phase1/analysis'
import type { ColumnInfo, TableInfo } from './types'

export const identifier = /^[a-zA-Z_][a-zA-Z_0-9]{0,127}$/
export const sqlTypes = new Set([
  'Integer',
  'BigInteger',
  'SmallInteger',
  'String',
  'Text',
  'Boolean',
  'Float',
  'Numeric',
  'Date',
  'DateTime',
  'Time',
  'JSON',
  'Uuid',
  'LargeBinary',
  'Enum',
  'Unicode',
  'CHAR',
  'VARCHAR',
  'UUID',
])
function imported(node: Node, bindings: Map<string, string>) {
  const id = node.type === 'call' ? node.childForFieldName('function') : node
  return id?.type === 'identifier' ? bindings.get(id.text) : undefined
}
function args(call: Node) {
  return (
    call
      .childForFieldName('arguments')
      ?.namedChildren.filter((n): n is Node => !!n && n.type !== 'comment') ?? []
  )
}
// Keep only schema identifiers and recognized types. Never serialize default
// expressions, connection strings, arbitrary arguments or the original AST.
export function readTable(
  body: Node,
  bindings: Map<string, string>,
  literal: (n: Node | undefined) => string | undefined,
): TableInfo | undefined {
  let table: string | undefined,
    tableLine = 0
  const columns: ColumnInfo[] = []
  const local = new Map(bindings)
  let limited = false
  for (const statement of body.namedChildren) {
    if (statement?.type !== 'expression_statement') continue
    const assignment = statement.firstNamedChild
    if (assignment?.type !== 'assignment') continue
    const lhs = assignment.childForFieldName('left'),
      value = assignment.childForFieldName('right')
    if (lhs?.type !== 'identifier') continue
    const name = lhs.text
    const constructor = value && imported(value, local)
    if (name === '__tablename__') {
      table = literal(value ?? undefined)
      tableLine = lhs.startPosition.row + 1
    }
    if (value?.type === 'call' && (constructor === 'Column' || constructor === 'mapped_column')) {
      const parameters = args(value)
      const first = parameters[0]
      const named = parameters.find(
        (arg) => arg.type === 'keyword_argument' && arg.childForFieldName('name')?.text === 'name',
      )
      const key = named
        ? literal(named.childForFieldName('value') ?? undefined)
        : first?.type === 'string'
          ? literal(first)
          : name
      if (!key || !identifier.test(key)) {
        limited = true
        continue
      }
      const column: ColumnInfo = { name: key, line: lhs.startPosition.row + 1, primary: false }
      for (const arg of parameters) {
        const value =
          arg.type === 'keyword_argument' && arg.childForFieldName('name')?.text === 'type_'
            ? arg.childForFieldName('value')
            : arg
        const kind = value && imported(value, local)
        if (kind && sqlTypes.has(kind)) column.type = kind
        if (
          arg.type === 'keyword_argument' &&
          arg.childForFieldName('name')?.text === 'primary_key'
        )
          column.primary = arg.childForFieldName('value')?.type === 'true'
        if (arg.type === 'call' && kind === 'ForeignKey') {
          const target = literal(args(arg)[0])
          const parts = target?.split('.')
          const valid = parts?.length === 2 && parts.every((p) => identifier.test(p))
          // Multiple constraints and dynamic targets must not imply a specific table.
          column.reference = {
            line: arg.startPosition.row + 1,
            target: !column.reference && valid ? (target ?? null) : null,
          }
        }
      }
      columns.push(column)
    }
    if (value) local.delete(name)
  }
  if (!table || !identifier.test(table)) return
  return { table, tableLine, columns, limited }
}
