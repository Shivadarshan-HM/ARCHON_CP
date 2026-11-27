import pytest
from uuid import UUID

from app.core.auth import UserContext, get_admin_user, get_current_user
from app.main import app

DEFAULT_TEST_USER = UserContext(
    id=UUID("00000000-0000-0000-0000-000000000001"),
    email="developer@archon.ai",
    is_admin=True,
)


@pytest.fixture(autouse=True)
def default_auth_context(request):
    """Provide a default test user context for legacy tests that do not explicitly test auth layers."""
    module_name = getattr(request.module, "__name__", "")
    if "test_auth_core" in module_name or "test_multi_tenant_security" in module_name or "test_personal_workspace" in module_name:
        yield
        return

    # Check if test already set its own overrides
    had_user = get_current_user in app.dependency_overrides
    had_admin = get_admin_user in app.dependency_overrides
    if not had_user:
        app.dependency_overrides[get_current_user] = lambda: DEFAULT_TEST_USER
    if not had_admin:
        app.dependency_overrides[get_admin_user] = lambda: DEFAULT_TEST_USER
    try:
        yield
    finally:
        if not had_user:
            app.dependency_overrides.pop(get_current_user, None)
        if not had_admin:
            app.dependency_overrides.pop(get_admin_user, None)
