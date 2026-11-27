from typing import Any
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.core.auth import UserContext, get_admin_user, get_current_user
from app.routes.repository import router as repository_router
from app.routes.documentation import router as documentation_router
from app.routes.workspace import router as workspace_router
from app.services.gemini_diagnostics import check_gemini_configuration

settings = get_settings()
app = FastAPI(title="ARCHON API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(repository_router)
app.include_router(documentation_router)
app.include_router(workspace_router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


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

