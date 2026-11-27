from uuid import uuid4
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.auth import UserContext, get_admin_user, get_current_user
from app.main import app
from app.services.gemini_diagnostics import check_gemini_configuration


def test_health_check() -> None:
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_repository_endpoint_rejects_non_github_host() -> None:
    user = UserContext(id=uuid4(), email="test@archon.ai")
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        response = TestClient(app).post(
            "/api/repository/analyze",
            json={"url": "https://gitlab.com/owner/repository"},
        )
        assert response.status_code == 400
        assert "GitHub" in response.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_gemini_diagnostic_endpoint_structure() -> None:
    admin = UserContext(id=uuid4(), email="admin@archon.ai", is_admin=True)
    app.dependency_overrides[get_admin_user] = lambda: admin
    try:
        response = TestClient(app).get("/api/diagnostics/gemini")
        assert response.status_code == 200
        data = response.json()
        assert "gemini_configured" in data
        assert "model" in data
        assert "client_initialized" in data
        # Ensure no secret strings or partial keys are ever returned
        assert "api_key" not in data
        assert "key" not in data
    finally:
        app.dependency_overrides.pop(get_admin_user, None)


def test_gemini_diagnostic_missing_key() -> None:
    empty_settings = Settings(gemini_api_key="")
    diag = check_gemini_configuration(empty_settings)
    assert diag["gemini_configured"] is False
    assert diag["client_initialized"] is False
    assert "not configured" in diag["error"]
