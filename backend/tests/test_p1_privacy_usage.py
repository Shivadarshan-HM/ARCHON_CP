from __future__ import annotations

import json
import logging
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_current_user
from app.core.logging_utils import StructuredJsonFormatter, log_operation, redact_sensitive_data
from app.main import app
import app.routes.documentation as documentation_routes
import app.routes.github_oauth as github_oauth_routes
import app.routes.repository as repository_routes
import app.routes.usage as usage_routes
import app.routes.workspace as workspace_routes
from app.schemas.documentation import DOCUMENT_NAMES
from app.schemas.repository import RepositoryAnalyzeRequest
from app.services.documentation_store import DocumentationStore
from app.services.github_oauth import GitHubOAuthConfigError, GitHubTokenCipher, complete_oauth_callback, get_decrypted_user_github_token
from app.services.github_service import GitHubRepository, GitHubService, RepositoryNetworkError
from app.services.job_queue import MemoryJobQueue, RedisJobQueue, set_job_queue_for_tests
from app.services.rate_limiter import MemoryRateLimitBackend, RateLimiter, RedisRateLimitBackend, set_rate_limiter_for_tests
from app.services.repository_pipeline import _effective_github_client
from app.worker import JobWorker
from tests.test_repository_integration import make_intelligence_archive


def _sample_repo(full_name: str = "owner/repo") -> GitHubRepository:
    owner, name = full_name.split("/", 1)
    return GitHubRepository(
        url=f"https://github.com/{full_name}",
        full_name=full_name,
        name=name,
        owner=owner,
        description="Private or public sample",
        default_branch="main",
        is_private=True,
        stars=1,
        forks=0,
        languages_url=f"https://api.github.com/repos/{full_name}/languages",
        archive_url=f"https://codeload.github.com/{full_name}/zip/refs/heads/main",
    )


def test_missing_and_invalid_user_context_rejected() -> None:
    req = RepositoryAnalyzeRequest(url="https://github.com/owner/repo")
    with pytest.raises(HTTPException) as exc_missing:
        repository_routes.analyze(req, user=None)  # type: ignore[arg-type]
    assert exc_missing.value.status_code == 401

    with pytest.raises(HTTPException) as exc_invalid:
        repository_routes.analyze(req, user="00000000-0000-0000-0000-000000000000")  # type: ignore[arg-type]
    assert exc_invalid.value.status_code == 401

    prev = app.dependency_overrides.pop(get_current_user, None)
    try:
        unauth = TestClient(app).post("/api/repository/analyze", json={"url": "https://github.com/owner/repo"})
        assert unauth.status_code == 401
        invalid = TestClient(app).post(
            "/api/repository/analyze",
            json={"url": "https://github.com/owner/repo"},
            headers={"Authorization": "Bearer not-a-valid-jwt"},
        )
        assert invalid.status_code == 401
    finally:
        if prev is not None:
            app.dependency_overrides[get_current_user] = prev


def test_production_redis_fails_safely_when_unavailable_or_unconfigured() -> None:
    prod_empty = Settings(environment="production", redis_url="")
    with pytest.raises(RuntimeError, match="REDIS_URL"):
        RateLimiter(settings=prod_empty)

    limiter_bad = RedisRateLimitBackend("redis://127.0.0.1:6399/0", fail_closed=True)
    with pytest.raises(HTTPException) as exc_rl:
        limiter_bad.increment("archon:test:prod", limit=5, window_seconds=60)
    assert exc_rl.value.status_code == 503

    queue_bad = RedisJobQueue("redis://127.0.0.1:6399/0", fail_closed=True)
    with pytest.raises(RuntimeError, match="Redis"):
        queue_bad.enqueue("job-123")


def test_ownership_checked_deletion_and_cross_tenant_rejection(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'privacy.db'}")
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)

    monkeypatch.setattr(repository_routes, "_analysis_store", store)
    monkeypatch.setattr(documentation_routes, "store", store)
    monkeypatch.setattr(workspace_routes, "store", store)

    class FakeGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo("owner/private-app")

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    class FakeGen:
        def __init__(self, settings: Settings):
            self.last_usage_tokens = (120, 45)

        def generate_synthesis(self, synthesis):
            return {name: f"# {name}" for name in DOCUMENT_NAMES}

    monkeypatch.setattr(repository_routes, "_github", FakeGitHub())
    monkeypatch.setattr(documentation_routes, "github", FakeGitHub())
    monkeypatch.setattr(documentation_routes, "GeminiDocumentationGenerator", FakeGen)

    user_a = UserContext(id=uuid4(), email="owner@archon.ai")
    user_b = UserContext(id=uuid4(), email="other@archon.ai")
    active = {"user": user_a}
    app.dependency_overrides[get_current_user] = lambda: active["user"]
    client = TestClient(app)

    try:
        res = client.post("/api/repository/analyze", json={"url": "https://github.com/owner/private-app"})
        assert res.status_code == 200
        snapshot_id = res.json()["repository"]["snapshot_id"]

        doc_res = client.post("/api/documentation/generate", json={"snapshot_id": snapshot_id})
        assert doc_res.status_code == 201
        doc_id = doc_res.json()["id"]

        # User B cannot delete User A's snapshot, repository, or documentation
        active["user"] = user_b
        assert client.delete(f"/api/repository/owner/private-app/snapshots/{snapshot_id}").status_code == 404
        assert client.delete("/api/repository/owner/private-app").status_code == 404
        assert client.delete(f"/api/documentation/{doc_id}").status_code == 404

        # User A still has full access
        active["user"] = user_a
        assert client.get(f"/api/repository/owner/private-app/source", params={"path": "main.py", "snapshot_id": snapshot_id}).status_code == 200

        # User A deletes snapshot -> snapshot, excerpt, and linked documentation are gone
        del_snap = client.delete(f"/api/repository/owner/private-app/snapshots/{snapshot_id}")
        assert del_snap.status_code == 200
        assert del_snap.json()["deleted"] is True
        assert client.get(f"/api/repository/owner/private-app/snapshots/{snapshot_id}").status_code == 404
        assert client.get(f"/api/repository/owner/private-app/source", params={"path": "main.py", "snapshot_id": snapshot_id}).status_code == 404
        assert client.get(f"/api/documentation/{doc_id}").status_code == 404

        # Analyze again then test workspace bulk deletion safeguard & cleanup
        res2 = client.post("/api/repository/analyze", json={"url": "https://github.com/owner/private-app"})
        assert res2.status_code == 200
        assert client.delete("/api/workspace").status_code == 400
        ws_del = client.delete("/api/workspace?confirm=true")
        assert ws_del.status_code == 200
        assert ws_del.json()["deleted"] is True
        assert client.get("/api/repository/owner/private-app/snapshots/" + res2.json()["repository"]["snapshot_id"]).status_code == 404
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_rate_limiter_for_tests(None)


def test_github_oauth_state_encryption_and_user_isolation(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'oauth.db'}")
    fernet_key = Fernet.generate_key().decode("utf-8")
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_ID", "gh-client-123")
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_SECRET", "gh-secret-456")
    monkeypatch.setenv("GITHUB_TOKEN_ENCRYPTION_KEY", fernet_key)
    get_settings.cache_clear()
    monkeypatch.setattr(github_oauth_routes, "_store", store)

    # Missing encryption key fails closed
    with pytest.raises(GitHubOAuthConfigError):
        GitHubTokenCipher("")

    user_a = UserContext(id=uuid4(), email="a@archon.ai")
    user_b = UserContext(id=uuid4(), email="b@archon.ai")
    active = {"user": user_a}
    app.dependency_overrides[get_current_user] = lambda: active["user"]
    client = TestClient(app)

    class FakeHttp:
        @staticmethod
        def post(url, **_kwargs):
            return SimpleNamespace(
                status_code=200,
                json=lambda: {"access_token": "gho_supersecret_user_a_token", "scope": "repo"},
            )

        @staticmethod
        def get(url, **_kwargs):
            return SimpleNamespace(status_code=200, json=lambda: {"login": "octocat-a"})

    try:
        auth_res = client.post("/api/github/oauth/authorize", json={"include_private_repos": True})
        assert auth_res.status_code == 200
        state = auth_res.json()["state"]
        assert "github.com/login/oauth/authorize" in auth_res.json()["authorize_url"]

        # Cross-user state callback attempt fails
        with pytest.raises(Exception, match="Invalid, expired, or mismatched"):
            complete_oauth_callback(
                code="code-1",
                state=state,
                user_id=user_b.id,
                store=store,
                settings=get_settings(),
                http_client=FakeHttp,
            )

        # User A consumes valid state; state cannot be replayed
        result = complete_oauth_callback(
            code="code-1",
            state=state,
            user_id=user_a.id,
            store=store,
            settings=get_settings(),
            http_client=FakeHttp,
        )
        assert result == {"connected": True, "github_login": "octocat-a", "scope": "repo"}
        with pytest.raises(Exception, match="Invalid, expired, or mismatched"):
            complete_oauth_callback(
                code="code-1",
                state=state,
                user_id=user_a.id,
                store=store,
                settings=get_settings(),
                http_client=FakeHttp,
            )

        # Token is encrypted at rest and never exposed to status endpoint or other user
        raw_record = store.get_github_token(user_a.id)
        assert raw_record is not None
        assert "gho_supersecret_user_a_token" not in raw_record["encrypted_token"]
        assert get_decrypted_user_github_token(user_a.id, store, get_settings()) == "gho_supersecret_user_a_token"
        assert get_decrypted_user_github_token(user_b.id, store, get_settings()) is None

        status_a = client.get("/api/github/oauth/status")
        assert status_a.status_code == 200
        assert status_a.json()["connected"] is True
        assert status_a.json()["github_login"] == "octocat-a"
        assert "gho_supersecret" not in json.dumps(status_a.json())

        # Effective GitHub client attaches User A token only for User A
        base_client = GitHubService(github_token="")
        eff_a = _effective_github_client(base_client, user_a.id, store, get_settings())
        eff_b = _effective_github_client(base_client, user_b.id, store, get_settings())
        assert eff_a.github_token == "gho_supersecret_user_a_token"
        assert eff_b.github_token == ""

        # Disconnect revokes token cleanly
        active["user"] = user_a
        disc = client.delete("/api/github/oauth/disconnect")
        assert disc.status_code == 200
        assert disc.json()["token_removed"] is True
        assert store.get_github_token(user_a.id) is None
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        get_settings.cache_clear()


def test_usage_metering_deduplicates_job_retries_and_isolates_users(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'usage.db'}")
    queue = MemoryJobQueue()
    set_job_queue_for_tests(queue)
    monkeypatch.setattr(usage_routes, "_store", store)

    user_a = UserContext(id=uuid4(), email="u-a@archon.ai")
    user_b = UserContext(id=uuid4(), email="u-b@archon.ai")

    class FlakyOnceGitHub:
        def __init__(self) -> None:
            self.calls = 0

        def fetch_repository(self, url: str) -> GitHubRepository:
            self.calls += 1
            if self.calls == 1:
                raise RepositoryNetworkError("Transient glitch")
            return _sample_repo("owner/repo")

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    job, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_a.id,
        job_type="analyze",
        dedupe_key="analyze:owner/repo",
        payload={"url": "https://github.com/owner/repo"},
        max_attempts=3,
    )
    queue.enqueue(job["job_id"])
    worker = JobWorker(store=store, github=FlakyOnceGitHub(), queue=queue)
    worker.run_once(timeout_seconds=1)  # transient retry (does not record usage)
    done = worker.run_once(timeout_seconds=1)  # completes
    assert done is not None and done["status"] == "completed"

    # Re-processing identical job_id must not double-bill usage
    assert (
        store.record_usage_event(
            event_id=str(uuid4()),
            user_id=user_a.id,
            operation="analyze",
            status="completed",
            idempotency_key=job["job_id"],
            repository_id="owner/repo",
        )
        is False
    )

    # Unauthenticated request rejected
    prev = app.dependency_overrides.pop(get_current_user, None)
    try:
        assert TestClient(app).get("/api/usage/summary").status_code == 401
    finally:
        if prev is not None:
            app.dependency_overrides[get_current_user] = prev

    active = {"user": user_a}
    app.dependency_overrides[get_current_user] = lambda: active["user"]
    client = TestClient(app)
    try:
        sum_a = client.get("/api/usage/summary")
        assert sum_a.status_code == 200
        assert sum_a.json()["analyze_total"] == 1
        assert sum_a.json()["completed_total"] == 1
        assert sum_a.json()["failed_total"] == 0

        active["user"] = user_b
        sum_b = client.get("/api/usage/summary")
        assert sum_b.status_code == 200
        assert sum_b.json()["analyze_total"] == 0
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_job_queue_for_tests(None)


def test_structured_logging_and_sensitive_data_redaction() -> None:
    redacted = redact_sensitive_data(
        {
            "api_key": "AIzaSyFakeSecretKey1234567890abcdef",
            "access_token": "gho_supersecret1234567890",
            "source_code": "SECRET = 'private-code'",
            "msg": "Bearer eyJabc123.token and password=mySecret123",
        }
    )
    assert redacted["api_key"] == "[REDACTED]"
    assert redacted["access_token"] == "[REDACTED]"
    assert redacted["source_code"] == "[REDACTED]"
    assert "eyJabc123" not in redacted["msg"]
    assert "mySecret123" not in redacted["msg"]

    records: list[str] = []

    class CaptureHandler(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            records.append(self.format(record))

    test_logger = logging.getLogger("archon.test.structured")
    handler = CaptureHandler()
    handler.setFormatter(StructuredJsonFormatter())
    test_logger.handlers = [handler]
    test_logger.setLevel(logging.INFO)
    test_logger.propagate = False

    log_operation(
        test_logger,
        operation="worker.analyze",
        outcome="failed",
        duration_ms=42.5,
        request_id="req-99",
        job_id="job-88",
        user_id="user-77",
        error_category="RepositoryNetworkError",
        message="Failed with token ghp_1234567890abcdefghij and AIzaSySecretKey123456789012345",
    )
    parsed = json.loads(records[0])
    assert parsed["request_id"] == "req-99"
    assert parsed["job_id"] == "job-88"
    assert parsed["user_id"] == "user-77"
    assert parsed["operation"] == "worker.analyze"
    assert parsed["duration_ms"] == 42.5
    assert parsed["outcome"] == "failed"
    assert parsed["error_category"] == "RepositoryNetworkError"
    assert "ghp_1234567890" not in parsed["message"]
    assert "AIzaSySecret" not in parsed["message"]
