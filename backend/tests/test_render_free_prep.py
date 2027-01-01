from __future__ import annotations

import threading
import time
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import Settings
import app.main as main_mod
from app.core.auth import UserContext, get_current_user
from app.services.documentation_store import DocumentationStore
from app.services.github_service import GitHubRepository, GitHubService, RepositoryTooLargeError
from app.services.job_queue import MemoryJobQueue
from app.worker import EmbeddedWorkerController, JobWorker


def test_default_beta_limits_and_configurable_max_archive_bytes() -> None:
    cfg = Settings()
    assert cfg.enable_embedded_worker is False
    assert cfg.analysis_max_concurrency == 1
    assert cfg.max_archive_bytes == 30 * 1024 * 1024
    assert cfg.worker_recovery_interval_seconds == 300.0
    assert cfg.worker_idle_max_sleep_seconds == 30.0
    assert cfg.usage_monthly_analyze_limit == 25
    assert cfg.usage_monthly_documentation_limit == 10
    assert cfg.usage_monthly_ask_limit == 50

    gh_default = GitHubService()
    assert gh_default.max_archive_bytes == cfg.max_archive_bytes

    gh_custom = GitHubService(max_archive_bytes=12345)
    assert gh_custom.max_archive_bytes == 12345


def test_archive_too_large_error_explains_30mb_beta_limit(monkeypatch, tmp_path) -> None:
    class FakeLargeStreamResponse:
        status_code = 200
        headers = {"content-length": str(31 * 1024 * 1024)}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def iter_bytes(self, chunk_size: int = 65_536):
            return iter(())

    monkeypatch.setattr(httpx, "stream", lambda *args, **kwargs: FakeLargeStreamResponse())
    repo = GitHubRepository(
        url="https://github.com/owner/huge-repo",
        full_name="owner/huge-repo",
        name="huge-repo",
        owner="owner",
        description=None,
        default_branch="main",
        is_private=False,
        stars=0,
        forks=0,
        languages_url="",
        archive_url="https://codeload.github.com/owner/huge-repo/zip/refs/heads/main",
    )
    service = GitHubService()
    with pytest.raises(RepositoryTooLargeError) as exc_info:
        service.download_archive_to_file(repo, tmp_path / "huge.zip")
    msg = str(exc_info.value)
    assert "30 MB" in msg
    assert "smaller repository" in msg


def test_usage_summary_exposes_beta_quota_limits() -> None:
    uid = uuid4()
    main_mod.app.dependency_overrides[get_current_user] = lambda: UserContext(
        id=uid, email="beta-quota@example.com"
    )
    try:
        with TestClient(main_mod.app) as client:
            resp = client.get("/api/usage/summary")
            assert resp.status_code == 200
            limits = resp.json()["limits"]
            assert limits == {
                "monthly_analyze_limit": 25,
                "monthly_documentation_limit": 10,
                "monthly_ask_limit": 50,
            }
    finally:
        main_mod.app.dependency_overrides.clear()


def test_embedded_worker_controller_lifecycle_and_duplicate_prevention(tmp_path) -> None:
    controller = EmbeddedWorkerController()
    disabled = Settings(enable_embedded_worker=False, database_url=f"sqlite:///{tmp_path / 'a.db'}")
    assert controller.start(disabled) is False
    assert controller.is_running is False

    enabled = Settings(
        enable_embedded_worker=True,
        database_url=f"sqlite:///{tmp_path / 'b.db'}",
        redis_url="",
        job_poll_timeout_seconds=1,
        worker_idle_max_sleep_seconds=0.05,
    )
    started_instances: list[JobWorker] = []

    def _factory(*, settings: Settings) -> JobWorker:
        w = JobWorker(
            store=DocumentationStore(settings.database_url),
            queue=MemoryJobQueue(),
            settings=settings,
            idle_max_sleep_seconds=0.05,
        )
        started_instances.append(w)
        return w

    assert controller.start(enabled, worker_factory=_factory) is True
    assert controller.is_running is True
    # Duplicate startup attempt in same process must be rejected
    assert controller.start(enabled, worker_factory=_factory) is False
    assert len(started_instances) == 1

    controller.stop(timeout_seconds=2.0)
    assert controller.is_running is False
    assert started_instances[0]._stop_requested is True


def test_embedded_worker_skipped_when_standalone_env_set(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("ARCHON_STANDALONE_WORKER", "1")
    controller = EmbeddedWorkerController()
    enabled = Settings(
        enable_embedded_worker=True,
        database_url=f"sqlite:///{tmp_path / 'standalone.db'}",
    )
    assert controller.start(enabled) is False
    assert controller.is_running is False


def test_fastapi_lifespan_starts_and_stops_embedded_worker_gracefully(tmp_path) -> None:
    calls: list[str] = []

    class FakeController:
        def start(self, _settings=None) -> bool:
            calls.append("start")
            return True

        def stop(self, timeout_seconds: float = 5.0) -> None:
            calls.append(f"stop:{timeout_seconds}")

    with patch.object(main_mod, "_embedded_worker", FakeController()):
        with TestClient(main_mod.app) as client:
            resp = client.get("/api/health")
            assert resp.status_code == 200
            assert calls == ["start"]

    assert calls == ["start", "stop:5.0"]


def test_worker_recovery_interval_and_idle_backoff_wakeup(tmp_path) -> None:
    store = DocumentationStore(f"sqlite:///{tmp_path / 'backoff.db'}")
    queue = MemoryJobQueue()
    worker = JobWorker(
        store=store,
        queue=queue,
        recovery_interval_seconds=300.0,
        idle_max_sleep_seconds=2.0,
    )

    recover_calls = 0

    def _count_recover(db_stale_after_seconds=None):
        nonlocal recover_calls
        recover_calls += 1
        return []

    worker.recover_abandoned_jobs = _count_recover  # type: ignore[method-assign]

    run_calls = 0

    def _fake_dequeue(timeout_seconds=1, visibility_timeout_seconds=300):
        nonlocal run_calls
        run_calls += 1
        return None

    queue.dequeue_with_lease = _fake_dequeue  # type: ignore[method-assign]

    thread = threading.Thread(target=worker.run_forever, daemon=True)
    started = time.monotonic()
    thread.start()
    time.sleep(0.15)
    worker.stop()
    thread.join(timeout=1.5)
    elapsed = time.monotonic() - started

    assert not thread.is_alive()
    # Stop event should interrupt the 2s sleep immediately (< 1s)
    assert elapsed < 1.0
    # Recovery ran once at startup, not on every idle iteration
    assert recover_calls == 1
    assert worker._idle_sleep_seconds(0) == 0.0
    assert worker._idle_sleep_seconds(1) == 2.0
    assert worker._idle_sleep_seconds(10) == 2.0
