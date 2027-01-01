import type { Mounts } from './mounts'
import type { SyntaxNode as Node } from '../../../../phase1/analysis'
import { readTable } from './sqlalchemy'
import { bindings } from './bindings'
import type { Finding } from './types'

const route = /^([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|options|head)$/
function literal(node: Node | null | undefined) {
  if (node?.type !== 'string' || node.endIndex - node.startIndex > 200) return
  return /^(['"])([^'"\\\r\n]*)\1$/.exec(node.text)?.[2]
}
function endpoint(node: Node | null | undefined) {
  const value = literal(node)
  // Ignore query strings, hosts, credentials and computed paths.
  return value && /^\/(?!\/)[\w./:{}-]*$/.test(value) ? value : undefined
}
const variable = /^[A-Z_][A-Z0-9_]{0,99}$/

// Match direct declarations in source order. Do not infer a server/client connection.
export function inspectSyntax(
  path: string,
  lang: string,
  root: Node,
  emit: (row: Finding) => void,
  onImport: (node: Node, spec?: string) => void,
  mounts: Mounts,
  locate?: (node: Node, handler?: Node | null) => number | undefined,
) {
  const shadowed = bindings(root)
  const py = lang === 'python'
  const add = (
    kind: Finding['kind'],
    label: string,
    node: Node,
    basis: string,
    handler?: Node | null,
  ) => {
    const owner = locate?.(node, handler)
    emit({
      path,
      kind,
      label,
      line: node.startPosition.row + 1,
      basis,
      ...(owner === undefined ? {} : { owner }),
    })
  }
  const factories = new Map<string, string>(),
    apps = new Map<string, string>(),
    bases = new Set<string>()
  const sql = new Map<string, string>()
  let os = false
  for (const statement of root.namedChildren) {
    if (!statement) continue
    if (!py && statement.type === 'import_statement') {
      const local = statement.firstNamedChild?.firstNamedChild
      if (local?.type === 'identifier')
        mounts.imported(path, local.text, statement.startPosition.row + 1)
    }
    if (
      !py &&
      statement.type === 'export_statement' &&
      statement.endIndex - statement.startIndex < 256
    ) {
      const id = /^export\s+default\s+([\w$]+)\s*;?$/.exec(statement.text)?.[1]
      if (id) mounts.exported(path, id)
    }
    if (py && statement.type === 'import_from_statement') {
      const module = statement.childForFieldName('module_name')?.text
      for (const item of statement.childrenForFieldName('name')) {
        if (!item) continue
        const name = item.childForFieldName('name')?.text ?? item.text
        const binding = item.childForFieldName('alias')?.text ?? name
        factories.delete(binding)
        bases.delete(binding)
        if (module === 'sqlalchemy' || module === 'sqlalchemy.orm') sql.set(binding, name)
        else sql.delete(binding)
        if (module === 'flask' && (name === 'Flask' || name === 'Blueprint'))
          factories.set(binding, 'Flask')
        if (module === 'fastapi' && (name === 'FastAPI' || name === 'APIRouter'))
          factories.set(binding, name === 'FastAPI' ? 'FastAPI' : 'FastAPI router')
        if (module === 'sqlalchemy.orm' && name === 'declarative_base')
          factories.set(binding, 'SQLAlchemy')
      }
    }
    if (py && statement.type === 'import_statement' && statement.text === 'import os') os = true
    if (
      !py &&
      statement.type === 'import_statement' &&
      literal(statement.childForFieldName('source')) === 'express'
    ) {
      const id = statement.firstNamedChild?.firstNamedChild
      if (id?.type === 'identifier' && !/^import\s+type\b/.test(statement.text))
        factories.set(id.text, 'Express')
      if (!/^import\s+type\b/.test(statement.text))
        for (const spec of statement.descendantsOfType('import_specifier')) {
          if (
            spec?.childForFieldName('name')?.text === 'Router' &&
            !spec.children.some((n) => n?.type === 'type')
          )
            factories.set(spec.childForFieldName('alias')?.text ?? 'Router', 'Express router')
        }
    }
    // An exported app declaration has one extra AST layer. Re-exports and
    // default expressions do not declare an app binding here.
    const declaration =
      !py && statement.type === 'export_statement'
        ? statement.childForFieldName('declaration')
        : statement
    const expr = declaration?.firstNamedChild
    if (
      expr &&
      (expr.type === 'assignment' ||
        expr.type === 'variable_declarator' ||
        expr.type === 'assignment_expression')
    ) {
      const name = expr.childForFieldName(
        py ? 'left' : expr.type === 'variable_declarator' ? 'name' : 'left',
      )
      const value = expr.childForFieldName(expr.type === 'variable_declarator' ? 'value' : 'right')
      if (name?.type === 'identifier') {
        const key = name.text
        apps.delete(key)
        bases.delete(key)
        const fn = value?.childForFieldName('function')
        let factory = fn?.type === 'identifier' ? factories.get(fn.text) : undefined
        if (
          !py &&
          fn?.type === 'member_expression' &&
          fn.childForFieldName('property')?.text === 'Router'
        ) {
          const base = fn.childForFieldName('object')
          if (base?.type === 'identifier' && factories.get(base.text) === 'Express')
            factory = 'Express router'
        }
        if (factory === 'FastAPI router') {
          const prefix = value
            ?.childForFieldName('arguments')
            ?.namedChildren.find((n) => n?.childForFieldName('name')?.text === 'prefix')
          const literalPrefix = endpoint(prefix?.childForFieldName('value'))
          if (literalPrefix) mounts.prefix(path, key, literalPrefix)
        }
        if (factory === 'SQLAlchemy') bases.add(key)
        else if (factory) apps.set(key, factory)
        sql.delete(key)
        factories.delete(key)
        if (
          !py &&
          fn?.type === 'identifier' &&
          fn.text === 'require' &&
          value &&
          !shadowed(value, 'require')
        ) {
          const args = value.childForFieldName('arguments')
          if (args?.namedChildCount === 1 && literal(args.firstNamedChild) === 'express')
            factories.set(key, 'Express')
        }
        if (key === 'os') os = false
      }
    }
    if (py && (statement.type === 'class_definition' || statement.type === 'function_definition')) {
      const defined = statement.childForFieldName('name')
      if (defined) {
        sql.delete(defined.text)
        factories.delete(defined.text)
        bases.delete(defined.text)
      }
    }
    if (py && statement.type === 'class_definition') {
      const base = statement.childForFieldName('superclasses')?.firstNamedChild
      const body = statement.childForFieldName('body')
      const name = statement.childForFieldName('name')
      if (name && base && sql.get(base.text) === 'DeclarativeBase') bases.add(name.text)
      if (
        name &&
        base &&
        bases.has(base.text) &&
        body?.namedChildren.some((n) => {
          const assignment = n?.firstNamedChild
          return (
            assignment?.type === 'assignment' &&
            assignment.childForFieldName('left')?.text === '__tablename__' &&
            !!literal(assignment.childForFieldName('right'))
          )
        })
      ) {
        const schema = body ? readTable(body, sql, literal) : undefined
        emit({
          kind: 'model',
          path,
          label: name.text,
          line: statement.startPosition.row + 1,
          basis: 'SQLAlchemy declarative base and table name',
          schema,
        })
      }
    }
    if (
      statement.type === 'expression_statement' &&
      expr?.type === (py ? 'call' : 'call_expression')
    ) {
      const mount = /^([\w$]+)\.(use|include_router)$/.exec(
        expr.childForFieldName('function')?.text ?? '',
      )
      if (mount && apps.has(mount[1]) && mount[2] === (py ? 'include_router' : 'use')) {
        const params = expr.childForFieldName('arguments')?.namedChildren ?? []
        const child = py ? params[0] : params.at(-1)
        const option = py
          ? params.find((n) => n?.childForFieldName('name')?.text === 'prefix')
          : params[0]
        const prefix =
          py && !option ? '' : endpoint(py ? option?.childForFieldName('value') : option)
        if (child?.type === 'identifier' && prefix !== undefined)
          mounts.use(path, mount[1], child.text, prefix)
      }
    }
    // Express app.route('/path').get(fn).post(fn) shares one literal path.
    if (!py && statement.type === 'expression_statement' && expr?.type === 'call_expression') {
      const chain: { method: string; node: Node; handler: Node }[] = []
      let part: Node | null = expr
      while (part?.type === 'call_expression') {
        const fn: Node | null = part.childForFieldName('function')
        if (fn?.type !== 'member_expression') break
        const method = fn.childForFieldName('property')?.text
        const parent: Node | null = fn.childForFieldName('object')
        const args =
          part
            .childForFieldName('arguments')
            ?.namedChildren.filter((x): x is Node => !!x && x.type !== 'comment') ?? []
        if (method === 'route' && parent?.type === 'identifier' && args.length === 1) {
          const framework = apps.get(parent.text)
          const url = endpoint(args[0])
          if (url && framework?.startsWith('Express'))
            for (const item of chain.reverse()) {
              const finding: Finding = {
                kind: 'route',
                path,
                line: item.node.startPosition.row + 1,
                label: item.method.toUpperCase() + ' ' + url,
                basis: framework + ' chained route',
              }
              const owner = locate?.(item.node, item.handler)
              if (owner !== undefined) finding.owner = owner
              mounts.record(path, parent.text, finding)
              emit(finding)
            }
          break
        }
        const handler = args.at(-1)
        if (
          !method ||
          !/^(get|post|put|patch|delete|options|head)$/.test(method) ||
          !handler ||
          !['identifier', 'function_expression', 'arrow_function', 'member_expression'].includes(
            handler.type,
          )
        )
          break
        chain.push({ method, node: fn.childForFieldName('property')!, handler })
        part = parent
      }
    }
    const calls =
      py &&
      statement.type === 'decorated_definition' &&
      statement.childForFieldName('definition')?.type === 'function_definition'
        ? statement.namedChildren
            .filter((n) => n?.type === 'decorator')
            .map((n) => n?.firstNamedChild)
        : !py && statement.type === 'expression_statement'
          ? [expr]
          : []
    for (const call of calls) {
      if (!call || call.type !== (py ? 'call' : 'call_expression')) continue
      const callee = call.childForFieldName('function')?.text ?? ''
      const flask = py && /^([A-Za-z_]\w*)\.(route|api_route)$/.exec(callee)
      const match = route.exec(callee)
      const args = call.childForFieldName('arguments')
      const url = endpoint(args?.firstNamedChild)
      const registration = flask ? apps.get(flask[1]) : undefined
      if (
        flask &&
        url &&
        registration &&
        (flask[2] === 'route' ? registration === 'Flask' : registration.startsWith('FastAPI')) &&
        args
      ) {
        const options = args.namedChildren.slice(1)
        if (!options.every((n) => n?.type === 'keyword_argument')) continue
        const methods = options
          .find((n) => n?.childForFieldName('name')?.text === 'methods')
          ?.childForFieldName('value')
        const verbs = methods
          ? methods.type === 'list'
            ? methods.namedChildren.map(literal)
            : []
          : ['GET']
        for (const verb of new Set(verbs)) {
          if (verb && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(verb)) {
            const finding: Finding = {
              kind: 'route',
              path,
              label: verb + ' ' + url,
              line: call.startPosition.row + 1,
              basis: registration + ' registration',
            }
            const owner = locate?.(call, statement.childForFieldName('definition'))
            if (owner !== undefined) finding.owner = owner
            mounts.record(path, flask[1], finding)
            emit(finding)
          }
        }
        continue
      }
      if (
        !match ||
        !url ||
        (!py &&
          !args?.namedChildren
            .slice(1)
            .some(
              (n) =>
                n &&
                [
                  'identifier',
                  'arrow_function',
                  'function_expression',
                  'member_expression',
                  'call_expression',
                ].includes(n.type),
            ))
      )
        continue
      const framework = apps.get(match[1])
      if (framework) {
        const params = args?.namedChildren.filter((n) => n && n.type !== 'comment') ?? []
        const handler = py ? statement.childForFieldName('definition') : (params.at(-1) ?? null)
        const owner = locate?.(call, handler)
        const line = call.startPosition.row + 1
        const finding: Finding = {
          path,
          line,
          kind: 'route',
          label: match[2].toUpperCase() + ' ' + url,
          basis: framework + ' registration',
          ...(owner === undefined ? {} : { owner }),
        }
        mounts.record(path, match[1], finding)
        emit(finding)
        if (!py)
          for (const middleware of params.slice(1, -1)) {
            if (middleware?.type === 'identifier' && middleware.text.length < 160)
              emit({
                path,
                line,
                kind: 'insight',
                label: 'Middleware candidate ' + middleware.text,
                basis: match[2].toUpperCase() + ' ' + url + ' registration argument',
              })
          }
        if (framework.startsWith('FastAPI')) {
          const response = params
            .find((n) => n?.childForFieldName('name')?.text === 'response_model')
            ?.childForFieldName('value')
          if (response?.type === 'identifier' && response.text.length < 160)
            emit({
              path,
              line,
              kind: 'insight',
              label: 'Response model ' + response.text,
              basis: 'Explicit response_model',
            })
          for (const param of handler?.childForFieldName('parameters')?.namedChildren ?? []) {
            const type = param?.childForFieldName('type')?.text
            if (type && /^[A-Z]\w{0,127}$/.test(type))
              emit({
                path,
                line,
                kind: 'insight',
                label: 'Request type candidate ' + type,
                basis: 'Typed FastAPI handler parameter',
              })
          }
        }
      }
    }
  }
  const calls = root.descendantsOfType(py ? 'call' : 'call_expression')
  for (const call of calls) {
    if (!call) continue
    const fn = call.childForFieldName('function')
    if (!fn || fn.endIndex - fn.startIndex > 20) continue
    const name = fn.text
    const args =
      call
        .childForFieldName('arguments')
        ?.namedChildren.filter((n): n is Node => !!n && n.type !== 'comment') ?? []
    if (py && os && !shadowed(call, 'os') && (name === 'os.getenv' || name === 'os.environ.get')) {
      const key = literal(args[0])
      if (key && variable.test(key))
        add(
          'variable',
          key,
          call,
          name +
            ' reference' +
            (args.length === 2 &&
            args[1].type !== 'list_splat' &&
            args[1].type !== 'dictionary_splat'
              ? ' (fallback supplied)'
              : ''),
        )
    }
    if (!py && name === 'fetch' && !shadowed(call, 'fetch')) {
      const url = endpoint(args[0])
      const method =
        args.length === 1 ? 'GET' : args.length === 2 ? explicitMethod(args[1]) : undefined
      if (url && method)
        add(
          'request',
          method + ' ' + url,
          call,
          args.length === 1 ? 'Single-argument fetch call' : 'Explicit fetch method',
        )
    }
    if (
      !py &&
      (fn.type === 'import' ||
        (fn.type === 'identifier' && name === 'require' && !shadowed(call, 'require')))
    ) {
      const arg = args[0]
      const spec =
        args.length !== 1
          ? undefined
          : arg.type === 'template_string' && arg.endIndex - arg.startIndex <= 514
            ? /^\x60([a-zA-Z0-9_@./-]+)\x60$/.exec(arg.text)?.[1]
            : literal(arg)
      onImport(call, spec)
    }
  }
  for (const n of root.descendantsOfType(
    py ? ['subscript'] : ['member_expression', 'subscript_expression'],
  )) {
    if (!n) continue
    const object = n.childForFieldName(py ? 'value' : 'object')
    if (!object || object.endIndex - object.startIndex > 15) continue
    const accessor = object.text
    if (
      py
        ? accessor !== 'os.environ' || !os || shadowed(n, 'os')
        : accessor !== 'import.meta.env' && (accessor !== 'process.env' || shadowed(n, 'process'))
    )
      continue
    const parent = n.parent
    if (
      (parent &&
        [
          'assignment',
          'assignment_expression',
          'augmented_assignment',
          'augmented_assignment_expression',
        ].includes(parent.type) &&
        parent.childForFieldName('left')?.id === n.id) ||
      parent?.type === 'delete_statement' ||
      parent?.type === 'update_expression' ||
      parent?.childForFieldName('operator')?.type === 'delete'
    )
      continue
    const key =
      n.type === 'member_expression'
        ? n.childForFieldName('property')?.text
        : literal(n.childForFieldName(py ? 'subscript' : 'index'))
    if (key && variable.test(key)) {
      const fallback =
        !py &&
        parent?.type === 'binary_expression' &&
        parent.childForFieldName('left')?.id === n.id &&
        ['||', '??'].includes(parent.childForFieldName('operator')?.text ?? '')
      add('variable', key, n, accessor + ' reference' + (fallback ? ' (fallback supplied)' : ''))
    }
  }
}

// A spread, computed property or duplicate key could change the request verb.
function explicitMethod(options: Node) {
  if (options.type !== 'object') return
  let method: string | undefined
  for (const item of options.namedChildren) {
    if (!item || item.type === 'comment') continue
    if (item.type !== 'pair') return
    const key = item.childForFieldName('key')
    const field = key?.type === 'property_identifier' ? key.text : literal(key)
    if (!field || field.includes('\\') || field === '__proto__') return
    if (field !== 'method') continue
    if (method) return
    method = literal(item.childForFieldName('value'))?.toUpperCase()
    if (!method || !/^(GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD)$/.test(method)) return
  }
  return method
}
