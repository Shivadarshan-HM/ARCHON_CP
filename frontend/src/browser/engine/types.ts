import type {
  ArchitectureGraph,
  DependencyEdge,
  RepositoryMetadata,
  SourceExcerpt,
  SourceFileAnalysis,
} from '../../types/api'
import type { ZipMember } from '../../../../phase1/input'
import type { LiveMap } from './liveArchitecture'
import type { Notice, Report } from '../../../../phase1/model'

export type FileRecord = { path: string; size: number } & (
  | { status: 'parsed' | 'unsupported' }
  | { status: 'skipped'; reason: string }
)
export type RepositoryIndex = { files: FileRecord[]; hidden: number }
export type ColumnInfo = {
  name: string
  line: number
  type?: string
  primary: boolean
  reference?: { line: number; target: string | null }
}
export type TableInfo = {
  table: string
  tableLine: number
  columns: ColumnInfo[]
  limited: boolean
}
export type Finding = {
  // File-local definition index for a handler candidate or enclosing function.
  owner?: number
  schema?: TableInfo
  kind: 'insight' | 'tech' | 'route' | 'request' | 'model' | 'variable' | 'unresolved' | 'cycle'
  label: string
  path: string
  line?: number
  basis: string
}
export type CallSite = {
  name: string
  line: number
  shadowed?: boolean
  receiver?: 'this' | 'self'
  binding?: { line: number; name: string; member?: 'static' | 'instance' }
}
// null denotes a top-level definition. -1 denotes an unsupported enclosing scope.
export type DefinitionInfo = {
  staticMethod?: boolean
  booleanReturn?: boolean
  end: number
  parent: number | null
  params: string[]
  calls: CallSite[]
  exported: boolean
}
export type ExportBinding = { name: string; local: string; line: number; remote: boolean }
export type Evidence = {
  // In-memory references to confirmed package declarations, indexed by finding.
  packages?: Map<number, string>
  code?: { path: string; definitions: DefinitionInfo[]; exports?: ExportBinding[] }[]
  codeLimited?: boolean
  findings: Finding[]
  manifestsRead: number
  manifestsSkipped: number
  limited: boolean
}
export type BrowserReport = Report & {
  review?: import('../review/facts').ReviewFacts
  setupDocs?: import('../understand/setup').DocCommand[]
  setup?: import('../understand/setup').PackageSetup[]
  dataFacts?: import('./dataFacts').DataFacts
  guideFiles?: Map<string, File | null>
  index: RepositoryIndex
  evidence: Evidence
  extensionZip?:boolean
  archiveFile?: File
  remoteFiles?: Map<string, File>
  recovery?: Recovery
  failures?:Map<string,string>
  retryAt?:number
  locations?: Uint32Array | Float64Array
}
export type PreviewRequest = {
  file: File
  path: string
  direct: boolean
  start: number
  end: number
  member?: ZipMember
}
export type FolderItem = { relativePath: string; file: File }
export type Recovery = {tree:import('../../../../phase1/input').RetryTree; files:Map<string,File>}
export type Input =
  | { kind: 'folder'; items: FolderItem[] }
  | { kind: 'zip'; file: File }
  | { kind: 'github'; url: string; recovery?:Recovery }
export type Progress = Extract<Notice, { stage: string }>
export type Selection = { path: string; line?: number }
export interface AnalysisEngine {
  analyzeRepository(
    input: Input,
    signal: AbortSignal,
    progress: (value: Progress) => void,
    preview?: (map: LiveMap) => void,
  ): Promise<BrowserReport>
  readSource(
    file: File,
    path: string,
    signal: AbortSignal,
    direct?: boolean,
    range?: Pick<PreviewRequest, 'start' | 'end' | 'member'>,
  ): Promise<string>
}
export type Coverage = Pick<
  Report,
  'listed' | 'eligible' | 'fetched' | 'partial' | 'issues' | 'unknown' | 'warning'
> & {
  failures?:Map<string,string>
  retryAt?:number
  textScans?: number
  parsed: number
  skipped: number
  outsideScope: number
}
export type BrowserRepository = Pick<
  RepositoryMetadata,
  'name' | 'commit_sha' | 'detected_languages' | 'total_file_count'
> & {
  origin: Input['kind'] | 'portable'
  retrieval?: 'archive' | 'tree' | 'extension'
  structure: {
    directories: string[]
    files: { path: string; language: string; category: 'source' }[]
  }
}
export interface BrowserSnapshot {
  review?: import('../review/facts').ReviewFacts
  setupDocs?: import('../understand/setup').DocCommand[]
  setup?: import('../understand/setup').PackageSetup[]
  dataFacts?: import('./dataFacts').DataFacts
  guideFiles?: Map<string, File | null>
  evidence: Evidence
  index: RepositoryIndex
  repository: BrowserRepository
  coverage: Coverage
  source_analysis: SourceFileAnalysis[]
  architecture: ArchitectureGraph
  dependencies: DependencyEdge[]
  capabilities: { sourceExcerpts: boolean; documents: true; history: false }
}
export interface Session {
  retryMissing?(): Input|undefined
  sourceHandle(path: string): Pick<PreviewRequest, 'file' | 'path' | 'direct' | 'member'>
  exportPortable(): string
  getRepositorySnapshot(): BrowserSnapshot
  getRepositoryContext(): Pick<BrowserSnapshot, 'architecture' | 'source_analysis' | 'dependencies'>
  getArchitectureGraph(): ArchitectureGraph
  getDependencies(): DependencyEdge[]
  getSourceFile(path: string): SourceFileAnalysis | undefined
  getSourceAnalysis(): SourceFileAnalysis[]
  select(path: string, line?: number): Selection
  getSourceExcerpt(selection: Selection): Promise<SourceExcerpt>
  dispose(): void
}
export type FailureCode =
  | 'input'
  | 'worker'
  | 'timeout'
  | 'invalid-report'
  | 'unavailable'
  | 'disposed'
  | 'cancelled'
export class AnalysisError extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message)
    this.name = 'AnalysisError'
  }
}
