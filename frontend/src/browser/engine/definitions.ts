import type { SyntaxNode as Node } from '../../../../phase1/analysis'
import type { DefinitionInfo, CallSite, ExportBinding } from './types'

const scopeTypes = new Set([
  'class_definition',
  'class_declaration',
  'class',
  'lambda',
  'function_definition',
  'arrow_function',
  'function_expression',
  'method_definition',
  'function_declaration',
  'generator_function',
  'generator_function_declaration',
])
export const codeName = /^[\p{ID_Start}_$][\p{ID_Continue}$]{0,178}$/u

// Native tree nodes live only until the current file's parser tree is deleted.
export function describe(root: Node, nodes: Node[]) {
  const owners = new Map<number, number>()
  const definitions: DefinitionInfo[] = []
  function owner(node: Node) {
    let n = node.parent
    for (; n; n = n.parent) {
      const i = owners.get(n.id)
      if (i !== undefined) return i
      if (scopeTypes.has(n.type)) return -1
    }
    return null
  }
  for (const node of nodes) {
    const fn = node.type === 'variable_declarator' ? node.childForFieldName('value')! : node
    const parent = owner(node)
    const container = node.type === 'variable_declarator' ? node.parent : node
    const exported =
      container?.parent?.type === 'export_statement' &&
      !container.parent.children.some((child) => child?.type === 'default')
    const info: DefinitionInfo = {
      end: node.endPosition.row + 1,
      parent,
      exported,
      ...(node.type === 'method_definition'
        ? { staticMethod: node.children.some((n) => n?.type === 'static') }
        : {}),
      params: [],
      calls: [],
    }
    // Only a body consisting solely of an explicit boolean return is summarized.
    const block = fn.childForFieldName('body')
    const statement = block?.namedChildCount === 1 ? block.firstNamedChild : null
    if (
      statement?.type === 'return_statement' &&
      statement.namedChildCount === 1 &&
      !statement.hasError &&
      !fn.type.includes('generator') &&
      fn.firstChild?.type !== 'async'
    ) {
      const value = statement.firstNamedChild?.type
      if (value === 'true' || value === 'false') info.booleanReturn = value === 'true'
    }
    const single = fn.childForFieldName('parameter')
    const params = fn.childForFieldName('parameters')?.namedChildren ?? (single ? [single] : [])
    for (const p of params) {
      if (!p || p.type === 'comment') continue
      const name =
        p.type === 'identifier'
          ? p
          : (p.childForFieldName('pattern') ?? p.childForFieldName('name') ?? p.firstNamedChild)
      if (name?.type !== 'identifier' || !codeName.test(name.text)) continue
      info.params.push(name.text)
    }
    owners.set(fn.id, definitions.length)
    definitions.push(info)
  }

  // Keep only identifiers and line numbers. AST nodes and source text stay in the worker.
  const exports: ExportBinding[] = []
  const imports = new Map<string, { name: string; line: number; namespace?: boolean } | null>()
  for (const statement of root.namedChildren) {
    if (!statement) continue
    const line = statement.startPosition.row + 1
    function bind(alias?: string, name?: string, namespace = false) {
      if (alias && name && codeName.test(alias) && codeName.test(name))
        imports.set(alias, imports.has(alias) ? null : { name, line, namespace })
    }
    if (
      statement.type === 'export_statement' &&
      !statement.children.some((n) => n?.type === 'type')
    ) {
      const remote = !!statement.childForFieldName('source')
      const value =
        statement.childForFieldName('declaration')?.childForFieldName('name') ??
        statement.childForFieldName('value')
      if (
        statement.children.some((n) => n?.type === 'default') &&
        value &&
        ['identifier', 'type_identifier'].includes(value.type) &&
        codeName.test(value.text)
      )
        exports.push({ name: 'default', local: value.text, line, remote: false })
      for (const item of statement.descendantsOfType('export_specifier')) {
        if (!item || item.children.some((n) => n?.type === 'type')) continue
        const local = item.childForFieldName('name')?.text
        const name = item.childForFieldName('alias')?.text ?? local
        if (name && local && codeName.test(name) && codeName.test(local))
          exports.push({ name, local, line, remote })
      }
    }
    if (
      statement.type === 'import_from_statement' &&
      !/^\.+$/.test(statement.childForFieldName('module_name')?.text ?? '')
    ) {
      for (const item of statement.childrenForFieldName('name')) {
        if (!item) continue
        const name = item.childForFieldName('name')?.text ?? item.text
        bind(item.childForFieldName('alias')?.text ?? name, name)
      }
    }
    if (statement.type !== 'import_statement' || /^import\s+type\b/.test(statement.text)) continue
    const first = statement.firstNamedChild
    if (first?.type === 'import_clause' && first.firstNamedChild?.type === 'identifier')
      bind(first.firstNamedChild.text, 'default')
    for (const ns of statement.descendantsOfType('namespace_import'))
      bind(ns?.lastNamedChild?.text, 'default', true)
    for (const spec of statement.descendantsOfType('import_specifier')) {
      if (!spec || spec.children.some((n) => n?.type === 'type')) continue
      const name = spec.childForFieldName('name')?.text
      bind(spec.childForFieldName('alias')?.text ?? name, name)
    }
  }
  // Suppress name matches that can be hidden by simple local declarations.
  const reassigned = new Set<string>()
  const local = new Map<number, Set<string>>()
  for (const decl of root.descendantsOfType([
    'variable_declarator',
    'assignment',
    'assignment_expression',
  ])) {
    if (!decl) continue
    const id = decl.childForFieldName(decl.type === 'variable_declarator' ? 'name' : 'left')
    if (id?.type !== 'identifier') continue
    const i = owner(decl)
    if (i === null && imports.has(id.text)) reassigned.add(id.text)
    if (i === null || i < 0) continue
    const names = local.get(i) ?? new Set<string>()
    names.add(id.text)
    local.set(i, names)
  }
  // A nested declaration masks any module binding in its enclosing function.
  definitions.forEach((d, index) => {
    if (d.parent === null || d.parent < 0 || nodes[index].type === 'method_definition') return
    const id = nodes[index].childForFieldName('name')?.text
    if (!id) return
    const names = local.get(d.parent) ?? new Set<string>()
    names.add(id)
    local.set(d.parent, names)
  })
  function bodyOwner(call: Node) {
    const i = owner(call)
    if (i === null || i < 0) return
    const declaration = nodes[i]
    const body = (
      declaration.type === 'variable_declarator'
        ? declaration.childForFieldName('value')
        : declaration
    )?.childForFieldName('body')
    if (!body || call.startIndex < body.startIndex || call.endIndex > body.endIndex) return
    return i
  }
  for (const call of root.descendantsOfType(['call', 'call_expression', 'new_expression'])) {
    if (!call) continue
    const i = bodyOwner(call)
    if (i === undefined) continue
    const info = definitions[i]
    const fn = call.childForFieldName(call.type === 'new_expression' ? 'constructor' : 'function')
    if (!fn || fn.endIndex - fn.startIndex > 190) continue

    // Only an explicit constructor expression proves the receiver's declared class here.
    const object = fn.childForFieldName('object')
    const instance =
      object?.type === 'new_expression' ? object.childForFieldName('constructor') : null
    const callable =
      instance?.type === 'identifier'
        ? instance.text + '.' + fn.childForFieldName('property')?.text
        : fn.text
    const match =
      /^(?:([\p{ID_Start}_$][\p{ID_Continue}$]*)\.)?([\p{ID_Start}_$][\p{ID_Continue}$]*)$/u.exec(
        callable,
      )
    if (!match || !codeName.test(match[2])) continue
    const [, receiver, name] = match
    const site: CallSite = { name, line: fn.startPosition.row + 1 }
    if (receiver === 'this' || receiver === 'self') site.receiver = receiver
    else {
      const id = receiver ?? name
      const binding = imports.get(id)
      if (receiver && !binding) continue
      if (instance && binding?.namespace) continue
      if (binding?.namespace && !receiver) continue
      if (binding)
        site.binding = {
          name: binding.namespace ? name : binding.name,
          line: binding.line,
          ...(receiver && !binding.namespace
            ? { member: instance ? ('instance' as const) : ('static' as const) }
            : {}),
        }
      if (binding === null || reassigned.has(id)) site.shadowed = true
      for (let j: number | null = i; j !== null && j >= 0; j = definitions[j].parent) {
        if (local.get(j)?.has(id) || definitions[j].params.includes(id)) {
          site.shadowed = true
          break
        }
      }
    }
    info.calls.push(site)
  }
  // Resolve explicit decorators and unique, same-file named handlers.
  const names = new Map<string, number | null>()
  nodes.forEach((node, i) => {
    const name = node.childForFieldName('name')?.text
    if (name && definitions[i].parent === null)
      names.set(
        name,
        names.has(name) || !['function_declaration', 'variable_declarator'].includes(node.type)
          ? null
          : i,
      )
  })
  function locate(node: Node, handler?: Node | null) {
    if (handler === undefined) return bodyOwner(node)
    if (handler?.type === 'function_definition') return owners.get(handler.id)
    if (handler?.type === 'identifier') return names.get(handler.text) ?? undefined
  }
  return { definitions, locate, exports }
}
