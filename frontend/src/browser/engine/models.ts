import { fieldKey, type DataFacts } from './dataFacts'
import { identifier } from './sqlalchemy'
import type { Finding, TableInfo } from './types'
const types = new Map(
  Object.entries({
    int: 'Integer',
    integer: 'Integer',
    number: 'Numeric',
    bigint: 'BigInteger',
    serial: 'Integer',
    smallint: 'SmallInteger',
    string: 'String',
    char: 'CHAR',
    varchar: 'VARCHAR',
    text: 'Text',
    bool: 'Boolean',
    boolean: 'Boolean',
    uuid: 'UUID',
    json: 'JSON',
    jsonb: 'JSON',
    decimal: 'Numeric',
    numeric: 'Numeric',
    float: 'Float',
    real: 'Float',
    double: 'Float',
    date: 'Date',
    datetime: 'DateTime',
    timestamp: 'DateTime',
    time: 'Time',
  }),
)

// Extract only declaration identifiers, known scalar types and explicit key references.
export function modelReader(
  path: string,
  lang: string,
  add: (f: Finding) => void,
  facts?: DataFacts,
) {
  let schema: TableInfo | undefined,
    mode = '',
    depth = 0,
    opened = false,
    pending = '',
    pendingLine = 0,
    primary = false
  let part = ''
  const relations = new Map<string, { target: string; line: number }>()
  const start = (key: string, table: string, line: number) => {
    if (!identifier.test(table)) return
    relations.clear()
    mode = key
    depth = 0
    opened = false
    pending = ''
    primary = false
    schema = { table, tableLine: line, columns: [], limited: false }
    add({ kind: 'model', label: table, line, path, basis: key + ' declaration', schema })
  }
  function column(name: string, type: string, line: number, pk: boolean, target?: string) {
    if (!schema || !identifier.test(name)) return

    if (facts) {
      const flags: string[] = []
      if (mode === 'Prisma') {
        if (/\b\w+\s+\w+\?/.test(part)) flags.push('Optional')
        else if (/\b\w+\s+\w+\[\]/.test(part)) flags.push('List')
        else flags.push('Required')
      }
      if (/\bNOT\s+NULL\b|\bnullable\s*=\s*False|\brequired\s*:\s*true/i.test(part))
        flags.push('Required')
      if (/\bnullable\s*=\s*True|\bnull\s*=\s*True/i.test(part)) flags.push('Optional')
      if (/@unique\b|\bUNIQUE\b(?!\s*[:=])|\bunique\s*[:=]\s*true/i.test(part)) flags.push('Unique')
      if (/@default\s*\(\s*now\(\)/i.test(part)) flags.push('Default now()')
      else if (/@default\b|\bDEFAULT\b/i.test(part)) flags.push('Default')
      if (/\bON DELETE CASCADE\b|onDelete:\s*Cascade/i.test(part)) flags.push('Cascade delete')
      if (flags.length || mode === 'Prisma')
        facts.fields.set(fieldKey(path, line, name), {
          flags,
          type: mode === 'Prisma' ? type : undefined,
        })
    }

    const scalar = types.get(type.toLowerCase().replace(/field$/, ''))
    schema.columns.push({
      name,
      line,
      primary: pk,
      ...(scalar ? { type: scalar } : {}),
      ...(target ? { reference: { line, target } } : {}),
    })
  }
  return (code: string, line: number) => {
    if (!code.trim()) return
    let s = code.trim()
    part = s
    if (mode === 'Django' && !/^\s/.test(code)) {
      schema = undefined
      mode = ''
    }
    if (!schema) {
      let m: RegExpExecArray | null
      if (lang === 'sql' && (m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s*/i.exec(s))) {
        start('SQL', m[1], line)
        s = s.slice(m[0].length)
      } else if (/\.prisma$/i.test(path) && (m = /^model\s+(\w+)\s*\{/.exec(s)))
        start('Prisma', m[1], line)
      else if (lang === 'python' && (m = /^class\s+(\w+)\s*\(\s*models\.Model\s*\)\s*:/.exec(s)))
        start('Django', m[1], line)
      else if (
        /^(javascript|typescript|tsx)$/.test(lang) &&
        (m =
          /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:new\s+(?:mongoose\.)?Schema\s*\(|sequelize\.define\s*\()/.exec(
            s,
          ))
      )
        start(m[0].includes('sequelize') ? 'Sequelize' : 'Mongoose', m[1], line)
      else if ((lang === 'java' || lang === 'typescript') && /^@Entity\b/.test(s)) {
        pending = lang === 'java' ? 'JPA' : 'TypeORM'
        pendingLine = line
      } else if (lang === 'c_sharp' && /^\[Table\b/.test(s)) {
        pending = 'Entity Framework'
        pendingLine = line
      }
      if (pending && line - pendingLine <= 5 && (m = /\bclass\s+(\w+)/.exec(s)))
        start(pending, m[1], line)
      if (!schema) return
    }
    if (mode === 'Django') {
      const f = /^(\w+)\s*=\s*models\.(\w+)\s*\(/.exec(s)
      if (f) column(f[1], f[2], line, /\bprimary_key\s*=\s*True/.test(s))
      return
    }
    if (mode === 'SQL') {
      let fragment = ''
      const flush = () => {
        part = fragment.trim()
        fragment = ''
        const f = /^(\w+)\s+(\w+)/.exec(part)
        if (!f || /^(PRIMARY|CONSTRAINT|FOREIGN|CHECK|UNIQUE|KEY|INDEX)$/i.test(f[1])) return
        const ref = /\bREFERENCES\s+([A-Za-z_]\w{0,127})\s*\(\s*([A-Za-z_]\w{0,127})\s*\)/i.exec(
          part,
        )
        column(
          f[1],
          f[2],
          line,
          /\bPRIMARY\s+KEY\b/i.test(part),
          ref ? ref[1] + '.' + ref[2] : undefined,
        )
      }
      for (const c of s) {
        if (c === '(') {
          if (depth) fragment += c
          depth++
          opened = true
        } else if (c === ')') {
          if (depth === 1) {
            flush()
            schema = undefined
            break
          }
          fragment += c
          depth--
        } else if (depth === 1 && c === ',') flush()
        else if (depth > 0) fragment += c
      }
      if (fragment) flush()
      return
    }
    const braces = s.match(/[{}]/g) ?? []
    for (const b of braces) {
      depth += b === '{' ? 1 : -1
      opened = true
    }
    if (opened) {
      let f: RegExpExecArray | null
      if (mode === 'Prisma' && line !== schema.tableLine && (f = /^(\w+)\s+(\w+)/.exec(s))) {
        column(f[1], f[2], line, /@id\b/.test(s))
        const relation =
          /@relation\s*\([^)]*?\bfields\s*:\s*\[\s*(\w+)\s*\]\s*,\s*references\s*:\s*\[\s*(\w+)\s*\]/.exec(
            s,
          )
        if (relation && identifier.test(f[2]) && identifier.test(relation[2]))
          relations.set(relation[1], { target: f[2] + '.' + relation[2], line })
      }
      if (mode === 'Prisma' && depth <= 0) {
        for (const c of schema.columns) {
          const ref = relations.get(c.name)
          if (ref) c.reference = { target: ref.target, line: Math.max(c.line, ref.line) }
        }
      }
      if (mode === 'Entity Framework' && (f = /public\s+(\w+)\??\s+(\w+)\s*\{\s*get\b/.exec(s)))
        column(f[2], f[1], line, primary || /\[Key\]/.test(s))
      if (mode === 'JPA' && (f = /\b(?:private|protected|public)\s+(\w+)\s+(\w+)\s*;/.exec(s)))
        column(f[2], f[1], line, primary || /@Id\b/.test(s))
      if (mode === 'TypeORM' && (f = /(?:^|\s)(\w+)[!?]?\s*:\s*(\w+)\s*;/.exec(s)))
        column(f[1], f[2], line, primary || /@Primary/.test(s))
      if (mode === 'Sequelize' || mode === 'Mongoose') {
        for (const m of s.matchAll(
          /(?:^|[{,])\s*(\w+)\s*:\s*(?:\{\s*type\s*:\s*)?(?:DataTypes\.)?(\w+)/g,
        ))
          if (!['type', 'required', 'default', 'unique', 'primaryKey', 'ref'].includes(m[1]))
            column(m[1], m[2], line, /\bprimaryKey\s*:\s*true/.test(s) && !s.includes('},'))
      }
      primary = /^(?:@Id|\[Key\]|@Primary\w*\([^)]*\))$/.test(s)
      if (depth <= 0) schema = undefined
    }
  }
}
