from contextlib import asynccontextmanager
import logging
import time
from typing import Any
from uuid import uuid4

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_admin_user, get_current_user
from app.core.logging_utils import (
    StructuredJsonFormatter,
    log_operation,
    reset_request_id,
    set_request_id,
)
from app.routes.documentation import router as documentation_router
from app.routes.github_oauth import router as github_oauth_router
from app.routes.jobs import router as jobs_router
from app.routes.repository import router as repository_router
from app.routes.usage import router as usage_router
from app.routes.workspace import router as workspace_router
from app.services.documentation_store import DocumentationStore
from app.services.gemini_diagnostics import check_gemini_configuration
from app.worker import EmbeddedWorkerController


def _configure_structured_logging() -> logging.Logger:
    logger = logging.getLogger("archon")
    if not any(isinstance(getattr(h, "formatter", None), StructuredJsonFormatter) for h in logger.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(StructuredJsonFormatter())
        logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    return logger


def check_readiness_dependencies(settings: Settings | None = None) -> tuple[bool, dict[str, str]]:
    """Bounded readiness check for PostgreSQL/SQLite and Redis without leaking secrets."""
    cfg = settings or get_settings()
    checks: dict[str, str] = {"database": "error", "redis": "error"}
    store: DocumentationStore | None = None
    try:
        store = DocumentationStore.from_settings(cfg, auto_initialize=False)
        with store._connect() as conn:
            conn.execute("SELECT 1")
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "error"
    finally:
        if store is not None:
            store.close()

    redis_url = cfg.redis_url.strip()
    is_prod = cfg.environment.strip().lower() == "production"
    if not redis_url:
        checks["redis"] = "error" if is_prod else "skipped"
    else:
        try:
            import redis

            client = redis.Redis.from_url(
                redis_url,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            checks["redis"] = "ok" if client.ping() else "error"
        except Exception:
            checks["redis"] = "error"

    ready = checks["database"] == "ok" and checks["redis"] in {"ok", "skipped"}
    return ready, checks


_api_logger = _configure_structured_logging()
settings = get_settings()
_embedded_worker = EmbeddedWorkerController()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _embedded_worker.start(get_settings())
    try:
        yield
    finally:
        _embedded_worker.stop(timeout_seconds=5.0)


app = FastAPI(title="ARCHON API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.parsed_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def structured_request_logging(request: Request, call_next: Any) -> Any:
    request_id = request.headers.get("X-Request-ID") or str(uuid4())
    token = set_request_id(request_id)
    started = time.perf_counter()
    outcome = "completed"
    error_category: str | None = None
    try:
        response = await call_next(request)
        if response.status_code >= 500:
            outcome = "server_error"
            error_category = f"HTTP_{response.status_code}"
        elif response.status_code >= 400:
            outcome = "client_error"
            error_category = f"HTTP_{response.status_code}"
        response.headers["X-Request-ID"] = request_id
        return response
    except Exception as exc:
        outcome = "error"
        error_category = exc.__class__.__name__
        raise
    finally:
        duration_ms = (time.perf_counter() - started) * 1000.0
        log_operation(
            _api_logger,
            operation=f"{request.method} {request.url.path}",
            outcome=outcome,
            duration_ms=duration_ms,
            request_id=request_id,
            error_category=error_category,
            level=logging.ERROR if outcome in {"error", "server_error"} else logging.INFO,
        )
        reset_request_id(token)


app.include_router(repository_router)
app.include_router(documentation_router)
app.include_router(workspace_router)
app.include_router(jobs_router)
app.include_router(github_oauth_router)
app.include_router(usage_router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health/live")
def liveness_check() -> dict[str, str]:
    return {"status": "alive"}


@app.get("/api/health/ready")
def readiness_check() -> JSONResponse:
    ready, checks = check_readiness_dependencies(get_settings())
    status_code = 200 if ready else 503
    return JSONResponse(
        status_code=status_code,
        content={"status": "ready" if ready else "not_ready", "checks": checks},
    )


@app.get("/api/health/gemini")
def gemini_health(
    verify: bool = False,
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    return check_gemini_configuration(get_settings(), verify_connectivity=verify)


@app.get("/api/diagnostics/gemini")
def gemini_diagnostic(
    verify: bool = False,
    admin: UserContext = Depends(get_admin_user),
) -> dict[str, Any]:
    return check_gemini_configuration(get_settings(), verify_connectivity=verify)
