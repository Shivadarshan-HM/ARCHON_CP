from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, HttpUrl

from app.schemas.intelligence import RepositoryContext

class RepositoryAnalyzeRequest(BaseModel):
    url: HttpUrl


class RepositoryFile(BaseModel):
    path: str
    category: Literal["source", "configuration", "documentation", "other"]
    language: str | None = None
    size_bytes: int = Field(ge=0)


class RepositoryStructure(BaseModel):
    directories: list[str]
    files: list[RepositoryFile]


class RepositoryMetadata(BaseModel):
    id: str
    snapshot_id: str | None = None
    snapshot_fingerprint: str | None = None
    commit_sha: str | None = None
    url: HttpUrl
    full_name: str
    name: str
    owner: str
    description: str | None
    default_branch: str
    is_private: bool
    stars: int = Field(ge=0)
    forks: int = Field(ge=0)
    languages: dict[str, int]
    detected_languages: list[str]
    important_files: list[str]
    configuration_files: list[str]
    source_file_count: int = Field(ge=0)
    total_file_count: int = Field(ge=0)
    total_size_bytes: int = Field(ge=0)
    structure: RepositoryStructure
    intelligence: RepositoryContext | None = None
    analyzed_at: datetime


class RepositoryAnalysisResponse(BaseModel):
    repository: RepositoryMetadata


class AnalysisHistoryItem(BaseModel):
    repository_id: str = ""
    full_name: str = ""
    snapshot_id: str = ""
    fingerprint: str
    analyzed_at: datetime
    status: Literal["completed", "failed"] = "completed"
    commit_sha: str | None = None
    total_file_count: int = Field(ge=0)
    source_file_count: int = Field(ge=0)
    parser_version: str
    cache_hits: int = Field(ge=0)
    cache_misses: int = Field(ge=0)
    snapshot_hit: bool = False
    documentation_available: bool = False
    documentation_version: str | None = None


class WorkspaceRepositoryItem(BaseModel):
    id: str
    full_name: str
    owner: str
    name: str
    url: HttpUrl
    description: str | None = None
    analyzed_at: datetime
    latest_snapshot_id: str
    latest_fingerprint: str
    latest_commit_sha: str | None = None
    analysis_status: Literal["completed", "failed"] = "completed"
    parser_version: str = "unknown"
    snapshot_count: int = Field(ge=0)
    documentation_available: bool = False
    documentation_id: str | None = None


class WorkspaceActivityItem(BaseModel):
    id: str
    kind: Literal["analysis_completed", "documentation_generated"]
    repository_id: str
    repository_name: str
    occurred_at: datetime
    snapshot_id: str | None = None
    documentation_id: str | None = None
    summary: str


class WorkspaceSummary(BaseModel):
    workspace_id: str | None = None
    workspace_name: str | None = None
    created_at: datetime | None = None
    repositories: list[WorkspaceRepositoryItem] = Field(default_factory=list)
    recent_activity: list[WorkspaceActivityItem] = Field(default_factory=list)
    unique_repository_count: int = Field(ge=0)
    analysis_snapshot_count: int = Field(ge=0)
    documentation_project_count: int = Field(ge=0)


class ErrorResponse(BaseModel):
    detail: str
