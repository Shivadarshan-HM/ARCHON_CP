import io
import zipfile
from pathlib import Path

import pytest

from app.services.github_service import InvalidRepositoryUrlError, parse_github_url
from app.services.repository_analyzer import (
    analyze_repository,
    safe_extract,
    traverse_repository,
)
from app.services.github_service import GitHubRepository


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/owner/repo",
        "https://gitlab.com/owner/repo",
        "https://github.com/owner",
        "https://github.com/owner/repo?redirect=https://example.com",
        "https://user:password@github.com/owner/repo",
    ],
)
def test_rejects_unsafe_or_malformed_repository_urls(url: str) -> None:
    with pytest.raises(InvalidRepositoryUrlError):
        parse_github_url(url)


def test_parses_public_repository_url() -> None:
    assert parse_github_url("https://github.com/ARCHON/example.git") == (
        "ARCHON",
        "example",
    )


def make_archive() -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("owner-repo/README.md", "# Example")
        archive.writestr("owner-repo/src/main.py", "print('not executed')")
        archive.writestr("owner-repo/package.json", "{}")
        archive.writestr("owner-repo/.env", "SECRET=must-not-be-read")
        archive.writestr("owner-repo/image.png", b"\x89PNG\r\n\x1a\n\x00")
    return stream.getvalue()


def make_intelligence_archive() -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("project/main.py", "from app import run\n\nclass Service:\n    def work(self, value):\n        return value\n\ndef start(value):\n    return run(value)\n")
        archive.writestr("project/app.py", "import json\nfrom .missing import value\n\ndef run(value):\n    return value\n")
        archive.writestr("project/web.ts", "import { helper } from './helper';\nexport function render(value: string) { return helper(value); }\n")
        archive.writestr("project/helper.ts", "export const helper = (value: string) => value;\n")
        archive.writestr("project/notes.xyz", "unsupported")
        archive.writestr("project/package.json", '{"dependencies":{"react":"1.0.0"}}')
    return stream.getvalue()


def test_file_filtering_and_recursive_directory_traversal(tmp_path: Path) -> None:
    safe_extract(make_archive(), tmp_path)
    root = tmp_path / "owner-repo"
    files, directories, total_size = traverse_repository(root)

    assert [file.path for file in files] == [
        "README.md",
        "package.json",
        "src/main.py",
    ]
    assert "src" in directories
    assert total_size > 0


def test_metadata_extracts_languages_and_important_files() -> None:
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
    metadata = analyze_repository(repository, make_archive(), {"Python": 100})

    assert metadata.detected_languages == ["Python"]
    assert metadata.source_file_count == 1
    assert metadata.configuration_files == ["package.json"]
    assert metadata.important_files == ["README.md", "package.json"]
    assert metadata.intelligence is not None
    assert metadata.intelligence.project_understanding.configuration_files == ["package.json"]


def test_source_analysis_and_graph_cover_python_and_typescript(tmp_path: Path) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    safe_extract(make_intelligence_archive(), tmp_path)
    root = tmp_path / "project"
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files)

    python = next(item for item in context.source_analysis if item.path == "main.py")
    assert {symbol.name for symbol in python.symbols} >= {"Service", "start", "work"}
    assert any(edge.target == "helper.ts" and edge.kind == "internal" for edge in context.dependencies)
    assert any(edge.target == ".missing" and edge.kind == "unknown" for edge in context.dependencies)
    assert "React" in context.technology_stack
    assert any(node.id == "function:web.ts:render" for node in context.architecture.nodes)


def test_incremental_parser_cache_reuses_unchanged_files_and_invalidates_changes(
    tmp_path: Path,
) -> None:
    from app.services.documentation_store import DocumentationStore
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "incremental-fixture"
    root.mkdir()
    (root / "main.py").write_text("def start():\n    return helper()\n", encoding="utf-8")
    (root / "worker.py").write_text("def helper():\n    return 'first'\n", encoding="utf-8")
    store = DocumentationStore(f"sqlite:///{tmp_path / 'incremental.db'}")
    files, _, _ = traverse_repository(root)

    first = analyze_source_tree(root, files, "owner/incremental", file_cache=store)
    second = analyze_source_tree(root, files, "owner/incremental", file_cache=store)
    (root / "worker.py").write_text("def changed_helper():\n    return 'second'\n", encoding="utf-8")
    changed_files, _, _ = traverse_repository(root)
    third = analyze_source_tree(root, changed_files, "owner/incremental", file_cache=store)

    assert (first.analysis_cache.cache_hits, first.analysis_cache.cache_misses) == (0, 2)
    assert (second.analysis_cache.cache_hits, second.analysis_cache.cache_misses) == (2, 0)
    assert (third.analysis_cache.cache_hits, third.analysis_cache.cache_misses) == (1, 1)
    assert {item.name for item in third.symbol_index} >= {"start", "changed_helper"}
    assert first.analysis_cache.parser_version == second.analysis_cache.parser_version


def test_repository_analysis_reuses_exact_snapshot_and_exposes_cache_history(
    monkeypatch, tmp_path: Path
) -> None:
    from fastapi.testclient import TestClient
    from app.main import app
    from app.routes import repository as repository_routes
    from app.schemas.repository import RepositoryAnalyzeRequest
    from app.services.ask_archon import extract_source_snapshot
    from app.services.documentation_store import DocumentationStore
    from app.services.documentation_synthesis import archive_fingerprint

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
    archive = make_intelligence_archive()
    metadata = analyze_repository(repository, archive, {"Python": 100})
    store = DocumentationStore(f"sqlite:///{tmp_path / 'snapshot-reuse.db'}")
    fingerprint = archive_fingerprint(archive)
    store.save_repository_snapshot(
        repository.full_name,
        fingerprint,
        metadata.model_dump(mode="json"),
        extract_source_snapshot(archive),
    )

    class FakeGitHub:
        def fetch_repository(self, _url):
            return repository

        def fetch_languages(self, _repository):
            return {"Python": 100}

        def download_archive(self, _repository):
            return archive

    monkeypatch.setattr(repository_routes, "_github", FakeGitHub())
    monkeypatch.setattr(repository_routes, "_analysis_store", store)
    monkeypatch.setattr(repository_routes, "analyze_repository", lambda *_args, **_kwargs: pytest.fail("exact snapshots should bypass parsing"))
    repository_routes._analyses.pop(repository.full_name, None)

    http_response = TestClient(app).post(
        "/api/repository/analyze",
        json={"url": str(repository.url)},
    )
    assert http_response.status_code == 200
    intelligence = http_response.json()["repository"]["intelligence"]
    assert intelligence is not None
    stats = intelligence["analysis_cache"]
    assert stats["snapshot_hit"] is True
    assert stats["cache_hits"] == http_response.json()["repository"]["source_file_count"]
    assert stats["cache_misses"] == 0

    history_response = TestClient(app).get("/api/repository/owner/repo/history")
    assert history_response.status_code == 200
    history = history_response.json()
    assert len(history) == 2
    assert history[0]["snapshot_id"] != history[1]["snapshot_id"]
    assert history[0]["fingerprint"] == history[1]["fingerprint"]
    assert history[0]["snapshot_hit"] is True
    assert history[0]["cache_hits"] == http_response.json()["repository"]["source_file_count"]


def test_unsupported_files_do_not_create_source_analysis(tmp_path: Path) -> None:
    safe_extract(make_intelligence_archive(), tmp_path)
    files, _, _ = traverse_repository(tmp_path / "project")
    assert "notes.xyz" in {file.path for file in files}
    assert "notes.xyz" not in {
        analysis.path for analysis in __import__(
            "app.services.repository_intelligence",
            fromlist=["analyze_source_tree"],
        ).analyze_source_tree(tmp_path / "project", files).source_analysis
    }


def test_deep_intelligence_extracts_spans_calls_routes_and_roles(tmp_path: Path) -> None:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr(
            "deep/app.py",
            '''from .service import run

class Base:
    """Base service."""

class Handler(Base):
    """Handles requests."""

    @staticmethod
    def handle(value: str) -> str:
        """Transform a request."""
        return run(value)

@app.get("/items")
def items() -> str:
    return Handler.handle("value")
''',
        )
        archive.writestr(
            "deep/service.py",
            '''def run(value: str) -> str:
    """Run the service."""
    return value
''',
        )
        archive.writestr("deep/backend/routes.py", "from app import items\n")
    safe_extract(stream.getvalue(), tmp_path)
    files, _, _ = traverse_repository(tmp_path / "deep")
    from app.services.repository_intelligence import analyze_source_tree

    context = analyze_source_tree(tmp_path / "deep", files)
    app_analysis = next(item for item in context.source_analysis if item.path == "app.py")
    handler = next(symbol for symbol in app_analysis.symbols if symbol.name == "handle")

    assert app_analysis.line_count is not None
    assert handler.line_end is not None
    assert handler.return_type == "str"
    assert handler.docstring == "Transform a request."
    assert any(edge.relation == "calls" and edge.target.endswith(":run") for edge in context.dependencies)
    assert any("GET /items" in endpoint for endpoint in context.project_understanding.api_endpoints)
    assert context.execution_flows
    assert "controller" in context.project_understanding.architecture_roles
    assert context.knowledge_graph.nodes
    assert context.knowledge_graph.edges
    assert len({node.id for node in context.knowledge_graph.nodes}) == len(context.knowledge_graph.nodes)
    route_edges = [
        edge for edge in context.knowledge_graph.edges
        if edge.type == "ROUTES_TO"
    ]
    assert route_edges
    assert all(edge.evidence_file and edge.analysis_method for edge in route_edges)
    assert context.deployment_graph.edges == []


def test_python_parser_builds_qualified_symbol_index_with_stable_spans(
    tmp_path: Path,
) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "project"
    root.mkdir()
    (root / "service.py").write_text(
        '''__all__ = ["Client", "Service"]
from package.worker import execute as run_task

class Service:
    @classmethod
    def run(cls, value: str, *, normalize: bool = True) -> str:
        def normalize_value(raw: str) -> str:
            return raw.strip()
        return normalize_value(value)

class Client(Service):
    def call(self) -> str:
        return run_task(self.run("value"))
''',
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)

    first = analyze_source_tree(root, files)
    second = analyze_source_tree(root, files)
    analysis = first.source_analysis[0]
    indexed = {entry.qualified_name: entry for entry in first.symbol_index}

    assert analysis.parser == "python-ast"
    assert analysis.parse_status == "complete"
    assert indexed.keys() >= {"Service", "Service.run", "Service.run.normalize_value", "Client", "Client.call"}
    assert indexed["Service"].exported
    assert indexed["Client"].exported
    assert indexed["Service.run"].parent_symbol_id == indexed["Service"].symbol_id
    assert indexed["Service.run.normalize_value"].parent_symbol_id == indexed["Service.run"].symbol_id
    assert indexed["Service.run"].signature == "run(cls, value: str, *, normalize: bool = …) -> str"
    assert indexed["Service.run"].line_end is not None
    assert indexed["Service.run"].line > 1
    assert len({entry.symbol_id for entry in first.symbol_index}) == len(first.symbol_index)
    assert [entry.symbol_id for entry in first.symbol_index] == [
        entry.symbol_id for entry in second.symbol_index
    ]
    imported = next(item for item in analysis.imports if item.imported_name == "execute")
    assert imported.name == "package.worker"
    assert imported.alias == "run_task"
    assert imported.line == 2
    assert imported.start_column == 0


def test_python_syntax_errors_are_reported_as_failed_parse(tmp_path: Path) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "project"
    root.mkdir()
    (root / "broken.py").write_text("def broken(:\n    pass\n", encoding="utf-8")
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files)
    analysis = context.source_analysis[0]

    assert analysis.parse_status == "failed"
    assert analysis.parser == "python-ast"
    assert analysis.symbols == []
    assert analysis.parse_errors
    assert "line 1" in analysis.parse_errors[0]


def test_relationships_resolve_python_bindings_and_retain_evidence(
    tmp_path: Path,
) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "project"
    root.mkdir()
    (root / "api.py").write_text(
        "from .service import execute as run_task\n\n"
        "class Base:\n    pass\n\n"
        "class Handler(Base):\n"
        "    def handle(self, value: str) -> str:\n"
        "        return run_task(value)\n",
        encoding="utf-8",
    )
    (root / "service.py").write_text(
        "def execute(value: str) -> str:\n    return value\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/repo")
    repeated = analyze_source_tree(root, files, "owner/repo")

    call = next(
        edge
        for edge in context.dependencies
        if edge.relation == "calls" and edge.target.endswith(":execute")
    )
    inheritance = next(
        edge
        for edge in context.dependencies
        if edge.relation == "inherits" and edge.target.endswith(":Base")
    )
    evidence_by_id = {item.id: item for item in context.evidence}
    graph_call = next(
        edge for edge in context.knowledge_graph.edges if edge.type == "CALLS"
    )

    assert call.source == "api.py:Handler.handle"
    assert call.target == "service.py:execute"
    assert call.kind == "internal"
    assert call.resolution_status == "resolved"
    assert call.source_symbol_id and call.target_symbol_id
    assert call.evidence_id in evidence_by_id
    call_evidence = evidence_by_id[call.evidence_id]
    assert call_evidence.path == "api.py"
    assert call_evidence.line_start == 8
    assert call_evidence.extractor == "python-ast-call-binding"
    assert graph_call.evidence_ids == [call.evidence_id]
    assert graph_call.column_start is not None
    assert inheritance.resolution_status == "resolved"
    assert inheritance.source_symbol_id and inheritance.target_symbol_id
    assert inheritance.evidence_id in evidence_by_id
    assert all(
        edge.evidence_ids and set(edge.evidence_ids) <= evidence_by_id.keys()
        for edge in context.knowledge_graph.edges
        if edge.type in {"IMPORTS", "CALLS", "EXTENDS", "IMPLEMENTS", "ROUTES_TO"}
    )
    graph = context.knowledge_graph
    graph_node_ids = {node.id for node in graph.nodes}
    assert graph.schema_version == "1.0"
    assert graph.repository_id == "owner/repo"
    assert graph_node_ids == {node.id for node in repeated.knowledge_graph.nodes}
    assert {edge.id for edge in graph.edges} == {
        edge.id for edge in repeated.knowledge_graph.edges
    }
    assert all(edge.source in graph_node_ids and edge.target in graph_node_ids for edge in graph.edges)
    assert all(set(edge.evidence_ids) <= evidence_by_id.keys() for edge in graph.edges)
    assert all(
        node.symbol_id is None or node.id == node.symbol_id
        for node in graph.nodes
    )


def test_architecture_detects_subsystems_data_models_and_compose_topology(
    tmp_path: Path,
) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "project"
    (root / "frontend" / "src").mkdir(parents=True)
    (root / "backend" / "app" / "models").mkdir(parents=True)
    (root / "backend" / "app" / "routes").mkdir(parents=True)
    (root / "frontend" / "package.json").write_text(
        '{"name":"sample-web","dependencies":{"react":"19.0.0"}}',
        encoding="utf-8",
    )
    (root / "frontend" / "src" / "App.tsx").write_text(
        "export function App() { return null }\n", encoding="utf-8"
    )
    (root / "backend" / "app" / "models" / "user.py").write_text(
        "from sqlalchemy.orm import DeclarativeBase\n\n"
        "class Base(DeclarativeBase):\n    pass\n\n"
        "class User(Base):\n    __tablename__ = 'user'\n    id: int\n",
        encoding="utf-8",
    )
    (root / "backend" / "app" / "routes" / "users.py").write_text(
        "def list_users():\n    return []\n", encoding="utf-8"
    )
    (root / "docker-compose.yml").write_text(
        "services:\n"
        "  web:\n"
        "    build: ./frontend\n"
        "    depends_on:\n"
        "      - api\n"
        "  api:\n"
        "    build: ./backend\n"
        "    depends_on:\n"
        "      db:\n"
        "        condition: service_healthy\n"
        "  db:\n"
        "    image: postgres:16\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/architecture-fixture")
    understanding = context.project_understanding
    graph = context.knowledge_graph
    deployment = context.deployment_graph

    assert any(
        item.root_path == "frontend"
        and item.kind == "frontend"
        and item.package_manifest == "frontend/package.json"
        and item.resolution_status == "resolved"
        for item in understanding.subsystems
    )
    assert any(item.root_path == "backend" and item.kind == "backend" for item in understanding.subsystems)
    assert any(item.root_path == "backend/app/models" and item.kind == "data" for item in understanding.subsystems)
    assert [(item.name, item.technology) for item in understanding.database_models] == [
        ("User", "SQLAlchemy")
    ]
    assert any(node.type == "database_model" and node.label == "User" for node in graph.nodes)
    services = {
        resource.name: resource
        for resource in understanding.deployment_resources
        if resource.kind == "container_service"
    }
    assert set(services) == {"web", "api", "db"}
    assert services["web"].depends_on == ["api"]
    assert services["api"].depends_on == ["db"]
    service_nodes = {node.label: node.id for node in deployment.nodes if node.resource_kind == "container_service"}
    assert set(service_nodes) == {"web", "api", "db"}
    topology_edges = [edge for edge in deployment.edges if edge.type == "DEPENDS_ON"]
    assert {(edge.source, edge.target) for edge in topology_edges} == {
        (service_nodes["web"], service_nodes["api"]),
        (service_nodes["api"], service_nodes["db"]),
    }
    assert all(edge.evidence_ids and edge.line_start for edge in topology_edges)
    evidence_ids = {item.id for item in context.evidence}
    assert all(set(edge.evidence_ids) <= evidence_ids for edge in deployment.edges)


def test_execution_flow_resolves_frontend_route_handler_service_and_model(
    tmp_path: Path,
) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "execution-fixture"
    (root / "frontend").mkdir(parents=True)
    (root / "backend").mkdir()
    (root / "backend" / "models.py").write_text(
        "from sqlalchemy.orm import DeclarativeBase\n\n"
        "class Base(DeclarativeBase):\n    pass\n\n"
        "class User(Base):\n    __tablename__ = 'users'\n    id: int\n",
        encoding="utf-8",
    )
    (root / "backend" / "service.py").write_text(
        "from sqlalchemy.orm import Session\n"
        "from models import User\n\n"
        "def lookup(user_id: int):\n"
        "    return session.get(User, user_id)\n",
        encoding="utf-8",
    )
    (root / "backend" / "api.py").write_text(
        "from fastapi import FastAPI\n"
        "from service import lookup\n\n"
        "def unrelated_helper():\n    return None\n\n"
        "app = FastAPI()\n\n"
        "@app.get('/api/users/{user_id}')\n"
        "def get_user(user_id: int):\n"
        "    return lookup(user_id)\n",
        encoding="utf-8",
    )
    (root / "frontend" / "api.ts").write_text(
        "export async function loadUser(userId: string) {\n"
        "  return fetch(`/api/users/${userId}`)\n"
        "}\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/execution-fixture")
    understanding = context.project_understanding
    route = next(item for item in understanding.api_routes if item.path == "/api/users/{user_id}")
    route_symbol = next(
        item for item in context.symbol_index if item.symbol_id == route.handler_symbol_id
    )
    api_call = next(item for item in understanding.api_calls if item.matched_route_id == route.id)
    database_model = next(item for item in understanding.database_models if item.name == "User")
    access = next(
        item for item in understanding.database_accesses if item.model_id == database_model.id
    )
    resolved_call = next(
        item for item in context.dependencies
        if item.relation == "calls" and item.target.endswith(":lookup")
    )
    graph = context.knowledge_graph
    graph_nodes = {item.id: item for item in graph.nodes}
    graph_edges = graph.edges
    flow = next(item for item in context.execution_flows if item.name == "GET /api/users/{user_id}")
    flow_nodes = [item.node for item in flow.steps]
    evidence_ids = {item.id for item in context.evidence}

    assert route.framework == "FastAPI"
    assert route.resolution_status == "resolved"
    assert route_symbol.qualified_name == "get_user"
    assert route.line == 9
    assert api_call.method == "GET" and api_call.source_path == "frontend/api.ts"
    assert api_call.resolution_status == "resolved"
    assert api_call.source_symbol_id is not None
    assert resolved_call.resolution_status == "resolved"
    assert access.operation == "read" and access.source_path == "backend/service.py"
    assert access.evidence_id in evidence_ids
    assert route.id in flow_nodes and api_call.id in flow_nodes
    assert api_call.source_symbol_id in flow_nodes
    assert route_symbol.symbol_id in flow_nodes and database_model.id in flow_nodes
    assert flow_nodes.index(api_call.source_symbol_id) < flow_nodes.index(api_call.id)
    assert flow_nodes.index(api_call.id) < flow_nodes.index(route.id)
    assert flow_nodes.index(route.id) < flow_nodes.index(route_symbol.symbol_id)
    assert flow_nodes.index(route_symbol.symbol_id) < flow_nodes.index(resolved_call.target_symbol_id)
    assert flow_nodes.index(resolved_call.target_symbol_id) < flow_nodes.index(database_model.id)
    assert graph_nodes[route.id].type == "api_endpoint"
    assert graph_nodes[api_call.id].type == "http_operation"
    assert any(edge.source == route.id and edge.target == route_symbol.symbol_id and edge.type == "ROUTES_TO" for edge in graph_edges)
    assert any(edge.source == api_call.id and edge.target == route.id and edge.type == "ROUTES_TO" for edge in graph_edges)
    assert any(edge.source == access.source_symbol_id and edge.target == database_model.id and edge.type == "READS_FROM" for edge in graph_edges)
    assert all(edge.evidence_ids and set(edge.evidence_ids) <= evidence_ids for edge in graph_edges)


def test_execution_flow_does_not_match_unrelated_http_paths(tmp_path: Path) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "unmatched-fixture"
    root.mkdir()
    (root / "api.py").write_text(
        "from fastapi import FastAPI\n"
        "app = FastAPI()\n\n"
        "@app.get('/known')\n"
        "def known():\n    return 'ok'\n",
        encoding="utf-8",
    )
    (root / "client.ts").write_text(
        "export function load() { return fetch('/not-known') }\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/unmatched-fixture")

    call = context.project_understanding.api_calls[0]
    assert call.matched_route_id is None
    assert call.resolution_status == "unresolved"
    assert not any(step.node == call.id for flow in context.execution_flows for step in flow.steps)


def test_execution_flow_applies_router_and_include_prefixes(tmp_path: Path) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "router-prefix-fixture"
    root.mkdir()
    (root / "routes.py").write_text(
        "from fastapi import APIRouter\n"
        "router = APIRouter(prefix='/users')\n\n"
        "@router.get('/{user_id}')\n"
        "def get_user(user_id: int):\n    return user_id\n",
        encoding="utf-8",
    )
    (root / "main.py").write_text(
        "from fastapi import FastAPI\n"
        "from routes import router as users_router\n\n"
        "app = FastAPI()\n"
        "app.include_router(users_router, prefix='/v1')\n",
        encoding="utf-8",
    )
    (root / "client.ts").write_text(
        "export function loadUser() { return fetch('/v1/users/42') }\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/router-prefix-fixture")

    route = context.project_understanding.api_routes[0]
    call = context.project_understanding.api_calls[0]
    assert route.path == "/v1/users/{user_id}"
    assert call.matched_route_id == route.id
    assert call.resolution_status == "resolved"


def test_sqlite_inline_schema_and_accesses_are_linked_with_evidence(tmp_path: Path) -> None:
    from app.services.repository_intelligence import analyze_source_tree

    root = tmp_path / "sqlite-fixture"
    root.mkdir()
    (root / "store.py").write_text(
        "import sqlite3\n\n"
        "class Store:\n"
        "    def initialize(self):\n"
        "        self.connection.execute('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY)')\n\n"
        "    def get_user(self, user_id):\n"
        "        return self.connection.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()\n",
        encoding="utf-8",
    )
    files, _, _ = traverse_repository(root)
    context = analyze_source_tree(root, files, "owner/sqlite-fixture")

    model = next(item for item in context.project_understanding.database_models if item.name == "users")
    access = next(item for item in context.project_understanding.database_accesses if item.model_id == model.id)
    graph_edge = next(
        item for item in context.knowledge_graph.edges
        if item.type == "READS_FROM" and item.target == model.id
    )
    evidence_ids = {item.id for item in context.evidence}

    assert model.technology == "SQLite table (inline SQL)"
    assert access.operation == "read"
    assert access.source_path == "store.py"
    assert access.evidence_id in evidence_ids
    assert graph_edge.evidence_ids == [access.evidence_id]


def test_intelligence_endpoints_use_existing_ingestion_pipeline(monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient

    import app.routes.repository as repository_routes
    from app.main import app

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

    class FakeGitHubService:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return repository

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive(self, repository: GitHubRepository) -> bytes:
            return make_intelligence_archive()

    monkeypatch.setattr(repository_routes, "_github", FakeGitHubService())
    response = TestClient(app).post(
        "/api/repository/analyze",
        json={"url": repository.url},
    )
    assert response.status_code == 200
    assert response.json()["repository"]["intelligence"]["architecture"]["edges"]
    assert response.json()["repository"]["intelligence"]["knowledge_graph"]["nodes"]
    client = TestClient(app)
    graph = client.get("/api/repository/owner/repo/graph")
    dependencies = client.get("/api/repository/owner/repo/dependencies")
    context = client.get("/api/repository/owner/repo/context")
    knowledge_graph = client.get("/api/repository/owner/repo/knowledge-graph")
    deployment = client.get("/api/repository/owner/repo/deployment-graph")
    analysis = client.get("/api/repository/owner/repo")
    structure = client.get("/api/repository/owner/repo/structure")
    symbols = client.get("/api/repository/owner/repo/symbols", params={"q": "render"})
    assert (
        graph.status_code
        == dependencies.status_code
        == context.status_code
        == knowledge_graph.status_code
        == deployment.status_code
        == analysis.status_code
        == structure.status_code
        == symbols.status_code
        == 200
    )
    assert graph.json()["nodes"]
    assert knowledge_graph.json()["edges"]
    assert deployment.json()["schema_version"] == "1.0"
    assert analysis.json()["repository"]["full_name"] == "owner/repo"
    assert structure.json()["files"]
    assert symbols.json()
    assert all("symbol_id" in item and "qualified_name" in item for item in symbols.json())
