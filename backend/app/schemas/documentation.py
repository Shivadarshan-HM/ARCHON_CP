from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, HttpUrl, model_validator


DOCUMENT_NAMES = (
    "README.md",
    "PROJECT_OVERVIEW.md",
    "ARCHITECTURE.md",
    "INSTALLATION.md",
    "API_DOCUMENTATION.md",
    "CODE_EXPLANATION.md",
)


class DocumentationGenerateRequest(BaseModel):
    repository_url: HttpUrl | None = None
    snapshot_id: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def validate_target(self) -> "DocumentationGenerateRequest":
        if self.repository_url is None and self.snapshot_id is None:
            raise ValueError("Provide a repository URL or an analyzed snapshot ID.")
        return self


WikiPageType = Literal[
    "overview",
    "architecture",
    "subsystem",
    "module",
    "symbol",
    "feature",
    "api",
    "database",
    "deployment",
    "workflow",
]


class EvidenceReference(BaseModel):
    evidence_id: str | None = None
    path: str
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    analysis_method: str
    confidence: float = Field(ge=0, le=1)
    resolution_status: Literal[
        "verified", "resolved", "inferred", "unresolved", "unknown"
    ]
    claim_type: Literal[
        "static_fact", "relationship", "inference", "runtime_unknown"
    ]
    description: str | None = None


class WikiPage(BaseModel):
    id: str
    type: WikiPageType
    title: str
    summary: str
    parent_id: str | None = None
    evidence: list[str] = Field(default_factory=list)
    sections: dict[str, list[str]] = Field(default_factory=dict)
    breadcrumbs: list[str] = Field(default_factory=list)
    related_page_ids: list[str] = Field(default_factory=list)
    backlink_page_ids: list[str] = Field(default_factory=list)
    source_references: list[str] = Field(default_factory=list)
    evidence_references: list[EvidenceReference] = Field(default_factory=list)
    diagram: "WikiDiagram | None" = None


class WikiDiagramNode(BaseModel):
    id: str
    label: str
    type: str


class WikiDiagramEdge(BaseModel):
    source: str
    target: str
    relation: str


class WikiDiagram(BaseModel):
    nodes: list[WikiDiagramNode] = Field(default_factory=list)
    edges: list[WikiDiagramEdge] = Field(default_factory=list)


class DocumentationWiki(BaseModel):
    repository_id: str
    root_id: str
    pages: list[WikiPage] = Field(default_factory=list)
    generated_from: str


class DocumentationValidationReport(BaseModel):
    verifier_version: str = "2"
    valid: bool
    claim_citation_complete: bool
    claim_entailment_verified: bool = False
    total_claims: int = 0
    claims_with_citations: int = 0
    verified_references: list[dict[str, Any]] = Field(default_factory=list)
    invalid_references: list[dict[str, Any]] = Field(default_factory=list)
    unverified_claims: list[dict[str, Any]] = Field(default_factory=list)
    unsupported_endpoints: list[dict[str, Any]] = Field(default_factory=list)
    unverified_diagram_edges: list[dict[str, Any]] = Field(default_factory=list)
    unverified_commands: list[dict[str, Any]] = Field(default_factory=list)
    unverified_symbols: list[dict[str, Any]] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class GeneratedDocument(BaseModel):
    name: str
    content: str


class DocumentationResponse(BaseModel):
    id: str
    repository_id: str
    snapshot_id: str | None = None
    source_fingerprint: str | None = None
    status: Literal["completed", "failed"]
    documents: list[GeneratedDocument] = Field(default_factory=list)
    error: str | None = None
    created_at: datetime
    updated_at: datetime
    wiki: DocumentationWiki | None = None
    validation: DocumentationValidationReport | None = None


class DocumentationLibraryItem(BaseModel):
    id: str
    repository_id: str
    repository_name: str
    snapshot_id: str | None = None
    source_fingerprint: str | None = None
    status: Literal["completed", "failed"]
    document_count: int = Field(ge=0)
    document_names: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    documentation_version: str | None = None


class DocumentationError(BaseModel):
    detail: str


class AskArchonRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    snapshot_id: str | None = Field(default=None, max_length=80)


class AskCitation(BaseModel):
    path: str
    line_start: int = Field(ge=1)
    line_end: int = Field(ge=1)
    excerpt: str | None = None
    evidence_id: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)
    evidence_status: Literal["evidence_backed", "source_location_only"] = "source_location_only"


class AskArchonResponse(BaseModel):
    answer: str
    citations: list[AskCitation] = Field(default_factory=list)
    evidence_sufficient: bool
    confidence: float = Field(ge=0, le=1)
    context_files: list[str] = Field(default_factory=list)


class SourceExcerpt(BaseModel):
    path: str
    line_start: int = Field(ge=1)
    line_end: int = Field(ge=1)
    total_lines: int = Field(ge=0)
    content: str
