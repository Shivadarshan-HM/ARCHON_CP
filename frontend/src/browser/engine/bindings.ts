import type { SyntaxNode as Node } from '../../../../phase1/analysis'

const scopes = new Set([
  'program',
  'module',
  'function_declaration',
  'function_expression',
  'function_definition',
  'arrow_function',
  'method_definition',
  'generator_function',
  'generator_function_declaration',
  'lambda',
])
const globals = new Set(['os', 'process', 'fetch', 'require'])

// Keep shadowing local to the containing function. Within a function we
// deliberately over-approximate block bindings rather than guess availability.
export function bindings(root: Node) {
  const hidden = new Map<number, Set<string>>()
  for (const id of root.descendantsOfType([
    'identifier',
    'shorthand_property_identifier_pattern',
  ])) {
    if (!id || id.endIndex - id.startIndex > 7) continue
    const name = id.text
    if (!globals.has(name)) continue
    const parent = id.parent
    if (!parent) continue
    if (parent.type === 'dotted_name' && parent.parent?.text === 'import os') continue
    if (
      [
        'member_expression',
        'attribute',
        'call_expression',
        'call',
        'argument_list',
        'arguments',
        'binary_expression',
        'return_statement',
      ].includes(parent.type)
    )
      continue
    let scope: Node | null = parent
    if (scopes.has(parent.type) && parent.childForFieldName('name')?.id === id.id)
      scope = parent.parent
    while (scope && !scopes.has(scope.type)) scope = scope.parent
    const key = scope?.id ?? root.id
    let names = hidden.get(key)
    if (!names) {
      names = new Set()
      hidden.set(key, names)
    }
    names.add(name)
  }
  return (node: Node, name: string) => {
    if (!hidden.size) return false
    for (let n: Node | null = node; n; n = n.parent) if (hidden.get(n.id)?.has(name)) return true
    return false
  }
}
