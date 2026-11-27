from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import documentation_cache_fingerprint
from tests.test_documentation import sample_metadata


def test_workspace_apis_use_persisted_repository_snapshot_and_documentation(
    monkeypatch, tmp_path: Path
) -> None:
    from app.routes import documentation as documentation_routes
    from app.routes import repository as repository_routes
    from app.routes import workspace as workspace_routes

    store = DocumentationStore(f"sqlite:///{tmp_path / 'workspace.db'}")
    metadata = sample_metadata(tmp_path)
    fingerprint = "workspace-fixture-fingerprint"
    snapshot_id = store.save_repository_snapshot(
        metadata.full_name,
        fingerprint,
        metadata.model_dump(mode="json"),
        {"main.py": "def run():\n    return True\n"},
    )
    metadata.snapshot_id = snapshot_id
    metadata.snapshot_fingerprint = fingerprint
    store.save_analysis(metadata.full_name, metadata.model_dump(mode="json"))
    documentation_id = "workspace-documentation"
    store.save(
        documentation_id,
        metadata.full_name,
        "completed",
        {"README.md": "# Persisted docs"},
        fingerprint=documentation_cache_fingerprint(fingerprint),
        snapshot_id=snapshot_id,
        source_fingerprint=fingerprint,
    )
    monkeypatch.setattr(workspace_routes, "store", store)
    monkeypatch.setattr(documentation_routes, "store", store)
    monkeypatch.setattr(repository_routes, "_analysis_store", store)

    client = TestClient(app)
    summary = client.get("/api/workspace/summary")
    assert summary.status_code == 200
    body = summary.json()
    assert body["unique_repository_count"] == 1
    assert body["analysis_snapshot_count"] == 1
    assert body["documentation_project_count"] == 1
    assert body["repositories"][0]["full_name"] == metadata.full_name
    assert body["repositories"][0]["latest_snapshot_id"] == snapshot_id
    assert body["repositories"][0]["documentation_available"] is True
    assert {item["kind"] for item in body["recent_activity"]} == {
        "analysis_completed",
        "documentation_generated",
    }

    repository_list = client.get("/api/workspace/repositories")
    assert repository_list.status_code == 200
    assert len(repository_list.json()) == 1

    history = client.get("/api/workspace/history")
    assert history.status_code == 200
    assert history.json()[0]["snapshot_id"] == snapshot_id
    assert history.json()[0]["documentation_available"] is True

    history_by_repository = client.get("/api/repository/owner/repo/history")
    assert history_by_repository.status_code == 200
    assert history_by_repository.json()[0]["snapshot_id"] == snapshot_id

    snapshot = client.get(
        f"/api/repository/owner/repo/snapshots/{snapshot_id}"
    )
    assert snapshot.status_code == 200
    assert snapshot.json()["repository"]["snapshot_id"] == snapshot_id

    excerpt = client.get(
        "/api/repository/owner/repo/source",
        params={"path": "main.py", "snapshot_id": snapshot_id},
    )
    assert excerpt.status_code == 200
    assert excerpt.json()["content"] == "def run():\n    return True"

    library = client.get("/api/documentation/library")
    assert library.status_code == 200
    assert library.json()[0]["id"] == documentation_id
    assert library.json()[0]["snapshot_id"] == snapshot_id

    for_snapshot = client.get(f"/api/documentation/by-snapshot/{snapshot_id}")
    assert for_snapshot.status_code == 200
    assert for_snapshot.json()["documents"][0]["content"] == "# Persisted docs"
    assert for_snapshot.json()["snapshot_id"] == snapshot_id


def test_workspace_starts_with_truthful_empty_persisted_counts(monkeypatch, tmp_path: Path) -> None:
    from app.routes import workspace as workspace_routes

    monkeypatch.setattr(
        workspace_routes,
        "store",
        DocumentationStore(f"sqlite:///{tmp_path / 'empty-workspace.db'}"),
    )
    response = TestClient(app).get("/api/workspace/summary")
    assert response.status_code == 200
    data = response.json()
    assert data["repositories"] == []
    assert data["recent_activity"] == []
    assert data["unique_repository_count"] == 0
    assert data["analysis_snapshot_count"] == 0
    assert data["documentation_project_count"] == 0
    assert data["workspace_name"] == "Personal Workspace"
