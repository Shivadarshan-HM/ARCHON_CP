import { language } from '../../../../phase1/input'
import { AnalysisError, type BrowserReport } from '../engine/types'

const format = 'archon.analysis.v1'
const reasons = [
  'size limit',
  'unavailable',
  'GitHub read failed',
  'invalid UTF-8',
  'invalid UTF-16',
  'binary',
  'syntax or complexity',
]
const endpoint = /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD) \/(?!\/)[\w./:{}-]*$/
function invalid(): never {
  throw new AnalysisError(
    'invalid-report',
    'Invalid or unsupported ARCHON session. Choose an unmodified .archon.json file.',
  )
}
function fields(value: object, keys: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const allowed = keys.split(' ')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) invalid()
}
function text(s: string, max = 512) {
  if (
    typeof s !== 'string' ||
    !s ||
    s.length > max ||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
  )
    invalid()
}
function count(n: number, max: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > max) invalid()
}
// Restrict nested fields before serialization and after JSON parsing. Session
// construction additionally checks paths, indexes, evidence and graph references.
type Payload = Pick<
  BrowserReport,
  | 'name'
  | 'commit'
  | 'partial'
  | 'listed'
  | 'eligible'
  | 'fetched'
  | 'unknown'
  | 'issues'
  | 'index'
  | 'files'
  | 'edges'
  | 'evidence'
>
function validate(r: Payload) {
  fields(r, 'name commit partial listed eligible fetched unknown issues index files edges evidence')
  text(r.name, 4300)
  if (r.commit !== undefined && (typeof r.commit !== 'string' || !/^[a-f0-9]{40}$/i.test(r.commit)))
    invalid()
  if (typeof r.partial !== 'boolean' || !Array.isArray(r.files) || !Array.isArray(r.edges))
    invalid()
  count(r.eligible, Number.MAX_SAFE_INTEGER)
  count(r.unknown, Number.MAX_SAFE_INTEGER)
  count(r.edges.length + r.unknown, Number.MAX_SAFE_INTEGER)
  if (!r.issues || typeof r.issues !== 'object' || Array.isArray(r.issues)) invalid()
  for (const [reason, n] of Object.entries(r.issues)) {
    if (!reasons.includes(reason)) invalid()
    count(n, Number.MAX_SAFE_INTEGER)
  }
  fields(r.index, 'hidden files')
  if (!Array.isArray(r.index.files)) invalid()
  for (const f of r.index.files) {
    fields(f, f.status === 'skipped' ? 'path size status reason' : 'path size status')
    text(f.path, 4096)
    if (f.path.split('/').length > 64) invalid()
    if (f.status === 'skipped' && !reasons.includes(f.reason)) invalid()
  }
  let symbols = 0
  for (const f of r.files) {
    fields(f, 'path language lineCount symbols scan')
    if (f.scan !== undefined && typeof f.scan !== 'boolean') invalid()
    text(f.path, 4096)
    if (
      !Array.isArray(f.symbols) ||
      typeof f.language !== 'string' ||
      language(f.path) !== f.language
    )
      invalid()
    count(f.lineCount, Number.MAX_SAFE_INTEGER)
    symbols += f.symbols.length
    count(symbols, Number.MAX_SAFE_INTEGER)
    for (const s of f.symbols) {
      fields(s, 'name line kind')
      text(s.name, 180)
      text(s.kind, 40)
    }
  }
  for (const edge of r.edges) {
    fields(edge, 'source target line')
    text(edge.source, 4096)
    text(edge.target, 4096)
  }
  const e = r.evidence
  fields(e, 'code codeLimited findings manifestsRead manifestsSkipped limited')
  if (!Array.isArray(e.findings) || (e.code !== undefined && !Array.isArray(e.code))) invalid()
  for (const f of e.findings) {
    fields(f, 'kind path line label basis schema owner')
    text(f.path, 4096)
    text(f.kind, 20)
    text(f.basis, 256)
    text(f.label, f.kind === 'cycle' ? Number.MAX_SAFE_INTEGER : 512)
    if ((f.kind === 'request' || f.kind === 'route') && !endpoint.test(f.label)) invalid()
    if (f.line !== undefined) count(f.line, Number.MAX_SAFE_INTEGER)
    if (f.schema !== undefined) {
      fields(f.schema, 'table tableLine columns limited')
      if (!Array.isArray(f.schema.columns)) invalid()
      for (const col of f.schema.columns) {
        fields(col, 'name type line primary reference')
        if (col.reference !== undefined) fields(col.reference, 'line target')
      }
    }
  }
  for (const file of e.code ?? []) {
    fields(file, 'path definitions exports')
    if (file.exports !== undefined) {
      if (!Array.isArray(file.exports)) invalid()
      for (const item of file.exports) fields(item, 'name local line remote')
    }
    text(file.path, 4096)
    if (!Array.isArray(file.definitions)) invalid()
    for (const d of file.definitions) {
      fields(d, 'end parent params calls exported booleanReturn staticMethod')
      if (!Array.isArray(d.calls)) invalid()
      for (const c of d.calls) {
        fields(c, 'name line binding receiver shadowed')
        if (c.binding !== undefined) fields(c.binding, 'name line member')
      }
    }
  }
}
export function portable(report: BrowserReport) {
  const {
    name,
    commit,
    partial,
    listed,
    eligible,
    fetched,
    unknown,
    issues,
    index,
    files,
    edges,
    evidence,
  } = report
  const data = {
    name,
    commit,
    partial,
    listed,
    eligible,
    fetched,
    unknown,
    issues,
    index,
    files,
    edges,
    evidence: { ...evidence },
  }
  delete data.evidence.packages
  validate(data)
  return JSON.stringify({ format, data })
}
export async function restore(file: File): Promise<BrowserReport> {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let json: string
    if (file.size > 1024 * 1024 && file.stream) {
      const reader = file.stream().getReader()
      const parts: string[] = []
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          parts.push(decoder.decode(value, { stream: true }))
        }
        parts.push(decoder.decode())
        json = parts.join('')
        parts.length = 0
      } finally {
        reader.releaseLock()
      }
    } else json = decoder.decode(await file.arrayBuffer())
    const value = JSON.parse(json)
    fields(value, 'format data')
    if (value.format !== format) invalid()
    const data: Payload = value.data
    validate(data)
    return { ...data, bytes: 0, initMs: 0, parseMs: 0, transferStart: 0 }
  } catch {
    invalid()
  }
}
