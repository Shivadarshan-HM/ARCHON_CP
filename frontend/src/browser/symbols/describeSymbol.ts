import type { Entry } from './model'
import type { Session } from '../engine/types'

export type Excerpt = Awaited<ReturnType<Session['getSourceExcerpt']>>
const typePattern = /^[\w$.[\]|<>?, :]+$/
function simpleType(value?: string) {
  const type = value?.trim()
  return type && typePattern.test(type) && !/[<>\[\]]/.test(type.replace(/\[\]|<[^<>]*>/g, ''))
    ? type
    : undefined
}

// Read only the selected definition and its immediately attached documentation.
// Keep these derived strings out of the analysis report and portable exports.
export function describeSymbol(entry: Entry, excerpt?: Excerpt | null) {
  const lines = excerpt?.content.split(/\r?\n/) ?? []
  const offset = entry.line - (excerpt?.line_start ?? entry.line)
  const code = lines.slice(offset, offset + 1 + Math.max(0, entry.info.end - entry.line))
  const above = lines.slice(0, offset).join('\n').trimEnd()
  const comment = above.endsWith('*/') ? above.slice(above.lastIndexOf('/**')) : ''
  const docs =
    comment.startsWith('/**') && comment.indexOf('*/') === comment.length - 2
      ? comment
          .slice(3, -2)
          .split('\n')
          .map((l) => l.replace(/^\s*\*?\s?/, '').trim())
      : []
  const firstTag = docs.findIndex((l) => l.startsWith('@'))
  const summary = docs
    .slice(0, firstTag < 0 ? docs.length : firstTag)
    .join(' ')
    .trim()
  const tags = docs.map((l) => l.match(/^@param\s+(?:\{([^}]+)\}\s+)?([\w$]+)\s*(?:-\s*)?(.*)$/))
  const returns = docs
    .find((l) => /^@returns?\s/.test(l))
    ?.match(/^@returns?\s+(?:\{([^}]+)\}\s*)?(.*)$/)
  const example = docs.find((l) => l.startsWith('@example '))?.slice(9)
  const callable = ['function', 'method'].includes(entry.kind)
  const head = code.join('\n').match(/^[^({\n]*\(([^(){}]*)\)\s*([^\n{]*)/)
  const signature = head?.[1].split(',').map((s) => s.trim()) ?? []
  const params = entry.info.params.map((name) => {
    const tag = tags.find((t) => t?.[2] === name)
    const declaration = signature.find((s) => s.split(/[?:=\s]/)[0] === name)
    const typed = declaration?.match(/^[\w$]+\??\s*:\s*([^=]+)/)?.[1]
    return { name, type: simpleType(typed) ?? tag?.[1], description: tag?.[3] }
  })
  const annotation = head?.[2].match(/^(?::|->)\s*(.+?)(?:\s*=>|:\s*$|$)/)?.[1]
  const type =
    simpleType(annotation) ??
    returns?.[1] ??
    (entry.info.booleanReturn !== undefined ? 'boolean' : undefined)
  const expression =
    callable && !entry.children.length
      ? code.map((l) => l.match(/(?:^\s*|\{\s*)return\s+([^;{}\n]+)/)?.[1]?.trim()).find(Boolean)
      : undefined
  const calls = Array.from(new Set(entry.outgoing.map((c) => c.site.name + '()')))
  const purpose =
    summary ||
    (!callable
      ? entry.kind +
        ' ' +
        entry.name +
        (entry.children.length ? ' contains ' + entry.children.length + ' detected members.' : '.')
      : calls.length
        ? 'Calls ' +
          calls.slice(0, 3).join(', ') +
          (calls.length > 3 ? ' and ' + (calls.length - 3) + ' more.' : '.')
        : expression
          ? 'Returns ' + expression + '.'
          : 'No description found for this ' + entry.kind + '.')
  return { purpose, code, params, type, example, result: returns?.[2] || expression, callable }
}
