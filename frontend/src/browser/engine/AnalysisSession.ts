import { portable } from '../exports/portable'
import { verifyEvidence } from './verifyEvidence'
import { validateIndex } from './repositoryIndex'
import type { BrowserReport as Report } from './types'
import type { SourceFileAnalysis, DependencyEdge, SourceSymbol } from '../../types/api'
import {
  AnalysisError,
  type AnalysisEngine,
  type BrowserSnapshot,
  type Input,
  type Selection,
  type Session,
} from './types'

import { languageNames as names } from '../../../../phase1/input'
const kinds: Record<string, SourceSymbol['kind']> = {
  class_definition: 'class',
  class_declaration: 'class',
  method_definition: 'method',
  interface_declaration: 'interface',
  function_definition: 'function',
  function_declaration: 'function',
  variable_declarator: 'function',
}
const validLine = (n: number) => Number.isSafeInteger(n) && n > 0
function invalid(): never {
  throw new AnalysisError('invalid-report', 'The worker returned inconsistent repository evidence.')
}

function adapt(r: Report, origin: BrowserSnapshot['repository']['origin']): BrowserSnapshot {
  if (
    !Array.isArray(r.files) ||
    !Array.isArray(r.edges) ||
    typeof r.name !== 'string' ||
    ![r.listed, r.eligible, r.fetched, r.unknown].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    r.listed < r.eligible ||
    r.eligible < r.fetched ||
    r.fetched < r.files.length
  )
    invalid()
  const paths = new Map<string, SourceFileAnalysis>()
  const dirs = new Set<string>()
  const lines = new Map<string, number>()
  const files = r.files.map((f) => {
    if (!f.path || paths.has(f.path) || !Object.hasOwn(names, f.language)) invalid()
    if (!validLine(f.lineCount)) invalid()
    lines.set(f.path, f.lineCount)
    const parts = f.path.split('/')
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
    const language = names[f.language]
    const symbols = f.symbols.map((s) => {
      if (!validLine(s.line) || s.line > f.lineCount || !s.name || !Object.hasOwn(kinds, s.kind))
        invalid()
      return { name: s.name, kind: kinds[s.kind], line: s.line, signature: null, parent: null }
    })
    paths.set(f.path, {
      path: f.path,
      language,
      symbols,
      imports: [],
      important: false,
      parser: f.scan ? 'text' : 'tree-sitter',
      summary: language + ' · ' + symbols.length + ' named definitions',
      parse_status:
        f.scan || !['javascript', 'tsx', 'typescript', 'python'].includes(f.language)
          ? 'partial'
          : 'complete',
    })
    return { path: f.path, language, category: 'source' as const }
  })
  const edges: DependencyEdge[] = r.edges.map(({ source, target, line }) => {
    const file = paths.get(source)
    if (!file || !paths.has(target) || !validLine(line) || line > lines.get(source)!) invalid()
    file.imports.push({ name: target, kind: 'internal', target, line })
    return {
      source,
      target,
      line,
      relation: 'imports',
      kind: 'internal',
      resolution_status: 'resolved',
      evidence: source + ':' + line,
      analysis_method: 'static path resolution',
    }
  })
  const parsed = files.length
  const textScans = r.files.reduce((n, f) => n + Number(!!f.scan), 0)
  return {
    setupDocs: origin === 'portable' ? undefined : r.setupDocs,
    review: origin === 'portable' ? undefined : r.review,
    setup: origin === 'portable' ? undefined : r.setup,
    dataFacts: origin === "portable" ? undefined : r.dataFacts,
    guideFiles: origin === 'portable' ? undefined : r.guideFiles,
    index: validateIndex(r, paths, origin === 'portable'),
    evidence: verifyEvidence(r, lines, origin === 'portable'),
    repository: {
      origin,
      retrieval: origin === 'github' ? (r.remoteFiles ? 'tree' : r.extensionZip ? 'extension' : 'archive') : undefined,
      name: r.name,
      commit_sha: r.commit,
      detected_languages: [...new Set(files.map((f) => f.language))],
      total_file_count: r.listed,
      structure: { files, directories: [...dirs].sort() },
    },
    coverage: {
      failures:origin==='github'?r.failures:undefined,
      retryAt:origin==='github'?r.retryAt:undefined,
      listed: r.listed,
      eligible: r.eligible,
      fetched: r.fetched,
      parsed,
      textScans,
      skipped: r.eligible - parsed,
      outsideScope: r.listed - r.eligible,
      partial: r.partial || r.eligible !== parsed,
      warning: r.warning,
      issues: r.issues,
      unknown: r.unknown,
    },
    capabilities: {
      sourceExcerpts:
        origin === 'folder' ||
        origin === 'zip' ||
        (origin === 'github' && !!(r.archiveFile || r.remoteFiles)),
      documents: true,
      history: false,
    },
    architecture: {
      nodes: files.map((f) => ({
        id: f.path,
        type: 'file',
        label: f.path.split('/').at(-1)!,
        path: f.path,
      })),
      edges,
    },
    dependencies: edges,
    source_analysis: [...paths.values()],
  }
}

export class AnalysisSession implements Session {
  private report?: Report
  private snapshot?: BrowserSnapshot
  private file?: File
  private folder = new Map<string, File>()
  private pending?: AbortController
  private cache?: { path: string; start: number; content: string }
  private paths = new Map<string, number>()
  constructor(
    private engine: AnalysisEngine,
    input: Input | { kind: 'portable' },
    report: Report,
  ) {
    this.snapshot = adapt(report, input.kind)
    this.report = report
    if (
      report.locations &&
      ((input.kind !== 'zip' && !(input.kind === 'github' && report.archiveFile)) ||
        !(report.locations instanceof Uint32Array || report.locations instanceof Float64Array) ||
        report.locations.length !== report.files.length * 5)
    )
      invalid()
    report.files.forEach((f, i) => this.paths.set(f.path, i))
    if (input.kind === 'zip') this.file = input.file
    if (input.kind === 'github') {
      this.file = report.archiveFile
      if (report.remoteFiles) this.folder = report.remoteFiles
    }
    if (input.kind === 'folder') {
      for (const { relativePath, file } of input.items) {
        const path = relativePath.slice(relativePath.indexOf('/') + 1)
        if (this.paths.has(path)) this.folder.set(path, file)
      }
    }
  }
  retryMissing():Input|undefined {
    const recovery=this.report?.recovery
    if(!recovery)return
    const repo=recovery.tree.name.split('/').slice(0,2).join('/')
    return {kind:'github',url:'https://github.com/'+repo+'/commit/'+recovery.tree.commit,recovery}
  }
  exportPortable() {
    if (!this.report) throw new AnalysisError('disposed', 'This session has been cleared.')
    return portable(this.report)
  }
  getRepositorySnapshot() {
    if (!this.snapshot) throw new AnalysisError('disposed', 'This session has been cleared.')
    return this.snapshot
  }
  getRepositoryContext() {
    const { architecture, source_analysis, dependencies } = this.getRepositorySnapshot()
    return { architecture, source_analysis, dependencies }
  }
  getArchitectureGraph() {
    return this.getRepositorySnapshot().architecture
  }
  getSourceFile(path: string) {
    const source = this.getRepositorySnapshot().source_analysis
    const index = this.paths.get(path)
    return index === undefined ? undefined : source[index]
  }
  getSourceAnalysis() {
    return this.getRepositorySnapshot().source_analysis
  }
  getDependencies() {
    return this.getRepositorySnapshot().dependencies
  }
  select(path: string, line?: number): Selection {
    this.getRepositorySnapshot()
    if (
      !this.paths.has(path) ||
      (line !== undefined &&
        (!validLine(line) || line > this.report!.files[this.paths.get(path)!].lineCount))
    )
      throw new AnalysisError('unavailable', 'Unknown source location.')
    return { path, line }
  }
  sourceHandle(path: string) {
    this.select(path)
    const file = this.file ?? this.folder.get(path)
    if (!file) throw new AnalysisError('unavailable', 'Source unavailable in this session.')
    const index = this.paths.get(path)!
    const locations = this.report!.locations
    const offset = index * 5
    const member = locations
      ? {
          start: locations[offset],
          packed: locations[offset + 1],
          size: locations[offset + 2],
          method: locations[offset + 3],
          crc: locations[offset + 4],
        }
      : undefined
    return { file, path, member, direct: !this.file }
  }
  async getSourceExcerpt({ path, line = 1 }: Selection) {
    this.select(path, line)
    const source = this.file ?? this.folder.get(path)
    if (!source) throw new AnalysisError('unavailable', 'Open a ZIP to read source locally.')
    this.pending?.abort()
    const index = this.paths.get(path)!
    const total = this.report!.files[index].lineCount
    const start = Math.max(1, line - 6),
      end = Math.min(total, start + 18)
    if (this.cache?.path !== path || this.cache.start !== start) {
      this.cache = undefined
      const controller = (this.pending = new AbortController())
      try {
        const { member } = this.sourceHandle(path)
        const content = await this.engine.readSource(source, path, controller.signal, !this.file, {
          start,
          end,
          member,
        })
        if (controller.signal.aborted)
          throw new AnalysisError('cancelled', 'Source selection changed.')
        this.cache = { path, start, content }
      } finally {
        if (this.pending === controller) this.pending = undefined
      }
    }
    return {
      path,
      line_start: start,
      line_end: end,
      total_lines: total,
      content: this.cache.content,
    }
  }
  dispose() {
    this.pending?.abort()
    this.pending = undefined
    this.file = undefined
    this.folder.clear()
    this.report = undefined
    this.snapshot = undefined
    this.cache = undefined
    this.paths.clear()
  }
}
