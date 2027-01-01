import { checkPath, filtered, language, type Entry } from '../../../../phase1/input'
import { AnalysisError, type BrowserReport, type FileRecord, type RepositoryIndex } from './types'

// Entry readers close over ZIP buffers, file handles or remote requests. Only send metadata.
export function createIndex(entries: Entry[], skipped: Map<string, string>): RepositoryIndex {
  const files: FileRecord[] = []
  for (const { path, size } of entries) {
    if (filtered(path)) continue
    const reason = skipped.get(path)
    if (reason) files.push({ path, size, status: 'skipped', reason })
    else files.push({ path, size, status: language(path) ? 'parsed' : 'unsupported' })
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files, hidden: entries.length - files.length }
}
function invalid(): never {
  throw new AnalysisError('invalid-report', 'File index and coverage do not agree.')
}
export function validateIndex(
  r: BrowserReport,
  paths: ReadonlyMap<string, unknown>,
  restored = false,
) {
  const index = r.index
  if (
    !index ||
    !Array.isArray(index.files) ||
    !Number.isSafeInteger(index.hidden) ||
    index.hidden < 0 ||
    index.files.length + index.hidden !== r.listed
  )
    invalid()
  const seen = new Set<string>(),
    issues = new Map<string, number>()
  let eligible = 0,
    matched = 0
  for (const item of index.files) {
    const { path, size, status } = item
    try {
      checkPath(path)
    } catch {
      invalid()
    }
    if (filtered(path) || seen.has(path) || !Number.isSafeInteger(size) || size < 0) invalid()
    seen.add(path)
    // Existing portable sessions can predate the expanded list of source extensions.
    if (restored && status === 'unsupported' && !paths.has(path)) continue
    if (!language(path)) {
      if (status !== 'unsupported') invalid()
      continue
    }
    eligible++
    if (paths.has(path)) {
      if (status !== 'parsed') invalid()
      matched++
    } else {
      if (status !== 'skipped' || !item.reason || !Object.hasOwn(r.issues, item.reason)) invalid()
      issues.set(item.reason, (issues.get(item.reason) ?? 0) + 1)
    }
  }
  if (
    eligible !== r.eligible ||
    matched !== paths.size ||
    Object.entries(r.issues).some(([k, n]) => issues.get(k) !== n)
  )
    invalid()
  return index
}
// Materialize only the requested directory.
export function children(index: RepositoryIndex, prefix: string) {
  const folders = new Map<string, number>(),
    files: FileRecord[] = []
  for (const file of index.files) {
    if (!file.path.startsWith(prefix)) continue
    const slash = file.path.indexOf('/', prefix.length)
    if (slash === -1) files.push(file)
    else {
      const path = file.path.slice(0, slash + 1)
      folders.set(path, (folders.get(path) ?? 0) + 1)
    }
  }
  return [
    ...Array.from(folders, ([path, count]) => ({ path, count, status: 'folder' as const })),
    ...files,
  ]
}
