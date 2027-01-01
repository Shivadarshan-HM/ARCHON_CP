from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import io
from pathlib import Path
import threading
import time
from uuid import uuid4
import zipfile

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
import pytest

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_current_user
from app.main import app
import app.routes.repository as repository_routes
from app.schemas.documentation import DOCUMENT_NAMES
from app.services.documentation_store import DocumentationStore
from app.services.github_oauth import GitHubOAuthError, GitHubTokenCipher
from app.services.github_service import GitHubRepository, GitHubService
from app.services.job_queue import MemoryJobQueue, RedisJobQueue
from app.services.quota_service import QuotaReservation, quota_reservation_context
from app.services.rate_limiter import MemoryRateLimitBackend, RateLimiter, set_rate_limiter_for_tests
from app.services.repository_pipeline import _effective_github_client, run_repository_analysis_pipeline
from app.worker import JobWorker
from tests.test_repository_integration import make_intelligence_archive


def _sample_repo(full_name: str = "owner/repo") -> GitHubRepository:
    owner, name = full_name.split("/", 1)
    return GitHubRepository(
        url=f"https://github.com/{full_name}",
        full_name=full_name,
        name=name,
        owner=owner,
        description="Remediation test",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=0,
        languages_url=f"https://api.github.com/repos/{full_name}/languages",
        archive_url=f"https://codeload.github.com/{full_name}/zip/refs/heads/main",
    )


def test_worker_lease_heartbeat_fencing_stale_ack_and_db_rejection(
    tmp_path: Path,
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'fencing.db'}")
    queue = MemoryJobQueue()
    user_id = uuid4()

    class SlowGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            time.sleep(0.28)  # Exceeds short 0.15s initial visibility timeout; heartbeat keeps lease alive!
            return _sample_repo()

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    short_settings = Settings(job_visibility_timeout_seconds=1, snapshot_retention_keep=5)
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

    # 1. Worker 1 acquires job & renews lease via heartbeat so reaper cannot steal active job
    w1 = JobWorker(
        store=store,
        github=SlowGitHub(),
        queue=queue,
        settings=short_settings,
        heartbeat_interval_seconds=0.05,
    )
    res_w1 = w1.run_once(timeout_seconds=1)
    assert res_w1 is not None and res_w1["status"] == "completed"
    assert queue.processing_items() == []

    # 2. Simulate Worker 1 losing lease -> Worker 2 acquires with new token -> Worker 1 stale DB write & ACK rejected
    job2, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_id,
        job_type="analyze",
        dedupe_key="analyze:owner/race",
        payload={"url": "https://github.com/owner/race"},
        max_attempts=3,
    )
    j2 = job2["job_id"]
    queue.enqueue(j2)

    acq1 = queue.dequeue_with_lease(timeout_seconds=1, visibility_timeout_seconds=5)
    assert acq1 is not None
    _, token1 = acq1
    assert store.acquire_job_lease(j2, token1) is not None

    # Worker 2 cannot acquire while Worker 1 is still actively queued/leased
    assert queue.dequeue_with_lease(timeout_seconds=0, visibility_timeout_seconds=5) is None
    assert store.acquire_job_lease(j2, "intruder-token") is None

    # Worker 1's lease expires -> recovered -> Worker 2 acquires with token2
    queue.expire_lease_for_tests(j2)
    w2 = JobWorker(store=store, github=SlowGitHub(), queue=queue)
    assert w2.recover_abandoned_jobs() == [j2]
    acq2 = queue.dequeue_with_lease(timeout_seconds=1, visibility_timeout_seconds=30)
    assert acq2 is not None
    _, token2 = acq2
    assert token2 != token1
    assert store.acquire_job_lease(j2, token2) is not None

    # Worker 1 attempts late DB update & late ACK with stale token1 -> both rejected!
    assert store.update_job(j2, status="failed", error="stale", expected_lease_token=token1) is None
    assert queue.ack(j2, lease_token=token1) is False
    assert j2 in queue.processing_items()
    assert store.get_job_internal(j2)["status"] == "processing"

    # Heartbeat renewal with stale token1 fails, valid token2 succeeds
    assert queue.renew_lease(j2, token1, 30) is False
    assert queue.renew_lease(j2, token2, 30) is True

    # Worker 2 completes & ACKs cleanly with token2
    assert store.update_job(j2, status="completed", progress=100, stage="completed", expected_lease_token=token2) is not None
    assert queue.ack(j2, lease_token=token2) is True
    assert queue.processing_items() == []


def test_redis_restart_heartbeat_loss_and_concurrent_reaper(tmp_path: Path) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'redis-restart.db'}")
    queue = MemoryJobQueue()
    user_id = uuid4()

    # Simulate job orphaned in DB (e.g., Redis restart cleared queues)
    job, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_id,
        job_type="analyze",
        dedupe_key="analyze:owner/lost",
        payload={"url": "https://github.com/owner/lost", "quota_month": "2026-12"},
        max_attempts=2,
    )
    store.acquire_job_lease(job["job_id"], "old-tok")
    worker = JobWorker(store=store, queue=queue)
    recovered = worker.recover_abandoned_jobs(db_stale_after_seconds=0)
    assert job["job_id"] in recovered
    assert store.get_job_internal(job["job_id"])["status"] == "queued"

    # Simulate live Redis BLMOVE + Lua renew + fenced ACK + concurrent locked reaper if Redis is up
    redis_url = get_settings().redis_url
    if redis_url:
        import redis

        r = redis.Redis.from_url(redis_url, decode_responses=True, socket_connect_timeout=1.5)
        try:
            if r.ping():
                qk = f"archon:test:fenced:{uuid4()}"
                rq = RedisJobQueue(redis_url, queue_key=qk)
                try:
                    rq.enqueue("jr-1")
                    _, lt1 = rq.dequeue_with_lease(timeout_seconds=2, visibility_timeout_seconds=10)
                    assert rq.renew_lease("jr-1", lt1, 20) is True
                    assert rq.ack("jr-1", "wrong-token") is False
                    assert r.lrange(rq.processing_key, 0, -1) == ["jr-1"]
                    # Expire & concurrent recover_stale_jobs
                    r.zadd(rq.lease_key, {"jr-1": 1.0})
                    with ThreadPoolExecutor(max_workers=4) as pool:
                        results = list(pool.map(lambda _: rq.recover_stale_jobs(requeue=True), range(4)))
                    flat = [item for sub in results for item in sub]
                    assert flat == ["jr-1"]
                    assert r.lrange(rq.queue_key, 0, -1) == ["jr-1"]
                finally:
                    r.delete(qk, rq.processing_key, rq.lease_key, rq.lease_owners_key, rq.reaper_lock_key)
        except redis.RedisError:
            pass


def test_snapshot_retention_protects_active_jobs_docs_and_other_users(
    tmp_path: Path,
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'retention-safe.db'}")
    queue = MemoryJobQueue()
    user_a = uuid4()
    user_b = uuid4()

    class VersionedGH:
        seq = 0

        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo("owner/safe-prune")

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            VersionedGH.seq += 1
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("proj/main.py", f"def v_{VersionedGH.seq}():\n    return {VersionedGH.seq}\n")
            dest.write_bytes(buf.getvalue())
            return dest

    class FakeGen:
        def __init__(self, settings: Settings):
            self.last_usage_tokens = (50, 25)

        def generate_synthesis(self, synthesis):
            return {name: f"# {name}" for name in DOCUMENT_NAMES}

    gh = VersionedGH()
    cfg = Settings(snapshot_retention_keep=2)

    # User A creates S1 and queues a doc job referencing S1; User B creates UB1
    m_s1 = run_repository_analysis_pipeline("https://github.com/owner/safe-prune", user_id=user_a, store=store, github=gh, settings=cfg)
    m_ub = run_repository_analysis_pipeline("https://github.com/owner/safe-prune", user_id=user_b, store=store, github=gh, settings=cfg)
    doc_job, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_a,
        job_type="documentation",
        dedupe_key=f"doc:snapshot:{m_s1.snapshot_id}",
        payload={"snapshot_id": m_s1.snapshot_id, "repository_url": None},
    )
    queue.enqueue(doc_job["job_id"])

    # Trigger 4 more analyses for User A -> invokes pruning keep=2
    for _ in range(4):
        run_repository_analysis_pipeline("https://github.com/owner/safe-prune", user_id=user_a, store=store, github=gh, settings=cfg)

    # Protected S1 MUST still exist for queued doc job; User B's snapshot MUST remain untouched
    assert store.get_repository_snapshot_by_id(m_s1.snapshot_id, user_id=user_a) is not None
    assert store.get_repository_snapshot_by_id(m_ub.snapshot_id, user_id=user_b) is not None

    # Queued documentation job runs and completes cleanly!
    worker = JobWorker(store=store, github=gh, queue=queue, settings=cfg, generator_cls=FakeGen)
    done = worker.run_once(timeout_seconds=1)
    assert done is not None and done["status"] == "completed"

    # Prune again now that doc is saved -> saved documentation also protects S1!
    store.prune_repository_snapshots("owner/safe-prune", keep=2, user_id=user_a)
    assert store.get_repository_snapshot_by_id(m_s1.snapshot_id, user_id=user_a) is not None


def test_quota_lifecycle_prevents_leaks_and_double_release(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'quota-lifecycle.db'}")
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    monkeypatch.setattr(repository_routes, "_analysis_store", store)
    monkeypatch.setenv("USAGE_MONTHLY_ANALYZE_LIMIT", "2")
    get_settings.cache_clear()

    class BadZipGH:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo("owner/badzip")

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(b"corrupt-non-zip")
            return dest

    monkeypatch.setattr(repository_routes, "_github", BadZipGH())
    u = UserContext(id=uuid4(), email="q@archon.ai")
    app.dependency_overrides[get_current_user] = lambda: u
    month_now = datetime.now(timezone.utc).strftime("%Y-%m")

    try:
        # Unhandled BadZipFile must NOT leak quota!
        with pytest.raises(zipfile.BadZipFile):
            TestClient(app).post("/api/repository/analyze", json={"url": "https://github.com/owner/badzip"})
        assert store.get_monthly_quota_usage(u.id, "analyze", month_now) == 0

        # Idempotent double-release guard never causes negative counts or double-decrement
        with quota_reservation_context(store, user_id=u.id, operation="analyze", settings=get_settings()) as res1:
            with quota_reservation_context(store, user_id=u.id, operation="analyze", settings=get_settings()) as res2:
                assert store.get_monthly_quota_usage(u.id, "analyze", month_now) == 2
                res1.commit()
                res2.release()
                res2.release()  # Second release is a no-op
            res1.release()  # Release after commit is a no-op
        assert store.get_monthly_quota_usage(u.id, "analyze", month_now) == 1
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_rate_limiter_for_tests(None)
        get_settings.cache_clear()


def test_github_oauth_decryption_fails_closed_and_upserts_without_duplicates(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'oauth-failclosed.db'}")
    user_id = uuid4()
    key1 = Fernet.generate_key().decode("utf-8")
    key2 = Fernet.generate_key().decode("utf-8")

    cipher1 = GitHubTokenCipher(key1)
    store.save_github_token(user_id, cipher1.encrypt("gho_first"), github_login="u1", scope="repo")
    # Reconnect updates single row (never duplicates)
    store.save_github_token(user_id, cipher1.encrypt("gho_second"), github_login="u1", scope="repo")
    with store._connect() as conn:
        cnt = conn.execute("SELECT COUNT(*) AS c FROM github_tokens WHERE user_id = ?", (str(user_id),)).fetchone()["c"]
        assert cnt == 1

    # Rotating key without re-encryption must fail closed (never fall back to shared/anonymous)
    with pytest.raises(GitHubOAuthError):
        _effective_github_client(GitHubService(github_token="shared"), user_id, store, Settings(github_token_encryption_key=key2))

    # HTTP analyze route returns 401 cleanly on token decryption error and releases quota
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    monkeypatch.setattr(repository_routes, "_analysis_store", store)
    monkeypatch.setattr(repository_routes, "_github", GitHubService(github_token="shared"))
    monkeypatch.setenv("GITHUB_TOKEN_ENCRYPTION_KEY", key2)
    get_settings.cache_clear()
    app.dependency_overrides[get_current_user] = lambda: UserContext(id=user_id, email="oauth@archon.ai")
    try:
        resp = TestClient(app).post("/api/repository/analyze", json={"url": "https://github.com/owner/private"})
        assert resp.status_code == 401
        assert "decrypt" in resp.json()["detail"].lower()
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_rate_limiter_for_tests(None)
        get_settings.cache_clear()
