from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import io
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import zipfile

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
import pytest

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_current_user
from app.main import app, check_readiness_dependencies
import app.routes.github_oauth as github_oauth_routes
import app.routes.jobs as jobs_routes
import app.routes.repository as repository_routes
from app.services.documentation_store import DocumentationStore
from app.services.github_service import GitHubRepository, RepositoryNetworkError
from app.services.job_queue import MemoryJobQueue, RedisJobQueue, set_job_queue_for_tests
from app.services.quota_service import reserve_monthly_quota_or_raise
from app.services.rate_limiter import MemoryRateLimitBackend, RateLimiter, set_rate_limiter_for_tests
from app.services.repository_pipeline import run_repository_analysis_pipeline
from app.worker import JobWorker
from tests.test_repository_integration import make_intelligence_archive


def _sample_repo(full_name: str = "owner/repo") -> GitHubRepository:
    owner, name = full_name.split("/", 1)
    return GitHubRepository(
        url=f"https://github.com/{full_name}",
        full_name=full_name,
        name=name,
        owner=owner,
        description="Sample",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=0,
        languages_url=f"https://api.github.com/repos/{full_name}/languages",
        archive_url=f"https://codeload.github.com/{full_name}/zip/refs/heads/main",
    )


def test_blmove_worker_crash_recovery_duplicate_delivery_and_redis(
    tmp_path: Path,
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'worker-recovery.db'}")
    queue = MemoryJobQueue()
    user_id = uuid4()

    class GoodGitHub:
        calls = 0

        def fetch_repository(self, url: str) -> GitHubRepository:
            GoodGitHub.calls += 1
            return _sample_repo()

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    job, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_id,
        job_type="analyze",
        dedupe_key="analyze:owner/repo",
        payload={"url": "https://github.com/owner/repo"},
        max_attempts=3,
    )
    job_id = job["job_id"]
    queue.enqueue(job_id)

    # Simulate worker dequeuing (BLMOVE pending -> processing) and then crashing (SIGKILL/OOM) before ACK
    dequeued = queue.dequeue(timeout_seconds=1, visibility_timeout_seconds=10)
    assert dequeued == job_id
    assert job_id in queue.processing_items()
    store.update_job(job_id, status="processing", attempts=1, stage="downloading_archive")

    # Expire lease to simulate visibility timeout elapsed after crash
    queue.expire_lease_for_tests(job_id)
    worker = JobWorker(store=store, github=GoodGitHub(), queue=queue)
    recovered = worker.recover_abandoned_jobs()
    assert recovered == [job_id]
    assert store.get_job_internal(job_id)["status"] == "queued"

    # Second concurrent reaper finds nothing left to double-recover
    assert worker.recover_abandoned_jobs() == []

    # Worker picks up recovered job and completes cleanly
    completed = worker.run_once(timeout_seconds=1)
    assert completed is not None
    assert completed["status"] == "completed"
    assert queue.processing_items() == []
    calls_before_dup = GoodGitHub.calls

    # At-least-once duplicate delivery of completed job ACKs without re-running or double-billing
    queue.enqueue(job_id)
    dup_handled = worker.run_once(timeout_seconds=1)
    assert dup_handled is not None and dup_handled["status"] == "completed"
    assert GoodGitHub.calls == calls_before_dup
    assert store.get_usage_summary(user_id)["totals"]["analyze_total"] == 1

    # Also test live Redis BLMOVE/ACK/recovery when Redis is reachable
    redis_url = get_settings().redis_url
    if redis_url:
        import redis

        r = redis.Redis.from_url(redis_url, decode_responses=True, socket_connect_timeout=1.5)
        try:
            if r.ping():
                q_key = f"archon:test:blmove:{uuid4()}"
                rq = RedisJobQueue(redis_url, queue_key=q_key)
                try:
                    rq.enqueue("job-r1")
                    popped = rq.dequeue(timeout_seconds=2, visibility_timeout_seconds=0)
                    assert popped == "job-r1"
                    assert r.lrange(rq.processing_key, 0, -1) == ["job-r1"]
                    # Expired lease (visibility_timeout_seconds=0 -> <= now) recovered cleanly once
                    r.zadd(rq.lease_key, {"job-r1": 1.0})
                    rec = rq.recover_stale_jobs()
                    assert rec == ["job-r1"]
                    assert r.lrange(rq.processing_key, 0, -1) == []
                finally:
                    r.delete(q_key, rq.processing_key, rq.lease_key, rq.reaper_lock_key)
        except redis.RedisError:
            pass


def test_github_oauth_post_callback_and_error_handling(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'oauth-cb.db'}")
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_ID", "cid-1")
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_SECRET", "sec-1")
    monkeypatch.setenv("GITHUB_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode("utf-8"))
    get_settings.cache_clear()
    monkeypatch.setattr(github_oauth_routes, "_store", store)

    import httpx

    monkeypatch.setattr(
        httpx,
        "post",
        lambda *_args, **_kwargs: SimpleNamespace(
            status_code=200,
            json=lambda: {"access_token": "gho_cb_secret_token", "scope": "repo"},
        ),
    )
    monkeypatch.setattr(
        httpx,
        "get",
        lambda *_args, **_kwargs: SimpleNamespace(
            status_code=200,
            json=lambda: {"login": "octo-cb"},
        ),
    )

    user_a = UserContext(id=uuid4(), email="cb@archon.ai")
    app.dependency_overrides[get_current_user] = lambda: user_a
    client = TestClient(app)
    try:
        auth = client.post("/api/github/oauth/authorize", json={"include_private_repos": True})
        assert auth.status_code == 200
        state = auth.json()["state"]

        # Valid POST callback exchanges code cleanly without leaking token
        cb = client.post("/api/github/oauth/callback", json={"code": "gh-code-1", "state": state})
        assert cb.status_code == 200
        assert cb.json()["connected"] is True
        assert cb.json()["github_login"] == "octo-cb"
        assert "gho_cb_secret_token" not in cb.text

        # Replaying the state fails cleanly
        replay = client.post("/api/github/oauth/callback", json={"code": "gh-code-1", "state": state})
        assert replay.status_code == 400
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        get_settings.cache_clear()


def test_concurrent_monthly_quota_reservations_release_and_month_boundary(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'quotas.db'}")
    user_id = uuid4()
    settings = Settings(usage_monthly_analyze_limit=3)
    dec_time = datetime(2026, 12, 15, tzinfo=timezone.utc)
    jan_time = datetime(2027, 1, 1, tzinfo=timezone.utc)

    def attempt_reserve(_idx: int) -> bool:
        try:
            reserve_monthly_quota_or_raise(
                store,
                user_id=user_id,
                operation="analyze",
                settings=settings,
                now=dec_time,
            )
            return True
        except Exception:
            return False

    with ThreadPoolExecutor(max_workers=8) as pool:
        outcomes = list(pool.map(attempt_reserve, range(8)))

    assert outcomes.count(True) == 3
    assert outcomes.count(False) == 5
    assert store.get_monthly_quota_usage(user_id, "analyze", "2026-12") == 3

    # New month gets fresh quota immediately
    jan_month = reserve_monthly_quota_or_raise(
        store,
        user_id=user_id,
        operation="analyze",
        settings=settings,
        now=jan_time,
    )
    assert jan_month == "2027-01"
    assert store.get_monthly_quota_usage(user_id, "analyze", "2027-01") == 1

    # Invalid URL releases route quota cleanly
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    monkeypatch.setattr(repository_routes, "_analysis_store", store)
    monkeypatch.setenv("USAGE_MONTHLY_ANALYZE_LIMIT", "1")
    get_settings.cache_clear()
    u2 = UserContext(id=uuid4(), email="quota@archon.ai")
    app.dependency_overrides[get_current_user] = lambda: u2
    try:
        bad = TestClient(app).post("/api/repository/analyze", json={"url": "https://gitlab.com/a/b"})
        assert bad.status_code == 400
        month_now = datetime.now(timezone.utc).strftime("%Y-%m")
        assert store.get_monthly_quota_usage(u2.id, "analyze", month_now) == 0
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_rate_limiter_for_tests(None)
        get_settings.cache_clear()


def test_health_readiness_dependency_failure_and_cors_validation(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # Liveness always 200
    assert TestClient(app).get("/api/health/live").status_code == 200

    # Unreachable Redis returns not_ready without leaking connection string
    bad_redis = Settings(
        database_url=f"sqlite:///{tmp_path / 'ready.db'}",
        redis_url="redis://127.0.0.1:6399/0",
        environment="production",
    )
    ready, checks = check_readiness_dependencies(bad_redis)
    assert ready is False
    assert checks["database"] == "ok"
    assert checks["redis"] == "error"

    monkeypatch.setattr("app.main.check_readiness_dependencies", lambda _s=None: (False, {"database": "ok", "redis": "error"}))
    resp = TestClient(app).get("/api/health/ready")
    assert resp.status_code == 503
    assert resp.json() == {"status": "not_ready", "checks": {"database": "ok", "redis": "error"}}

    # CORS validation & multi-origin parsing
    parsed = Settings(cors_origins="https://app.archon.dev/, https://preview-1.vercel.app").parsed_cors_origins
    assert parsed == ["https://app.archon.dev", "https://preview-1.vercel.app"]

    with pytest.raises(ValueError, match="Wildcard"):
        _ = Settings(environment="production", cors_origins="*").parsed_cors_origins

    # Rejected unapproved origin has no ACAO header
    unapproved = TestClient(app).get("/api/health", headers={"Origin": "https://evil.example.com"})
    assert "access-control-allow-origin" not in unapproved.headers


def test_snapshot_retention_pruning(tmp_path: Path) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'retention.db'}")
    user_id = uuid4()

    class VersionedGitHub:
        def __init__(self) -> None:
            self.seq = 0

        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo("owner/prune-repo")

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            self.seq += 1
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("proj/main.py", f"def run_{self.seq}():\n    return {self.seq}\n")
            dest.write_bytes(buf.getvalue())
            return dest

    gh = VersionedGitHub()
    cfg = Settings(snapshot_retention_keep=3)
    for _ in range(5):
        run_repository_analysis_pipeline(
            "https://github.com/owner/prune-repo",
            user_id=user_id,
            store=store,
            github=gh,
            settings=cfg,
        )
    remaining = store.list_repository_snapshots("owner/prune-repo", limit=20, user_id=user_id)
    assert len(remaining) == 3
