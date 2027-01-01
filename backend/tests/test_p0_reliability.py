from __future__ import annotations

import io
import json
from pathlib import Path
import tempfile
import time
from types import SimpleNamespace
from uuid import uuid4
import zipfile

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_current_user
from app.main import app
import app.routes.jobs as jobs_routes
import app.routes.repository as repository_routes
from app.schemas.documentation import DOCUMENT_NAMES
from app.services.bounded_cache import BoundedTTLCache
from app.services.documentation_store import DocumentationStore
from app.services.github_service import (
    GitHubRepository,
    GitHubService,
    RepositoryNetworkError,
    RepositoryNotFoundError,
    RepositoryTooLargeError,
)
from app.services.job_queue import MemoryJobQueue, RedisJobQueue, set_job_queue_for_tests
from app.services.rate_limiter import (
    MemoryRateLimitBackend,
    RateLimiter,
    RedisRateLimitBackend,
    set_rate_limiter_for_tests,
)
from app.services.repository_pipeline import run_repository_analysis_pipeline
from app.worker import JobWorker
from tests.test_repository_integration import make_intelligence_archive


def _sample_repo() -> GitHubRepository:
    return GitHubRepository(
        url="https://github.com/owner/repo",
        full_name="owner/repo",
        name="repo",
        owner="owner",
        description="Example repo",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=1,
        languages_url="https://api.github.com/repos/owner/repo/languages",
        archive_url="https://codeload.github.com/owner/repo/zip/refs/heads/main",
    )


def test_rate_limit_enforcement_and_independent_user_quotas(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    monkeypatch.setenv("RATE_LIMIT_ANALYZE_PER_USER", "2")
    monkeypatch.setenv("RATE_LIMIT_UNAUTHENTICATED_PER_IP", "50")
    get_settings.cache_clear()

    user_a = UserContext(id=uuid4(), email="a@archon.ai")
    user_b = UserContext(id=uuid4(), email="b@archon.ai")
    active_user = {"current": user_a}
    app.dependency_overrides[get_current_user] = lambda: active_user["current"]
    client = TestClient(app)

    try:
        # Use an invalid GitHub URL so the request exercises rate-limiting without network I/O
        r1 = client.post("/api/repository/analyze", json={"url": "https://gitlab.com/owner/repo"})
        r2 = client.post("/api/repository/analyze", json={"url": "https://gitlab.com/owner/repo"})
        r3 = client.post("/api/repository/analyze", json={"url": "https://gitlab.com/owner/repo"})

        assert r1.status_code == 400
        assert r2.status_code == 400
        assert r3.status_code == 429
        assert "Retry-After" in r3.headers
        assert int(r3.headers["Retry-After"]) >= 1
        assert r3.headers["X-RateLimit-Remaining"] == "0"

        # Separate user B maintains an independent quota
        active_user["current"] = user_b
        r_user_b = client.post("/api/repository/analyze", json={"url": "https://gitlab.com/owner/repo"})
        assert r_user_b.status_code == 400
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_rate_limiter_for_tests(None)
        get_settings.cache_clear()


def test_unauthenticated_ip_rate_limit_returns_429(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    monkeypatch.setenv("RATE_LIMIT_UNAUTHENTICATED_PER_IP", "2")
    get_settings.cache_clear()
    previous_override = app.dependency_overrides.pop(get_current_user, None)
    client = TestClient(app)
    try:
        r1 = client.post("/api/repository/analyze/jobs", json={"url": "https://github.com/owner/repo"})
        r2 = client.post("/api/repository/analyze/jobs", json={"url": "https://github.com/owner/repo"})
        r3 = client.post("/api/repository/analyze/jobs", json={"url": "https://github.com/owner/repo"})
        assert r1.status_code == 401
        assert r2.status_code == 401
        assert r3.status_code == 429
        assert "Retry-After" in r3.headers
    finally:
        if previous_override is not None:
            app.dependency_overrides[get_current_user] = previous_override
        set_rate_limiter_for_tests(None)
        get_settings.cache_clear()


def test_redis_distributed_rate_limit_and_job_queue() -> None:
    redis_url = get_settings().redis_url
    if not redis_url:
        pytest.skip("REDIS_URL is not configured")
    import redis

    client = redis.Redis.from_url(redis_url, decode_responses=True, socket_connect_timeout=1.5)
    try:
        client.ping()
    except redis.RedisError as exc:
        pytest.skip(f"Redis unreachable: {exc}")

    key = f"archon:test:rl:{uuid4()}"
    test_queue_key = f"archon:test:queue:{uuid4()}"
    b1 = RedisRateLimitBackend(redis_url)
    b2 = RedisRateLimitBackend(redis_url)
    try:
        d1 = b1.increment(key, limit=2, window_seconds=30)
        d2 = b2.increment(key, limit=2, window_seconds=30)
        d3 = b1.increment(key, limit=2, window_seconds=30)
        assert d1.allowed is True and d1.remaining == 1
        assert d2.allowed is True and d2.remaining == 0
        assert d3.allowed is False and d3.retry_after_seconds >= 1

        q1 = RedisJobQueue(redis_url, queue_key=test_queue_key)
        q2 = RedisJobQueue(redis_url, queue_key=test_queue_key)
        job_token = f"test-job-{uuid4()}"
        q1.enqueue(job_token)
        popped = q2.dequeue(timeout_seconds=2)
        assert popped == job_token
    finally:
        client.delete(key)
        client.delete(test_queue_key)


def test_job_creation_processing_polling_dedup_and_cross_user_isolation(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'jobs.db'}")
    queue = MemoryJobQueue()
    limiter = RateLimiter(backend=MemoryRateLimitBackend(), settings=get_settings())
    set_rate_limiter_for_tests(limiter)
    set_job_queue_for_tests(queue)
    monkeypatch.setattr(jobs_routes, "_store", store)

    user_a = UserContext(id=uuid4(), email="user-a@archon.ai")
    user_b = UserContext(id=uuid4(), email="user-b@archon.ai")
    active = {"user": user_a}
    app.dependency_overrides[get_current_user] = lambda: active["user"]
    client = TestClient(app)

    class FakeGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo()

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    class FakeGen:
        calls = 0

        def __init__(self, settings: Settings):
            pass

        def generate_synthesis(self, synthesis):
            FakeGen.calls += 1
            return {name: f"# {name}" for name in DOCUMENT_NAMES}

    try:
        # 1. Submit analyze job & verify deduplication while queued
        res1 = client.post("/api/repository/analyze/jobs", json={"url": "https://github.com/owner/repo"})
        res2 = client.post("/api/repository/analyze/jobs", json={"url": "https://github.com/owner/repo"})
        assert res1.status_code == 202
        assert res2.status_code == 202
        job_id = res1.json()["job_id"]
        assert res1.json()["status"] == "queued"
        assert res1.json()["deduplicated"] is False
        assert res2.json()["job_id"] == job_id
        assert res2.json()["deduplicated"] is True

        # 2. Cross-user polling rejected with 404
        active["user"] = user_b
        cross = client.get(f"/api/jobs/{job_id}")
        assert cross.status_code == 404

        # 3. Worker processes job to completion
        active["user"] = user_a
        worker = JobWorker(store=store, github=FakeGitHub(), queue=queue, generator_cls=FakeGen)
        processed = worker.run_once(timeout_seconds=1)
        assert processed is not None
        assert processed["status"] == "completed"
        assert processed["progress"] == 100
        snapshot_id = processed["result"]["snapshot_id"]

        polled = client.get(f"/api/jobs/{job_id}")
        assert polled.status_code == 200
        assert polled.json()["status"] == "completed"
        assert polled.json()["result"]["snapshot_id"] == snapshot_id

        # 4. Submit documentation job on snapshot & verify completion + deduplication
        doc_job_1 = client.post("/api/documentation/generate/jobs", json={"snapshot_id": snapshot_id})
        doc_job_2 = client.post("/api/documentation/generate/jobs", json={"snapshot_id": snapshot_id})
        assert doc_job_1.status_code == 202
        assert doc_job_2.json()["job_id"] == doc_job_1.json()["job_id"]
        assert doc_job_2.json()["deduplicated"] is True

        doc_done = worker.run_once(timeout_seconds=1)
        assert doc_done is not None
        assert doc_done["status"] == "completed"
        assert FakeGen.calls == 1
        assert doc_done["result"]["document_id"]
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        set_job_queue_for_tests(None)
        set_rate_limiter_for_tests(None)


def test_worker_retries_transient_failures_and_stops_on_permanent_errors(
    tmp_path: Path,
) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'retries.db'}")
    queue = MemoryJobQueue()
    user_id = uuid4()

    class FlakyGitHub:
        def __init__(self) -> None:
            self.attempts = 0

        def fetch_repository(self, url: str) -> GitHubRepository:
            self.attempts += 1
            if self.attempts < 2:
                raise RepositoryNetworkError("Temporary upstream 502")
            return _sample_repo()

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(make_intelligence_archive())
            return dest

    job, created = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_id,
        job_type="analyze",
        dedupe_key="analyze:owner/repo",
        payload={"url": "https://github.com/owner/repo"},
        max_attempts=3,
    )
    assert created is True
    queue.enqueue(job["job_id"])

    worker = JobWorker(store=store, github=FlakyGitHub(), queue=queue)
    first_try = worker.run_once(timeout_seconds=1)
    assert first_try is not None
    assert first_try["status"] == "queued"
    assert first_try["attempts"] == 1
    assert "Temporary upstream 502" in (first_try["error"] or "")

    second_try = worker.run_once(timeout_seconds=1)
    assert second_try is not None
    assert second_try["status"] == "completed"
    assert second_try["attempts"] == 2

    # Permanent error should fail immediately without re-queueing
    class MissingGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            raise RepositoryNotFoundError("Repository does not exist")

    perm_job, _ = store.create_or_get_job(
        job_id=str(uuid4()),
        user_id=user_id,
        job_type="analyze",
        dedupe_key="analyze:owner/missing",
        payload={"url": "https://github.com/owner/missing"},
        max_attempts=3,
    )
    queue.enqueue(perm_job["job_id"])
    perm_worker = JobWorker(store=store, github=MissingGitHub(), queue=queue)
    failed = perm_worker.run_once(timeout_seconds=1)
    assert failed is not None
    assert failed["status"] == "failed"
    assert failed["attempts"] == 1
    assert queue.dequeue(timeout_seconds=0) is None


def test_streaming_archive_download_enforces_size_limit_and_cleans_temp_files(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    chunks = [b"A" * 4096, b"B" * 4096, b"C" * 4096]  # 12 KB without Content-Length header

    class FakeStreamResponse:
        status_code = 200
        headers: dict[str, str] = {}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def iter_bytes(self, chunk_size: int = 65_536):
            for chunk in chunks:
                yield chunk

    monkeypatch.setattr(httpx, "stream", lambda *args, **kwargs: FakeStreamResponse())

    service = GitHubService(max_archive_bytes=5_000)
    target = tmp_path / "streamed.zip"
    with pytest.raises(RepositoryTooLargeError):
        service.download_archive_to_file(_sample_repo(), target)
    assert not target.exists()

    # Verify temporary directories created by pipeline are removed even when analysis fails
    before_dirs = set(Path(tempfile.gettempdir()).glob("archon-archive-*"))

    class FailingExtractGitHub:
        def fetch_repository(self, url: str) -> GitHubRepository:
            return _sample_repo()

        def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
            return {"Python": 100}

        def download_archive_to_file(self, repository: GitHubRepository, dest: Path) -> Path:
            dest.write_bytes(b"not-a-valid-zip-file")
            return dest

    store = DocumentationStore(f"sqlite:///{tmp_path / 'cleanup.db'}")
    with pytest.raises(zipfile.BadZipFile):
        run_repository_analysis_pipeline(
            "https://github.com/owner/repo",
            user_id=uuid4(),
            store=store,
            github=FailingExtractGitHub(),
        )
    after_dirs = set(Path(tempfile.gettempdir()).glob("archon-archive-*"))
    assert after_dirs == before_dirs


def test_bounded_cache_eviction_and_ttl() -> None:
    cache = BoundedTTLCache(max_entries=2, ttl_seconds=1)
    cache["a"] = 1
    cache["b"] = 2
    assert "a" in cache  # promotes 'a' to most-recently-used
    cache["c"] = 3  # evicts 'b'
    assert "b" not in cache
    assert "a" in cache and "c" in cache

    time.sleep(1.1)
    assert len(cache) == 0
    assert isinstance(repository_routes._analyses, BoundedTTLCache)
