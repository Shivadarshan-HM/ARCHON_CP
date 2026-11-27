import io
import json
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.schemas.documentation import DOCUMENT_NAMES
from app.services.documentation_generator import (
    DocumentationGenerationError,
    GeminiDocumentationGenerator,
    build_prompt,
    parse_documents,
)
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import (
    _validate_documents,
    documentation_cache_fingerprint,
    synthesis_pass_fingerprint,
    synthesize,
)
from app.services.documentation_wiki import build_documentation_wiki
from app.services.github_service import GitHubRepository
from app.services.repository_analyzer import analyze_repository


class FakeModels:
    def __init__(self, response: str | None = None, error: Exception | None = None):
        self.response = response
        self.error = error

    def generate_content(self, *, model: str, contents: str) -> SimpleNamespace:
        if self.error:
            raise self.error
        return SimpleNamespace(text=self.response)


class FakeClient:
    def __init__(self, models: FakeModels):
        self.models = models


def documentation_payload() -> str:
    return json.dumps({name: f"# {name}" for name in DOCUMENT_NAMES})


def sample_metadata(tmp_path: Path):
    from tests.test_repository_integration import make_intelligence_archive

    repository = GitHubRepository(
        url="https://github.com/owner/repo",
        full_name="owner/repo",
        name="repo",
        owner="owner",
        description="Example",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=2,
        languages_url="https://api.github.com/repos/owner/repo/languages",
        archive_url="https://codeload.github.com/owner/repo/zip/refs/heads/main",
    )
    return analyze_repository(repository, make_intelligence_archive(), {"Python": 100})


def test_gemini_client_generates_all_documents(tmp_path: Path) -> None:
    metadata = sample_metadata(tmp_path)
    generator = GeminiDocumentationGenerator(
        Settings(gemini_api_key="test-key"),
        FakeClient(FakeModels(documentation_payload())),
    )

    documents = generator.generate(metadata)

    assert tuple(documents) == DOCUMENT_NAMES
    assert documents["README.md"] == "# README.md"


def test_invalid_gemini_response_is_rejected() -> None:
    with pytest.raises(DocumentationGenerationError, match="invalid documentation JSON"):
        parse_documents("not json")
    with pytest.raises(DocumentationGenerationError, match="incomplete"):
        parse_documents(json.dumps({"README.md": "# only one"}))


def test_gemini_api_failure_is_wrapped(tmp_path: Path) -> None:
    metadata = sample_metadata(tmp_path)
    generator = GeminiDocumentationGenerator(
        Settings(gemini_api_key="test-key"),
        FakeClient(FakeModels(error=TimeoutError())),
    )

    with pytest.raises(DocumentationGenerationError, match="generation failed"):
        generator.generate(metadata)


def test_missing_api_key_is_rejected() -> None:
    with pytest.raises(DocumentationGenerationError, match="not configured"):
        GeminiDocumentationGenerator(Settings(gemini_api_key=""))


def test_context_limit_and_secret_filtering(tmp_path: Path) -> None:
    metadata = sample_metadata(tmp_path)
    prompt = build_prompt(metadata, metadata.intelligence, 50_000)
    assert "SECRET=" not in prompt
    with pytest.raises(DocumentationGenerationError, match="context limit"):
        build_prompt(metadata, metadata.intelligence, 10)


def test_store_round_trip_and_zip_download(tmp_path: Path) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'docs.db'}")
    validation = {
        "verifier_version": "2",
        "valid": True,
        "claim_citation_complete": True,
        "claim_entailment_verified": False,
    }
    store.save("doc-1", "owner/repo", "completed", {"README.md": "# Repo"}, validation=validation)
    assert store.get("doc-1")["documents"]["README.md"] == "# Repo"
    assert store.get("doc-1")["validation"] == validation
    store.save_analysis("owner/repo", {"full_name": "owner/repo"})
    assert store.get_analysis("owner/repo") == {"full_name": "owner/repo"}
    store.save_repository_snapshot(
        "owner/repo", "sha256", {"full_name": "owner/repo"}, {"main.py": "print('ok')"}
    )
    snapshot = store.get_repository_snapshot("owner/repo")
    assert snapshot["fingerprint"] == "sha256"
    assert snapshot["source_files"] == {"main.py": "print('ok')"}

    import app.routes.documentation as documentation_routes

    original_store = documentation_routes.store
    documentation_routes.store = store
    try:
        response = TestClient(app).get("/api/documentation/doc-1/download")
    finally:
        documentation_routes.store = original_store

    assert response.status_code == 200
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert archive.read("README.md") == b"# Repo"


def test_snapshot_history_retention_and_versioned_source_cache(tmp_path: Path) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'incremental-store.db'}")
    for index in range(7):
        store.save_repository_snapshot(
            "owner/repo",
            f"fingerprint-{index}",
            {"total_file_count": index},
            {"main.py": f"value = {index}"},
        )
    store.prune_repository_snapshots("owner/repo", keep=5)
    assert len(store.list_repository_snapshots("owner/repo", limit=10)) == 5

    result = {"symbols": [{"name": "start", "line": 1}]}
    store.save_source_analysis_cache("cache-key", "parser-v1", result)
    assert store.get_source_analysis_cache("cache-key", "parser-v1") == result
    assert store.get_source_analysis_cache("cache-key", "parser-v2") is None


def test_legacy_snapshot_rows_migrate_and_identical_fingerprints_keep_distinct_ids(
    tmp_path: Path,
) -> None:
    import sqlite3

    database_path = tmp_path / "legacy-snapshots.db"
    with sqlite3.connect(database_path) as connection:
        connection.execute(
            """
            CREATE TABLE repository_snapshots (
                repository_id TEXT NOT NULL,
                fingerprint TEXT NOT NULL,
                metadata_json TEXT NOT NULL,
                source_files_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (repository_id, fingerprint)
            )
            """
        )
        connection.execute(
            "INSERT INTO repository_snapshots VALUES (?, ?, ?, ?, ?)",
            (
                "owner/legacy",
                "old-fingerprint",
                json.dumps({"full_name": "owner/legacy", "total_file_count": 1}),
                json.dumps({"main.py": "print('kept')"}),
                "2026-01-01T00:00:00+00:00",
            ),
        )

    store = DocumentationStore(f"sqlite:///{database_path}")
    migrated = store.get_repository_snapshot("owner/legacy", "old-fingerprint")
    assert migrated is not None
    assert migrated["snapshot_id"]
    assert migrated["source_files"] == {"main.py": "print('kept')"}
    assert migrated["metadata"]["snapshot_id"] == migrated["snapshot_id"]

    first_id = store.save_repository_snapshot(
        "owner/legacy", "same-fingerprint", {"full_name": "owner/legacy"}, {}
    )
    second_id = store.save_repository_snapshot(
        "owner/legacy", "same-fingerprint", {"full_name": "owner/legacy"}, {}
    )
    assert first_id != second_id
    same_content = [
        item for item in store.list_repository_snapshots("owner/legacy", limit=10)
        if item["fingerprint"] == "same-fingerprint"
    ]
    assert {item["snapshot_id"] for item in same_content} == {first_id, second_id}


def test_multi_pass_synthesis_persists_passes(tmp_path: Path) -> None:
        metadata = sample_metadata(tmp_path)
        store = DocumentationStore(f"sqlite:///{tmp_path / 'passes.db'}")

        class FakeSynthesisGenerator:
            def generate_synthesis(self, value):
                assert len(value["passes"]) == 6
                return {name: f"# {name}" for name in DOCUMENT_NAMES}

        documents, passes = synthesize(
            metadata,
            metadata.intelligence,
            "commit-fingerprint",
            store,
            Settings(gemini_api_key="test-key"),
            generator=FakeSynthesisGenerator(),
        )

        assert len(passes) == 6
        assert documents["README.md"] == "# README.md"
        cache_fingerprint = synthesis_pass_fingerprint("commit-fingerprint")
        assert store.get_pass("owner/repo", cache_fingerprint, 1)["phase"] == "source-facts"
        assert store.get_pass("owner/repo", cache_fingerprint, 8)["validated"]["valid"]


def test_synthesis_and_documentation_cache_keys_change_with_pipeline_version() -> None:
    assert synthesis_pass_fingerprint("same-archive") != "same-archive"
    assert documentation_cache_fingerprint("same-archive") != "same-archive"


def test_documentation_verifier_maps_line_citations_and_marks_uncited_claims(
    tmp_path: Path,
) -> None:
    metadata = sample_metadata(tmp_path)
    documents = {name: f"# {name}" for name in DOCUMENT_NAMES}
    documents["README.md"] = (
        "# Example\n\n"
        "The Service class defines a source-level work operation. `main.py:3-4`\n\n"
        "The application provides a caching layer for every request.\n\n"
        "Runtime behavior is unknown and no cache behavior is established."
    )

    report = _validate_documents(documents, metadata.intelligence)

    assert report["claim_entailment_verified"] is False
    assert any(
        item["path"] == "main.py"
        and item["line_start"] == 3
        and item["status"] == "evidence_backed"
        and item["evidence_ids"]
        for item in report["verified_references"]
    )
    assert report["claim_citation_complete"] is False
    assert any("caching layer" in item["claim"] for item in report["unverified_claims"])
    assert report["valid"] is False


def test_documentation_verifier_flags_unsupported_artifacts(tmp_path: Path) -> None:
    metadata = sample_metadata(tmp_path)
    documents = {name: f"# {name}" for name in DOCUMENT_NAMES}
    documents["API_DOCUMENTATION.md"] = (
        "POST /api/imaginary\n\n"
        "```mermaid\nflowchart LR\nA[Unknown] --> B[Ghost]\n```\n\n"
        "$ python -m invented_package\n\n"
        "Call `MissingService.run()` for processing.\n\n"
        "See `ghost.py:4` for details."
    )

    report = _validate_documents(documents, metadata.intelligence)

    assert report["unsupported_endpoints"]
    assert report["unverified_diagram_edges"]
    assert report["unverified_commands"]
    assert report["unverified_symbols"]
    assert any(item["path"] == "ghost.py" for item in report["invalid_references"])
    assert report["valid"] is False


def test_documentation_verifier_accepts_extracted_route_and_source_evidence(
    tmp_path: Path,
) -> None:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr(
            "route-fixture/api.py",
            "from fastapi import FastAPI\n"
            "app = FastAPI()\n"
            "@app.get('/items')\n"
            "def list_items():\n"
            "    return []\n",
        )
    repository = GitHubRepository(
        url="https://github.com/owner/route-fixture",
        full_name="owner/route-fixture",
        name="route-fixture",
        owner="owner",
        description="Route fixture",
        default_branch="main",
        is_private=False,
        stars=0,
        forks=0,
        languages_url="https://api.github.com/repos/owner/route-fixture/languages",
        archive_url="https://codeload.github.com/owner/route-fixture/zip/refs/heads/main",
    )
    metadata = analyze_repository(repository, stream.getvalue(), {"Python": 100})
    documents = {name: f"# {name}" for name in DOCUMENT_NAMES}
    documents["API_DOCUMENTATION.md"] = (
        "GET /items is handled by `list_items` in `api.py:3-5`."
    )

    report = _validate_documents(documents, metadata.intelligence)

    assert report["unsupported_endpoints"] == []
    assert report["invalid_references"] == []
    assert report["claim_citation_complete"] is True
    assert report["valid"] is True


def test_wiki_retains_evidence_provenance(tmp_path: Path) -> None:
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            archive.writestr(
                "wiki-fixture/main.py",
                "from fastapi import FastAPI\n"
                "app = FastAPI()\n\n"
                "@app.get('/items')\n"
                "def list_items():\n    return []\n",
            )
        repository = GitHubRepository(
            url="https://github.com/owner/wiki-fixture",
            full_name="owner/wiki-fixture",
            name="wiki-fixture",
            owner="owner",
            description="Wiki fixture",
            default_branch="main",
            is_private=False,
            stars=0,
            forks=0,
            languages_url="https://api.github.com/repos/owner/wiki-fixture/languages",
            archive_url="https://codeload.github.com/owner/wiki-fixture/zip/refs/heads/main",
        )
        metadata = analyze_repository(repository, stream.getvalue(), {"Python": 100})
        wiki = build_documentation_wiki(metadata, metadata.intelligence)
        references = [
            reference
            for page in wiki.pages
            for reference in page.evidence_references
        ]
        assert references
        assert all(reference.path for reference in references)
        assert all(0 <= reference.confidence <= 1 for reference in references)
        page_ids = {page.id for page in wiki.pages}
        assert len(page_ids) == len(wiki.pages)
        repeated = build_documentation_wiki(metadata, metadata.intelligence)
        assert [page.id for page in repeated.pages] == [page.id for page in wiki.pages]
        assert all(page.parent_id is None or page.parent_id in page_ids for page in wiki.pages)
        assert all(reference.evidence_id for reference in references)
        symbol_pages = [page for page in wiki.pages if page.type == "symbol"]
        assert symbol_pages
        assert all(
            page.parent_id in page_ids
            and next(item for item in wiki.pages if item.id == page.parent_id).type == "module"
            for page in symbol_pages
        )
        route = metadata.intelligence.project_understanding.api_routes[0]
        route_page = next(
            page for page in wiki.pages
            if page.type == "api" and page.title == f"{route.method} {route.path}"
        )
        assert any(reference.evidence_id == route.evidence_id for reference in route_page.evidence_references)
        workflow_pages = [page for page in wiki.pages if page.type == "workflow"]
        assert workflow_pages
        assert all(
            reference.path in {item.path for item in metadata.intelligence.source_analysis}
            for page in workflow_pages
            for reference in page.evidence_references
        )


def test_documentation_generation_route_persists_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    import app.routes.documentation as documentation_routes

    metadata = sample_metadata(tmp_path)
    repository = GitHubRepository(
        url="https://github.com/owner/repo",
        full_name="owner/repo",
        name="repo",
        owner="owner",
        description="Example",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=2,
        languages_url="https://api.github.com/repos/owner/repo/languages",
        archive_url="https://codeload.github.com/owner/repo/zip/refs/heads/main",
    )

    class FakeGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return repository

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive(self, repository: GitHubRepository) -> bytes:
            from tests.test_repository_integration import make_intelligence_archive

            return make_intelligence_archive()

    class FakeGenerator:
        def __init__(self, settings: Settings):
            pass

        def generate(self, value):
            assert value.full_name == metadata.full_name
            return {name: f"# {name}" for name in DOCUMENT_NAMES}

    store = DocumentationStore(f"sqlite:///{tmp_path / 'route.db'}")
    monkeypatch.setattr(documentation_routes, "github", FakeGitHub())
    monkeypatch.setattr(documentation_routes, "store", store)
    monkeypatch.setattr(documentation_routes, "GeminiDocumentationGenerator", FakeGenerator)

    from uuid import uuid4
    from app.core.auth import UserContext, get_current_user

    test_user = UserContext(id=uuid4(), email="author@archon.ai")
    app.dependency_overrides[get_current_user] = lambda: test_user
    try:
        response = TestClient(app).post(
            "/api/documentation/generate",
            json={"repository_url": repository.url},
        )

        assert response.status_code == 201
        document_id = response.json()["id"]
        assert response.json()["wiki"]["pages"]
        assert response.json()["wiki"]["root_id"]
        assert response.json()["validation"]["verifier_version"] == "2"
        assert store.get_repository_snapshot("owner/repo", user_id=test_user.id)["source_files"]
        retrieved = TestClient(app).get(f"/api/documentation/{document_id}")
        assert retrieved.status_code == 200
        assert len(retrieved.json()["documents"]) == 6
        wiki = TestClient(app).get(f"/api/documentation/{document_id}/wiki")
        assert wiki.status_code == 200
        assert any(page["type"] == "overview" for page in wiki.json()["pages"])
    finally:
        app.dependency_overrides.pop(get_current_user, None)
