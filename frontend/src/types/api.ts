export interface RepositoryFile {
  path: string
  category: 'source' | 'configuration' | 'documentation' | 'other'
  language: string | null
  size_bytes: number
}

export interface RepositoryMetadata {
  id: string
  snapshot_id?: string | null
  snapshot_fingerprint?: string | null
  commit_sha?: string | null
  url: string
  full_name: string
  name: string
  owner: string
  description: string | null
  default_branch: string
  stars: number
  forks: number
  languages: Record<string, number>
  detected_languages: string[]
  important_files: string[]
  configuration_files: string[]
  source_file_count: number
  total_file_count: number
  total_size_bytes: number
  structure: {
    directories: string[]
    files: RepositoryFile[]
  }
  analyzed_at: string
}

export interface RepositoryAnalysisResponse {
  repository: RepositoryMetadata
}

export interface SourceImport {
  name: string
  kind: 'internal' | 'external' | 'unknown'
  target: string | null
  alias?: string | null
  imported_name?: string | null
  line?: number | null
  start_column?: number | null
  end_column?: number | null
  evidence_id?: string | null
}

export interface SourceSymbol {
  name: string
  kind: 'function' | 'class' | 'method' | 'interface' | 'type' | 'component' | 'hook'
  signature: string | null
  line: number
  line_end?: number | null
  parent: string | null
  parameters?: string[]
  return_type?: string | null
  docstring?: string | null
  decorators?: string[]
  bases?: string[]
  exported?: boolean
  symbol_id?: string | null
  qualified_name?: string | null
  parent_symbol_id?: string | null
  start_column?: number | null
  end_column?: number | null
  evidence_id?: string | null
}

export interface EvidenceRecord {
  id: string
  fact_type: 'symbol' | 'import' | 'call' | 'inheritance' | 'route' | 'architecture' | 'workflow' | 'configuration' | 'deployment' | 'database_model' | 'database_access' | 'api_call' | 'other'
  path: string | null
  line_start: number | null
  line_end: number | null
  column_start: number | null
  column_end: number | null
  extractor: string
  extractor_version: string
  confidence: number
  resolution_status: 'resolved' | 'unresolved' | 'inferred' | 'external'
  description: string
}

export interface SymbolIndexEntry {
  symbol_id: string
  name: string
  qualified_name: string
  kind: SourceSymbol['kind']
  path: string
  language: string
  line: number
  line_end: number | null
  parent_symbol_id: string | null
  signature: string | null
  exported: boolean
}

export interface SourceFileAnalysis {
  path: string
  language: string
  imports: SourceImport[]
  symbols: SourceSymbol[]
  summary: string
  important: boolean
  exports?: string[]
  documentation?: string | null
  parse_status?: 'complete' | 'partial' | 'failed'
  line_count?: number | null
  parser?: string | null
  parse_errors?: string[]
}

export interface DependencyEdge {
  source: string
  target: string
  kind: 'internal' | 'external' | 'unknown'
  evidence: string
  relation?: 'imports' | 'calls' | 'inherits' | 'implements' | 'references' | 'uses' | 'reads_from' | 'writes_to' | 'renders'
  confidence?: number
  line?: number | null
  line_end?: number | null
  start_column?: number | null
  end_column?: number | null
  evidence_id?: string | null
  source_symbol_id?: string | null
  target_symbol_id?: string | null
  source_node_id?: string | null
  target_node_id?: string | null
  analysis_method?: string | null
  resolution_status?: 'resolved' | 'unresolved' | 'inferred' | 'external'
}

export interface GraphNode {
  id: string
  type: 'file' | 'module' | 'class' | 'function' | 'method' | 'interface' | 'type' | 'component' | 'hook' | 'route' | 'package' | 'service' | 'database' | 'external'
  label: string
  path: string | null
}

export interface ArchitectureGraph {
  nodes: GraphNode[]
  edges: DependencyEdge[]
}

export type KnowledgeNodeType = 'repository' | 'application' | 'package' | 'module' | 'file' | 'component' | 'function' | 'class' | 'method' | 'interface' | 'api_endpoint' | 'database_model' | 'external_service' | 'configuration' | 'feature' | 'workflow' | 'subsystem' | 'schema' | 'database_table' | 'migration' | 'test' | 'environment_variable' | 'job' | 'queue' | 'deployment_resource' | 'http_operation' | 'unknown'
export type KnowledgeEdgeType = 'CONTAINS' | 'IMPORTS' | 'CALLS' | 'REFERENCES' | 'EXTENDS' | 'IMPLEMENTS' | 'RENDERS' | 'ROUTES_TO' | 'DEPENDS_ON' | 'READS_FROM' | 'WRITES_TO' | 'PART_OF_WORKFLOW' | 'CONNECTS_TO' | 'DECLARES' | 'RESOLVES_TO' | 'HANDLES' | 'TESTS' | 'TRIGGERS' | 'DEPLOYS' | 'USES_CONFIG' | 'PRODUCES' | 'CONSUMES'

export interface KnowledgeNode {
  id: string
  type: KnowledgeNodeType
  label: string
  path: string | null
  symbol_id?: string | null
  qualified_name?: string | null
  line_start?: number | null
  line_end?: number | null
  evidence_ids?: string[]
  resource_kind?: string | null
}

export interface KnowledgeEdge {
  id: string
  source: string
  target: string
  type: KnowledgeEdgeType
  evidence_file: string | null
  line_start: number | null
  line_end: number | null
  column_start?: number | null
  column_end?: number | null
  analysis_method: string
  confidence: number
  resolution_status: 'resolved' | 'unresolved' | 'inferred' | 'external'
  evidence_ids?: string[]
}

export interface KnowledgeGraph {
  schema_version?: string
  repository_id?: string | null
  nodes: KnowledgeNode[]
  edges: KnowledgeEdge[]
}

export interface RepositoryContext {
  project_overview_evidence: string[]
  technology_stack: string[]
  important_files: string[]
  source_analysis: SourceFileAnalysis[]
  dependencies: DependencyEdge[]
  architecture: ArchitectureGraph
  project_understanding: {
    entry_points: string[]
    layers: Record<string, string[]>
    api_endpoints: string[]
    configuration_files: string[]
    applications?: string[]
    architecture_roles?: Record<string, string[]>
    deployment_configuration?: string[]
    runtime_environments?: string[]
    build_tools?: string[]
    package_manifests?: string[]
    environment_files?: string[]
    circular_dependencies?: string[][]
    subsystems?: Subsystem[]
    database_models?: DatabaseModelEvidence[]
    deployment_resources?: DeploymentResourceEvidence[]
    api_routes?: ApiRouteEvidence[]
    api_calls?: ApiCallEvidence[]
    database_accesses?: DatabaseAccessEvidence[]
  }
  architecture_evidence?: ArchitectureEvidence[]
  execution_flows?: ExecutionFlow[]
  knowledge_graph?: KnowledgeGraph
  deployment_graph?: KnowledgeGraph
  symbol_index?: SymbolIndexEntry[]
  evidence?: EvidenceRecord[]
  analysis_cache?: AnalysisCacheStats
}

export interface AnalysisCacheStats {
  parser_version: string
  enabled: boolean
  snapshot_hit: boolean
  cache_hits: number
  cache_misses: number
}

export interface AnalysisHistoryItem {
  repository_id: string
  full_name: string
  snapshot_id: string
  fingerprint: string
  analyzed_at: string
  status: 'completed' | 'failed'
  commit_sha?: string | null
  total_file_count: number
  source_file_count: number
  parser_version: string
  cache_hits: number
  cache_misses: number
  snapshot_hit: boolean
  documentation_available: boolean
  documentation_version?: string | null
}

export interface WorkspaceRepositoryItem {
  id: string
  full_name: string
  owner: string
  name: string
  url: string
  description: string | null
  analyzed_at: string
  latest_snapshot_id: string
  latest_fingerprint: string
  latest_commit_sha?: string | null
  analysis_status: 'completed' | 'failed'
  parser_version: string
  snapshot_count: number
  documentation_available: boolean
  documentation_id?: string | null
}

export interface WorkspaceActivityItem {
  id: string
  kind: 'analysis_completed' | 'documentation_generated'
  repository_id: string
  repository_name: string
  occurred_at: string
  snapshot_id?: string | null
  documentation_id?: string | null
  summary: string
}

export interface WorkspaceSummary {
  workspace_id?: string | null
  workspace_name?: string | null
  created_at?: string | null
  repositories: WorkspaceRepositoryItem[]
  recent_activity: WorkspaceActivityItem[]
  unique_repository_count: number
  analysis_snapshot_count: number
  documentation_project_count: number
}

export interface DocumentationLibraryItem {
  id: string
  repository_id: string
  repository_name: string
  snapshot_id?: string | null
  source_fingerprint?: string | null
  status: 'completed' | 'failed'
  document_count: number
  document_names: string[]
  created_at: string
  updated_at: string
  documentation_version?: string | null
}

export interface ExecutionStep {
  node: string
  action: string
  evidence: string
  confidence: number
  evidence_id?: string | null
}

export interface ExecutionFlow {
  name: string
  steps: ExecutionStep[]
  uncertainty?: string | null
}

export interface ArchitectureEvidence {
  role: string
  path: string
  evidence: string
  confidence: number
  evidence_id?: string | null
}

export interface Subsystem {
  id: string
  name: string
  kind: 'frontend' | 'backend' | 'api' | 'service' | 'data' | 'package' | 'test' | 'shared' | 'infrastructure' | 'module' | 'unknown'
  root_path: string
  parent_id: string | null
  files: string[]
  package_manifest: string | null
  evidence_ids: string[]
  confidence: number
  resolution_status: 'resolved' | 'inferred'
}

export interface DatabaseModelEvidence {
  id: string
  name: string
  path: string
  line: number | null
  symbol_id: string | null
  technology: string
  evidence_id: string
  confidence: number
}

export interface ApiRouteEvidence {
  id: string
  method: string
  path: string
  framework: string
  source_path: string
  line: number
  handler_symbol_id: string | null
  evidence_id: string
  confidence: number
  resolution_status: 'resolved' | 'unresolved' | 'inferred'
}

export interface ApiCallEvidence {
  id: string
  method: string
  path: string
  source_path: string
  line: number
  source_symbol_id: string | null
  matched_route_id: string | null
  evidence_id: string
  confidence: number
  resolution_status: 'resolved' | 'unresolved' | 'inferred'
}

export interface DatabaseAccessEvidence {
  id: string
  operation: 'read' | 'write'
  source_path: string
  line: number
  source_symbol_id: string
  model_id: string
  evidence_id: string
  confidence: number
}

export interface DeploymentResourceEvidence {
  id: string
  name: string
  kind: string
  config_path: string
  line_start: number | null
  line_end: number | null
  depends_on: string[]
  evidence_ids: string[]
  dependency_evidence_ids: Record<string, string>
}

export interface GeneratedDocument {
  name: string
  content: string
}

export interface EvidenceReference {
  evidence_id?: string | null
  path: string
  line_start?: number | null
  line_end?: number | null
  analysis_method: string
  confidence: number
  resolution_status: 'verified' | 'resolved' | 'inferred' | 'unresolved' | 'unknown'
  claim_type: 'static_fact' | 'relationship' | 'inference' | 'runtime_unknown'
  description?: string | null
}

export interface WikiPage {
  id: string
  type: 'overview' | 'architecture' | 'subsystem' | 'module' | 'symbol' | 'feature' | 'api' | 'database' | 'deployment' | 'workflow'
  title: string
  summary: string
  parent_id: string | null
  evidence: string[]
  sections: Record<string, string[]>
  breadcrumbs: string[]
  related_page_ids: string[]
  backlink_page_ids: string[]
  source_references: string[]
  evidence_references: EvidenceReference[]
  diagram?: WikiDiagram | null
}

export interface WikiDiagram {
  nodes: { id: string; label: string; type: string }[]
  edges: { source: string; target: string; relation: string }[]
}

export interface DocumentationWiki {
  repository_id: string
  root_id: string
  pages: WikiPage[]
  generated_from: string
}

export interface DocumentationResponse {
  id: string
  repository_id: string
  snapshot_id?: string | null
  source_fingerprint?: string | null
  status: 'completed' | 'failed'
  documents: GeneratedDocument[]
  error: string | null
  created_at: string
  updated_at: string
  wiki?: DocumentationWiki | null
  validation?: DocumentationValidationReport | null
}

export interface DocumentationValidationReport {
  verifier_version: string
  valid: boolean
  claim_citation_complete: boolean
  claim_entailment_verified: boolean
  total_claims: number
  claims_with_citations: number
  verified_references: Record<string, unknown>[]
  invalid_references: Record<string, unknown>[]
  unverified_claims: Record<string, unknown>[]
  unsupported_endpoints: Record<string, unknown>[]
  unverified_diagram_edges: Record<string, unknown>[]
  unverified_commands: Record<string, unknown>[]
  unverified_symbols: Record<string, unknown>[]
  limitations: string[]
}

export interface AskCitation {
  path: string
  line_start: number
  line_end: number
  excerpt: string | null
  evidence_ids: string[]
  evidence_status: 'evidence_backed' | 'source_location_only'
}

export interface AskArchonResponse {
  answer: string
  citations: AskCitation[]
  evidence_sufficient: boolean
  confidence: number
  context_files: string[]
}

export interface SourceExcerpt {
  path: string
  line_start: number
  line_end: number
  total_lines: number
  content: string
}

export interface JobStatusResponse {
  job_id: string
  job_type: 'analyze' | 'documentation'
  status: 'queued' | 'processing' | 'completed' | 'failed'
  progress: number
  stage: string
  attempts: number
  max_attempts: number
  error: string | null
  result: Record<string, unknown> | null
  deduplicated: boolean
  created_at: string
  updated_at: string
}

export interface UsageEventItem {
  event_id: string
  operation: string
  status: string
  repository_id?: string | null
  input_tokens: number
  output_tokens: number
  total_tokens: number
  duration_ms: number
  created_at: string
}

export interface UsageLimits {
  monthly_analyze_limit: number
  monthly_documentation_limit: number
  monthly_ask_limit: number
}

export interface UsageSummaryResponse {
  analyze_total: number
  documentation_total: number
  ask_total: number
  completed_total: number
  failed_total: number
  input_tokens: number
  output_tokens: number
  total_tokens: number
  limits: UsageLimits
  recent_events: UsageEventItem[]
}
