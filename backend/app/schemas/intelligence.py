from typing import Literal

from pydantic import BaseModel, Field


class SourceImport(BaseModel):
    name: str
    kind: Literal["internal", "external", "unknown"]
    target: str | None = None
    alias: str | None = None
    imported_name: str | None = None
    line: int | None = None
    start_column: int | None = Field(default=None, ge=0)
    end_column: int | None = Field(default=None, ge=0)
    evidence_id: str | None = None


class SourceSymbol(BaseModel):
    name: str
    kind: Literal[
        "function", "class", "method", "interface", "type", "component", "hook"
    ]
    signature: str | None = None
    line: int
    line_end: int | None = None
    parent: str | None = None
    parameters: list[str] = Field(default_factory=list)
    return_type: str | None = None
    docstring: str | None = None
    decorators: list[str] = Field(default_factory=list)
    bases: list[str] = Field(default_factory=list)
    exported: bool = False
    symbol_id: str | None = None
    qualified_name: str | None = None
    parent_symbol_id: str | None = None
    start_column: int | None = Field(default=None, ge=0)
    end_column: int | None = Field(default=None, ge=0)
    evidence_id: str | None = None


class EvidenceRecord(BaseModel):
    id: str
    fact_type: Literal[
        "symbol", "import", "call", "inheritance", "route", "architecture",
        "workflow", "configuration", "deployment", "database_model", "database_access", "api_call", "other"
    ]
    path: str | None = None
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    column_start: int | None = Field(default=None, ge=0)
    column_end: int | None = Field(default=None, ge=0)
    extractor: str
    extractor_version: str = "1"
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal["resolved", "unresolved", "inferred", "external"]
    description: str


class SymbolIndexEntry(BaseModel):
    symbol_id: str
    name: str
    qualified_name: str
    kind: Literal[
        "function", "class", "method", "interface", "type", "component", "hook"
    ]
    path: str
    language: str
    line: int = Field(ge=1)
    line_end: int | None = Field(default=None, ge=1)
    parent_symbol_id: str | None = None
    signature: str | None = None
    exported: bool = False


class SourceFileAnalysis(BaseModel):
    path: str
    language: str
    imports: list[SourceImport]
    symbols: list[SourceSymbol]
    summary: str
    important: bool = False
    exports: list[str] = Field(default_factory=list)
    documentation: str | None = None
    parse_status: Literal["complete", "partial", "failed"] = "complete"
    line_count: int | None = Field(default=None, ge=1)
    parser: str | None = None
    parse_errors: list[str] = Field(default_factory=list)


class DependencyEdge(BaseModel):
    source: str
    target: str
    kind: Literal["internal", "external", "unknown"]
    evidence: str
    relation: Literal[
        "imports", "calls", "inherits", "implements", "references", "uses",
        "reads_from", "writes_to", "renders"
    ] = "imports"
    confidence: float = 1.0
    line: int | None = None
    line_end: int | None = None
    start_column: int | None = Field(default=None, ge=0)
    end_column: int | None = Field(default=None, ge=0)
    evidence_id: str | None = None
    source_symbol_id: str | None = None
    target_symbol_id: str | None = None
    source_node_id: str | None = None
    target_node_id: str | None = None
    analysis_method: str | None = None
    resolution_status: Literal[
        "resolved", "unresolved", "inferred", "external"
    ] = "resolved"


class GraphNode(BaseModel):
    id: str
    type: Literal[
        "file",
        "module",
        "class",
        "function",
        "method",
        "interface",
        "type",
        "component",
        "hook",
        "route",
        "package",
        "service",
        "database",
        "external",
    ]
    label: str
    path: str | None = None


class ArchitectureGraph(BaseModel):
    nodes: list[GraphNode]
    edges: list[DependencyEdge]


KnowledgeNodeType = Literal[
    "repository",
    "application",
    "package",
    "module",
    "file",
    "component",
    "function",
    "class",
    "method",
    "interface",
    "api_endpoint",
    "database_model",
    "external_service",
    "configuration",
    "feature",
    "workflow",
    "subsystem",
    "schema",
    "database_table",
    "migration",
    "test",
    "environment_variable",
    "job",
    "queue",
    "deployment_resource",
    "http_operation",
    "unknown",
]

KnowledgeEdgeType = Literal[
    "CONTAINS",
    "IMPORTS",
    "CALLS",
    "REFERENCES",
    "EXTENDS",
    "IMPLEMENTS",
    "RENDERS",
    "ROUTES_TO",
    "DEPENDS_ON",
    "READS_FROM",
    "WRITES_TO",
    "PART_OF_WORKFLOW",
    "CONNECTS_TO",
    "DECLARES",
    "RESOLVES_TO",
    "HANDLES",
    "TESTS",
    "TRIGGERS",
    "DEPLOYS",
    "USES_CONFIG",
    "PRODUCES",
    "CONSUMES",
]


class KnowledgeNode(BaseModel):
    id: str
    type: KnowledgeNodeType
    label: str
    path: str | None = None
    symbol_id: str | None = None
    qualified_name: str | None = None
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    evidence_ids: list[str] = Field(default_factory=list)
    resource_kind: str | None = None


class KnowledgeEdge(BaseModel):
    id: str
    source: str
    target: str
    type: KnowledgeEdgeType
    evidence_file: str | None = None
    line_start: int | None = None
    line_end: int | None = None
    column_start: int | None = Field(default=None, ge=0)
    column_end: int | None = Field(default=None, ge=0)
    analysis_method: str
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal["resolved", "unresolved", "inferred", "external"] = "resolved"
    evidence_ids: list[str] = Field(default_factory=list)


class KnowledgeGraph(BaseModel):
    schema_version: str = "1.0"
    repository_id: str | None = None
    nodes: list[KnowledgeNode] = Field(default_factory=list)
    edges: list[KnowledgeEdge] = Field(default_factory=list)


class DeploymentGraph(BaseModel):
    schema_version: str = "1.0"
    repository_id: str | None = None
    nodes: list[KnowledgeNode] = Field(default_factory=list)
    edges: list[KnowledgeEdge] = Field(default_factory=list)


class Subsystem(BaseModel):
    id: str
    name: str
    kind: Literal[
        "frontend", "backend", "api", "service", "data", "package",
        "test", "shared", "infrastructure", "module", "unknown"
    ]
    root_path: str
    parent_id: str | None = None
    files: list[str] = Field(default_factory=list)
    package_manifest: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal["resolved", "inferred"] = "inferred"


class DatabaseModelEvidence(BaseModel):
    id: str
    name: str
    path: str
    line: int | None = Field(default=None, ge=1)
    symbol_id: str | None = None
    technology: str
    evidence_id: str
    confidence: float = Field(ge=0, le=1)


class ApiRouteEvidence(BaseModel):
    id: str
    method: str
    path: str
    framework: str
    source_path: str
    line: int
    handler_symbol_id: str | None = None
    evidence_id: str
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal["resolved", "unresolved", "inferred"]


class ApiCallEvidence(BaseModel):
    id: str
    method: str
    path: str
    source_path: str
    line: int
    source_symbol_id: str | None = None
    matched_route_id: str | None = None
    evidence_id: str
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal["resolved", "unresolved", "inferred"]


class DatabaseAccessEvidence(BaseModel):
    id: str
    operation: Literal["read", "write"]
    source_path: str
    line: int
    source_symbol_id: str
    model_id: str
    evidence_id: str
    confidence: float = Field(ge=0, le=1)


class DeploymentResourceEvidence(BaseModel):
    id: str
    name: str
    kind: str
    config_path: str
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    depends_on: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    dependency_evidence_ids: dict[str, str] = Field(default_factory=dict)


class ProjectUnderstanding(BaseModel):
    entry_points: list[str]
    layers: dict[str, list[str]]
    api_endpoints: list[str]
    configuration_files: list[str]
    applications: list[str] = Field(default_factory=list)
    architecture_roles: dict[str, list[str]] = Field(default_factory=dict)
    deployment_configuration: list[str] = Field(default_factory=list)
    runtime_environments: list[str] = Field(default_factory=list)
    build_tools: list[str] = Field(default_factory=list)
    package_manifests: list[str] = Field(default_factory=list)
    environment_files: list[str] = Field(default_factory=list)
    circular_dependencies: list[list[str]] = Field(default_factory=list)
    subsystems: list[Subsystem] = Field(default_factory=list)
    database_models: list[DatabaseModelEvidence] = Field(default_factory=list)
    deployment_resources: list[DeploymentResourceEvidence] = Field(default_factory=list)
    api_routes: list[ApiRouteEvidence] = Field(default_factory=list)
    api_calls: list[ApiCallEvidence] = Field(default_factory=list)
    database_accesses: list[DatabaseAccessEvidence] = Field(default_factory=list)


class ExecutionStep(BaseModel):
    node: str
    action: str
    evidence: str
    confidence: float = 1.0
    evidence_id: str | None = None


class ExecutionFlow(BaseModel):
    name: str
    steps: list[ExecutionStep]
    uncertainty: str | None = None


class ArchitectureEvidence(BaseModel):
    role: str
    path: str
    evidence: str
    confidence: float = 1.0
    evidence_id: str | None = None


class AnalysisCacheStats(BaseModel):
    parser_version: str
    enabled: bool = False
    snapshot_hit: bool = False
    cache_hits: int = Field(default=0, ge=0)
    cache_misses: int = Field(default=0, ge=0)


class RepositoryContext(BaseModel):
    project_overview_evidence: list[str]
    technology_stack: list[str]
    important_files: list[str]
    source_analysis: list[SourceFileAnalysis]
    dependencies: list[DependencyEdge]
    architecture: ArchitectureGraph
    project_understanding: ProjectUnderstanding
    architecture_evidence: list[ArchitectureEvidence] = Field(default_factory=list)
    execution_flows: list[ExecutionFlow] = Field(default_factory=list)
    knowledge_graph: KnowledgeGraph = Field(default_factory=KnowledgeGraph)
    deployment_graph: DeploymentGraph = Field(default_factory=DeploymentGraph)
    symbol_index: list[SymbolIndexEntry] = Field(default_factory=list)
    evidence: list[EvidenceRecord] = Field(default_factory=list)
    analysis_cache: AnalysisCacheStats = Field(
        default_factory=lambda: AnalysisCacheStats(parser_version="unknown")
    )
