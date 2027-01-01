import { checkPath, filtered } from '../../../../phase1/input'
import { manifest, classic, example } from './manifests'
import { codeName } from './definitions'
import { identifier, sqlTypes } from './sqlalchemy'
import type { BrowserReport } from './types'
import { AnalysisError } from './types'
const categories = new Set([
  'insight',
  'tech',
  'route',
  'request',
  'model',
  'variable',
  'cycle',
  'unresolved',
])
function invalid(): never {
  throw new AnalysisError('invalid-report', 'Evidence does not match this repository.')
}
export function verifyEvidence(
  r: BrowserReport,
  lines: ReadonlyMap<string, number>,
  restored = false,
) {
  const data = r.evidence
  if (
    !data ||
    !Array.isArray(data.findings) ||
    typeof data.limited !== 'boolean' ||
    ![data.manifestsRead, data.manifestsSkipped].every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    invalid()
  if (data.packages !== undefined) {
    if (restored || !(data.packages instanceof Map)) invalid()
    for (const [i, name] of data.packages)
      if (
        !Number.isSafeInteger(i) ||
        data.findings[i]?.kind !== 'unresolved' ||
        typeof name !== 'string' ||
        !/^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/.test(name)
      )
        invalid()
  }
  if (data.codeLimited !== undefined && typeof data.codeLimited !== 'boolean') invalid()
  type Range = { start: number; end: number; parent: number | null; kind: string }
  const owners = new Map<string, Range[]>()
  if (data.code !== undefined) {
    const sources = new Map(r.files.map((file) => [file.path, file]))
    if (!Array.isArray(data.code) || data.code.length > sources.size) invalid()
    const name = (n: string) => typeof n === 'string' && codeName.test(n)
    for (const file of data.code) {
      const source = sources.get(file?.path)
      if (
        !source ||
        !Array.isArray(file.definitions) ||
        file.definitions.length !== source.symbols.length
      )
        invalid()
      if (file.exports !== undefined) {
        if (!Array.isArray(file.exports)) invalid()
        for (const item of file.exports) {
          if (
            !item ||
            !name(item.name) ||
            !name(item.local) ||
            typeof item.remote !== 'boolean' ||
            !Number.isSafeInteger(item.line) ||
            item.line < 1 ||
            item.line > source.lineCount
          )
            invalid()
        }
      }
      sources.delete(file.path)
      const ranges: Range[] = []
      owners.set(file.path, ranges)
      file.definitions.forEach((info, i) => {
        const start = source.symbols[i].line
        if (
          !info ||
          !Number.isSafeInteger(info.end) ||
          info.end < start ||
          info.end > source.lineCount ||
          typeof info.exported !== 'boolean' ||
          (info.staticMethod !== undefined &&
            (typeof info.staticMethod !== 'boolean' ||
              source.symbols[i].kind !== 'method_definition')) ||
          (info.booleanReturn !== undefined && typeof info.booleanReturn !== 'boolean') ||
          !Array.isArray(info.params) ||
          !info.params.every(name) ||
          !Array.isArray(info.calls)
        )
          invalid()
        const parent = info.parent
        if (parent !== null) {
          if (!Number.isSafeInteger(parent) || parent < -1 || parent >= i) invalid()
          if (
            parent >= 0 &&
            (source.symbols[parent].line > start || file.definitions[parent].end < info.end)
          )
            invalid()
        }
        ranges.push({ start, end: info.end, parent: info.parent, kind: source.symbols[i].kind })
        for (const site of info.calls) {
          if (
            !site ||
            !name(site.name) ||
            !Number.isSafeInteger(site.line) ||
            site.line < start ||
            site.line > info.end
          )
            invalid()
          if (site.shadowed !== undefined && typeof site.shadowed !== 'boolean') invalid()
          if (site.receiver !== undefined && site.receiver !== 'this' && site.receiver !== 'self')
            invalid()
          if (
            site.binding !== undefined &&
            (!site.binding ||
              site.receiver ||
              !name(site.binding.name) ||
              (site.binding.member !== undefined &&
                !['static', 'instance'].includes(site.binding.member)) ||
              !Number.isSafeInteger(site.binding.line) ||
              site.binding.line < 1 ||
              site.binding.line > source.lineCount)
          )
            invalid()
        }
      })
    }
  }
  const visible = new Map(r.index.files.map((f) => [f.path, f.status]))
  const count = data.manifestsRead + data.manifestsSkipped
  if (
    r.index.files.filter((f) => manifest.test(f.path)).length !== count &&
    !(restored && r.index.files.filter((f) => classic.test(f.path)).length === count)
  )
    invalid()
  let unknown = 0
  for (const f of data.findings) {
    if (
      !categories.has(f.kind) ||
      typeof f.label !== 'string' ||
      !f.label ||
      typeof f.basis !== 'string' ||
      !f.basis
    )
      invalid()
    if (
      f.line !== undefined &&
      (!Number.isSafeInteger(f.line) ||
        f.line < 1 ||
        (lines.has(f.path) && f.line > lines.get(f.path)!))
    )
      invalid()
    if (f.owner !== undefined) {
      const range = owners.get(f.path)?.[f.owner]
      if (
        !Number.isSafeInteger(f.owner) ||
        !range ||
        !f.line ||
        (f.kind === 'route'
          ? range.parent !== null &&
            !(
              range.parent >= 0 &&
              owners.get(f.path)?.[range.parent]?.parent === null &&
              owners.get(f.path)?.[range.parent]?.kind === 'class_declaration' &&
              range.kind === 'method_definition'
            )
          : !['request', 'variable'].includes(f.kind) || f.line < range.start || f.line > range.end)
      )
        invalid()
    }
    // Reject unexpected data at the worker boundary. Never accept a value as a label or explanation.
    if (
      f.kind === 'variable' &&
      (!/^[A-Z_][A-Z0-9_]{0,99}$/.test(f.label) ||
        (![
          'Example key only',
          'Environment reference',
          'Required lookup',
          'Fallback supplied',
        ].includes(f.basis) &&
          !/^(?:os\.getenv|os\.environ(?:\.get)?|process\.env|import\.meta\.env) reference(?: \(fallback supplied\))?$/.test(
            f.basis,
          )))
    )
      invalid()
    if (f.schema !== undefined) {
      const schema = f.schema
      const validLine = (n: number) =>
        Number.isSafeInteger(n) && n >= (f.line ?? 1) && n <= (lines.get(f.path) ?? 0)
      if (
        f.kind !== 'model' ||
        !schema ||
        typeof schema.table !== 'string' ||
        !identifier.test(schema.table) ||
        !validLine(schema.tableLine) ||
        typeof schema.limited !== 'boolean' ||
        !Array.isArray(schema.columns)
      )
        invalid()
      for (const c of schema.columns) {
        if (
          !c ||
          !validLine(c.line) ||
          typeof c.name !== 'string' ||
          !identifier.test(c.name) ||
          typeof c.primary !== 'boolean' ||
          (c.type !== undefined && !sqlTypes.has(c.type))
        )
          invalid()
        if (c.reference !== undefined) {
          const ref = c.reference
          if (!ref || !validLine(ref.line) || ref.line < c.line) invalid()
          if (
            ref.target !== null &&
            (typeof ref.target !== 'string' ||
              ref.target.split('.').length !== 2 ||
              !ref.target.split('.').every((p) => identifier.test(p)))
          )
            invalid()
        }
      }
    }
    if (f.kind === 'unresolved') unknown++
    if (f.kind === 'variable' && f.basis === 'Example key only') {
      if (
        !f.line ||
        typeof f.path !== 'string' ||
        !example.test(f.path) ||
        filtered(f.path.split('/').slice(0, -1).join('/')) ||
        f.owner !== undefined
      )
        invalid()
      try {
        checkPath(f.path)
      } catch {
        invalid()
      }
    } else if (
      (f.kind === 'tech' || f.kind === 'insight') &&
      manifest.test(f.path) &&
      visible.has(f.path)
    ) {
      if (f.owner !== undefined) invalid()
    } else if (visible.get(f.path) !== 'parsed' || (f.kind !== 'tech' && !f.line)) invalid()
  }
  if (unknown > r.unknown || (!data.limited && unknown !== r.unknown)) invalid()
  return data
}
