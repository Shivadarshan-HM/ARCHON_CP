from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
import os
import signal
import threading
import time
from typing import Any
from uuid import UUID, uuid4

from app.config import Settings, get_settings
from app.core.logging_utils import StructuredJsonFormatter, log_operation
from app.services.documentation_generator import (
    DocumentationGenerationError,
    GeminiDocumentationGenerator,
)
from app.services.documentation_store import DocumentationStore
from app.services.github_oauth import GitHubOAuthError
from app.services.github_service import (
    GitHubService,
    InvalidRepositoryUrlError,
    RepositoryNotFoundError,
    RepositoryTooLargeError,
)
from app.services.job_queue import JobQueueBackend, get_job_queue
from app.services.quota_service import release_monthly_quota
from app.services.repository_pipeline import (
    run_documentation_pipeline,
    run_repository_analysis_pipeline,
)

logger = logging.getLogger(__name__)


class StaleLeaseError(Exception):
    """Raised when a worker loses its fencing lease to another worker."""


def _is_permanent_error(exc: Exception) -> bool:
    if isinstance(
        exc,
        (
            InvalidRepositoryUrlError,
            RepositoryNotFoundError,
            RepositoryTooLargeError,
            GitHubOAuthError,
            LookupError,
            ValueError,
        ),
    ):
        return True
    if isinstance(exc, DocumentationGenerationError) and "not configured" in str(exc).lower():
        return True
    return False


def _serialize_doc_record(record: dict[str, Any]) -> dict[str, Any]:
    return {
        "document_id": record["id"],
        "repository_id": record["repository_id"],
        "snapshot_id": record.get("snapshot_id"),
        "source_fingerprint": record.get("source_fingerprint"),
        "status": record["status"],
    }


class JobWorker:
    """Fenced at-least-once background worker with heartbeat renewal and atomic stale recovery."""

    def __init__(
        self,
        *,
        store: DocumentationStore | None = None,
        github: Any | None = None,
        queue: JobQueueBackend | None = None,
        settings: Settings | None = None,
        generator_cls: Any = GeminiDocumentationGenerator,
        heartbeat_interval_seconds: float | None = None,
        recovery_interval_seconds: float | None = None,
        idle_max_sleep_seconds: float | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.store = store or DocumentationStore.from_settings(self.settings)
        self.github = github or GitHubService(
            github_token=self.settings.github_token,
            max_archive_bytes=self.settings.max_archive_bytes,
        )
        self.queue = queue or get_job_queue(self.settings)
        self.generator_cls = generator_cls
        self.heartbeat_interval_seconds = (
            heartbeat_interval_seconds
            if heartbeat_interval_seconds is not None
            else max(1.0, float(self.settings.job_visibility_timeout_seconds) / 3.0)
        )
        self.recovery_interval_seconds = (
            max(1.0, float(recovery_interval_seconds))
            if recovery_interval_seconds is not None
            else max(1.0, float(self.settings.worker_recovery_interval_seconds))
        )
        self.idle_max_sleep_seconds = (
            max(0.0, float(idle_max_sleep_seconds))
            if idle_max_sleep_seconds is not None
            else max(0.0, float(self.settings.worker_idle_max_sleep_seconds))
        )
        self._stop_requested = False
        self._stop_event = threading.Event()

    def stop(self) -> None:
        self._stop_requested = True
        self._stop_event.set()

    def _fail_terminal_and_release_quota(
        self,
        job: dict[str, Any],
        *,
        error: str,
        expected_lease_token: str | None = None,
    ) -> dict[str, Any] | None:
        user_id = UUID(str(job["user_id"]))
        payload = job["payload"]
        updated = self.store.update_job(
            job["job_id"],
            status="failed",
            stage="failed",
            error=error,
            expected_lease_token=expected_lease_token,
        )
        if updated is None and expected_lease_token is not None:
            return None
        release_monthly_quota(
            self.store,
            user_id=user_id,
            operation=str(job["job_type"]),
            month_key=payload.get("quota_month"),
        )
        self.store.record_usage_event(
            event_id=str(uuid4()),
            user_id=user_id,
            operation=str(job["job_type"]),
            status="failed",
            idempotency_key=job["job_id"],
            repository_id=payload.get("repository_url") or payload.get("url"),
        )
        return updated

    def recover_abandoned_jobs(self, *, db_stale_after_seconds: int | None = None) -> list[str]:
        """Recover expired Redis processing leases and stale DB jobs safely."""
        recovered_ids = self.queue.recover_stale_jobs(requeue=False)
        handled: list[str] = []
        seen: set[str] = set()

        for job_id in recovered_ids:
            seen.add(job_id)
            job = self.store.get_job_internal(job_id)
            if job is None or job["status"] in {"completed", "failed"}:
                continue
            attempts = int(job["attempts"])
            max_attempts = max(1, int(job["max_attempts"]))
            if attempts < max_attempts:
                self.store.update_job(
                    job_id,
                    status="queued",
                    progress=0,
                    stage="recovered_after_timeout",
                    error="Worker visibility lease expired; re-queued.",
                    lease_token=None,
                )
                self.queue.enqueue(job_id)
                handled.append(job_id)
                log_operation(
                    logger,
                    operation=f"worker.{job['job_type']}",
                    outcome="recovered",
                    job_id=job_id,
                    user_id=job["user_id"],
                )
            else:
                self._fail_terminal_and_release_quota(
                    job, error="Worker visibility timeout exceeded maximum attempts."
                )
                handled.append(job_id)

        # Also sweep DB jobs abandoned after Redis restart/flush beyond stale window
        stale_window = db_stale_after_seconds
        if stale_window is None:
            stale_window = max(60, int(self.settings.job_visibility_timeout_seconds) * 2)
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=stale_window)
        for job in self.store.list_stale_active_jobs(cutoff):
            job_id = job["job_id"]
            if job_id in seen or job["status"] in {"completed", "failed"}:
                continue
            attempts = int(job["attempts"])
            max_attempts = max(1, int(job["max_attempts"]))
            if attempts < max_attempts:
                updated = self.store.update_job(
                    job_id,
                    status="queued",
                    progress=0,
                    stage="recovered_stale_db",
                    error="Recovered stale job after queue/worker interruption.",
                    lease_token=None,
                )
                if updated is not None:
                    self.queue.enqueue(job_id)
                    handled.append(job_id)
            else:
                self._fail_terminal_and_release_quota(
                    job, error="Job exceeded maximum stale recovery window."
                )
                handled.append(job_id)

        return handled

    def _start_heartbeat(
        self,
        job_id: str,
        lease_token: str,
        stop_event: threading.Event,
        lease_lost_event: threading.Event,
    ) -> threading.Thread:
        interval = max(0.05, float(self.heartbeat_interval_seconds))
        visibility = self.settings.job_visibility_timeout_seconds

        def _pulse() -> None:
            while not stop_event.wait(interval):
                if self._stop_requested:
                    break
                try:
                    renewed = self.queue.renew_lease(job_id, lease_token, visibility)
                except Exception as exc:
                    logger.warning("Heartbeat error for job %s: %s", job_id, exc)
                    renewed = False
                if not renewed:
                    lease_lost_event.set()
                    break

        thread = threading.Thread(target=_pulse, name=f"archon-hb-{job_id[:8]}", daemon=True)
        thread.start()
        return thread

    def process_job(
        self,
        job_id: str,
        lease_token: str | None = None,
        *,
        on_before_work: Any | None = None,
    ) -> dict[str, Any] | None:
        active_token = lease_token or str(uuid4())
        job = self.store.get_job_internal(job_id)
        if job is None:
            logger.warning("Job %s not found in store; acking.", job_id)
            self.queue.ack(job_id, lease_token=lease_token)
            return None
        if job["status"] == "completed":
            self.queue.ack(job_id, lease_token=lease_token)
            return job
        if job["status"] == "failed" and int(job["attempts"]) >= max(1, int(job["max_attempts"])):
            self.queue.ack(job_id, lease_token=lease_token)
            return job

        acquired_job = self.store.acquire_job_lease(job_id, active_token)
        if acquired_job is None:
            # Another worker currently holds an active lease or job finished concurrently
            self.queue.ack(job_id, lease_token=lease_token)
            return self.store.get_job_internal(job_id)

        attempt = int(acquired_job["attempts"])
        max_attempts = max(1, int(acquired_job["max_attempts"]))
        started = time.perf_counter()
        stop_event = threading.Event()
        lease_lost_event = threading.Event()
        hb_thread = self._start_heartbeat(job_id, active_token, stop_event, lease_lost_event)

        def _assert_lease() -> None:
            if lease_lost_event.is_set():
                raise StaleLeaseError("Worker lost Redis visibility lease during execution.")

        def on_progress(pct: int, stage: str) -> None:
            _assert_lease()
            res = self.store.update_job(
                job_id,
                progress=pct,
                stage=stage,
                expected_lease_token=active_token,
            )
            if res is None:
                raise StaleLeaseError("Worker fencing token was superseded in database.")

        user_id = UUID(str(acquired_job["user_id"]))
        payload = acquired_job["payload"]
        try:
            if on_before_work is not None:
                on_before_work(job_id, active_token)
            _assert_lease()

            if acquired_job["job_type"] == "analyze":
                metadata = run_repository_analysis_pipeline(
                    str(payload["url"]),
                    user_id=user_id,
                    store=self.store,
                    github=self.github,
                    on_progress=on_progress,
                    settings=self.settings,
                )
                _assert_lease()
                duration_ms = int((time.perf_counter() - started) * 1000)
                updated = self.store.update_job(
                    job_id,
                    status="completed",
                    progress=100,
                    stage="completed",
                    result={
                        "repository_id": metadata.full_name,
                        "owner": metadata.owner,
                        "name": metadata.name,
                        "snapshot_id": metadata.snapshot_id,
                    },
                    expected_lease_token=active_token,
                )
                if updated is None:
                    raise StaleLeaseError("Fence check rejected stale completion write.")
                self.store.record_usage_event(
                    event_id=str(uuid4()),
                    user_id=user_id,
                    operation="analyze",
                    status="completed",
                    idempotency_key=job_id,
                    repository_id=metadata.full_name,
                    duration_ms=duration_ms,
                )
                self.queue.ack(job_id, lease_token=lease_token)
                log_operation(
                    logger,
                    operation="worker.analyze",
                    outcome="completed",
                    duration_ms=duration_ms,
                    job_id=job_id,
                    user_id=user_id,
                )
                return updated

            if acquired_job["job_type"] == "documentation":
                record = run_documentation_pipeline(
                    snapshot_id_input=payload.get("snapshot_id"),
                    repository_url_input=payload.get("repository_url"),
                    user_id=user_id,
                    store=self.store,
                    github=self.github,
                    settings=self.settings,
                    generator_cls=self.generator_cls,
                    on_progress=on_progress,
                )
                _assert_lease()
                duration_ms = int((time.perf_counter() - started) * 1000)
                in_tok, out_tok = record.get("_usage_tokens", (0, 0))
                updated = self.store.update_job(
                    job_id,
                    status="completed",
                    progress=100,
                    stage="completed",
                    result=_serialize_doc_record(record),
                    expected_lease_token=active_token,
                )
                if updated is None:
                    raise StaleLeaseError("Fence check rejected stale documentation write.")
                self.store.record_usage_event(
                    event_id=str(uuid4()),
                    user_id=user_id,
                    operation="documentation",
                    status="completed",
                    idempotency_key=job_id,
                    repository_id=record.get("repository_id"),
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    duration_ms=duration_ms,
                )
                self.queue.ack(job_id, lease_token=lease_token)
                log_operation(
                    logger,
                    operation="worker.documentation",
                    outcome="completed",
                    duration_ms=duration_ms,
                    job_id=job_id,
                    user_id=user_id,
                )
                return updated

            raise ValueError(f"Unsupported job type: {acquired_job['job_type']}")
        except StaleLeaseError as exc:
            logger.warning("Stale worker aborted updates for job %s: %s", job_id, exc)
            # Only attempt ACK if lease_token still belongs to us (safe Lua check)
            if lease_token is not None:
                self.queue.ack(job_id, lease_token=lease_token)
            return None
        except Exception as exc:
            safe_error = str(exc) or exc.__class__.__name__
            duration_ms = int((time.perf_counter() - started) * 1000)
            if not _is_permanent_error(exc) and attempt < max_attempts:
                updated = self.store.update_job(
                    job_id,
                    status="queued",
                    progress=0,
                    stage=f"retrying_attempt_{attempt + 1}",
                    error=safe_error,
                    expected_lease_token=active_token,
                    lease_token=None,
                )
                if updated is None:
                    logger.warning("Stale retry update rejected for job %s.", job_id)
                    return None
                self.queue.enqueue(job_id)
                self.queue.ack(job_id, lease_token=lease_token)
                log_operation(
                    logger,
                    operation=f"worker.{acquired_job['job_type']}",
                    outcome="retrying",
                    duration_ms=duration_ms,
                    job_id=job_id,
                    user_id=user_id,
                    error_category=exc.__class__.__name__,
                    level=logging.WARNING,
                    message=f"Transient error processing job {job_id} (attempt {attempt}/{max_attempts})",
                )
                return updated

            updated = self._fail_terminal_and_release_quota(
                acquired_job,
                error=safe_error,
                expected_lease_token=active_token,
            )
            if updated is None:
                logger.warning("Stale failure write rejected for job %s.", job_id)
                return None
            self.queue.ack(job_id, lease_token=lease_token)
            log_operation(
                logger,
                operation=f"worker.{acquired_job['job_type']}",
                outcome="failed",
                duration_ms=duration_ms,
                job_id=job_id,
                user_id=user_id,
                error_category=exc.__class__.__name__,
                level=logging.ERROR,
                message=f"Job {job_id} failed permanently after {attempt}/{max_attempts} attempts",
            )
            return updated
        finally:
            stop_event.set()
            hb_thread.join(timeout=2.0)

    def run_once(
        self,
        timeout_seconds: int | None = None,
        *,
        recover_stale: bool = True,
    ) -> dict[str, Any] | None:
        if recover_stale:
            self.recover_abandoned_jobs()
        timeout = timeout_seconds or self.settings.job_poll_timeout_seconds
        acquired = self.queue.dequeue_with_lease(
            timeout_seconds=timeout,
            visibility_timeout_seconds=self.settings.job_visibility_timeout_seconds,
        )
        if not acquired:
            return None
        job_id, lease_token = acquired
        return self.process_job(job_id, lease_token=lease_token)

    def _idle_sleep_seconds(self, idle_streak: int) -> float:
        if idle_streak <= 0 or self.idle_max_sleep_seconds <= 0:
            return 0.0
        schedule = (2.0, 5.0, 10.0, 20.0, 30.0)
        step = schedule[min(idle_streak - 1, len(schedule) - 1)]
        return min(step, self.idle_max_sleep_seconds)

    def run_forever(self) -> None:
        logger.info("ARCHON durable worker started (queue=%s).", type(self.queue).__name__)
        next_recovery_at = 0.0
        idle_streak = 0
        while not self._stop_requested:
            try:
                now = time.monotonic()
                should_recover = now >= next_recovery_at
                if should_recover:
                    next_recovery_at = now + self.recovery_interval_seconds
                poll_timeout = (
                    1 if idle_streak > 0 else self.settings.job_poll_timeout_seconds
                )
                result = self.run_once(
                    timeout_seconds=poll_timeout,
                    recover_stale=should_recover,
                )
                if result is not None:
                    idle_streak = 0
                    continue
                idle_streak += 1
                sleep_for = self._idle_sleep_seconds(idle_streak)
                if sleep_for > 0:
                    self._stop_event.wait(sleep_for)
            except KeyboardInterrupt:
                break
            except Exception as exc:
                logger.exception("Unhandled worker loop error: %s", exc)
                self._stop_event.wait(min(5.0, max(0.5, self.idle_max_sleep_seconds)))


class EmbeddedWorkerController:
    """Process-local guard ensuring at most one embedded worker thread runs in FastAPI."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._worker: JobWorker | None = None
        self._thread: threading.Thread | None = None

    @property
    def is_running(self) -> bool:
        with self._lock:
            return self._thread is not None and self._thread.is_alive()

    def start(
        self,
        settings: Settings | None = None,
        *,
        worker_factory: Any = JobWorker,
    ) -> bool:
        cfg = settings or get_settings()
        if not cfg.enable_embedded_worker:
            return False
        if os.environ.get("ARCHON_STANDALONE_WORKER") == "1":
            logger.info("Standalone worker mode active; skipping embedded worker startup.")
            return False
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                logger.warning("Embedded worker already active; skipping duplicate startup.")
                return False
            worker = worker_factory(settings=cfg)
            thread = threading.Thread(
                target=worker.run_forever,
                name="archon-embedded-worker",
                daemon=True,
            )
            self._worker = worker
            self._thread = thread
            thread.start()
            logger.info("Embedded ARCHON worker started.")
            return True

    def stop(self, timeout_seconds: float = 5.0) -> None:
        with self._lock:
            worker = self._worker
            thread = self._thread
        if worker is not None:
            worker.stop()
        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout_seconds)
        with self._lock:
            if self._thread is thread:
                self._worker = None
                self._thread = None


def main() -> None:
    os.environ["ARCHON_STANDALONE_WORKER"] = "1"
    handler = logging.StreamHandler()
    handler.setFormatter(StructuredJsonFormatter())
    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    worker = JobWorker()

    def _handle_signal(_signum: int, _frame: Any) -> None:
        worker.stop()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)
    worker.run_forever()


if __name__ == "__main__":
    main()
