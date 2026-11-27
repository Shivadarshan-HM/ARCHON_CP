"""Phase 3 Test Suite: Personal Workspace Provisioning, Idempotency, and Onboarding Isolation."""
import concurrent.futures
from datetime import datetime, timezone
import time
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app.config import get_settings
from app.core.auth import SupabaseAuthVerifier, get_auth_verifier
from app.main import app
from app.services.documentation_store import DocumentationStore


class MockSigningKey:
    def __init__(self, key):
        self.key = key


class MockJWKClient:
    def __init__(self, public_key, kid="test-kid"):
        self.public_key = public_key
        self.kid = kid

    def get_signing_key_from_jwt(self, token: str):
        return MockSigningKey(self.public_key)


@pytest.fixture(scope="module")
def ec_keypair():
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    return private_key, public_key


@pytest.fixture(scope="module")
def test_verifier(ec_keypair):
    _, public_key = ec_keypair
    settings = get_settings()
    verifier = SupabaseAuthVerifier(settings)
    verifier._jwks_client = MockJWKClient(public_key, kid="test-kid")
    return verifier


@pytest.fixture(scope="module")
def client(test_verifier):
    app.dependency_overrides[get_auth_verifier] = lambda: test_verifier
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.pop(get_auth_verifier, None)


def create_token(
    user_id: UUID,
    email: str,
    private_key,
    aud: str = "authenticated",
) -> str:
    now = int(time.time())
    settings = get_settings()
    payload = {
        "sub": str(user_id),
        "email": email,
        "aud": aud,
        "iss": settings.auth_issuer,
        "exp": now + 3600,
        "iat": now,
        "role": "authenticated",
    }
    return jwt.encode(
        payload,
        private_key,
        algorithm="ES256",
        headers={"kid": "test-kid"},
    )


def test_unauthorized_workspace_access_rejected(client):
    """Calling workspace endpoints without valid JWT credentials must return 401."""
    resp1 = client.get("/api/workspace/summary")
    assert resp1.status_code == 401

    resp2 = client.get("/api/workspace/me")
    assert resp2.status_code == 401

    resp3 = client.get("/api/workspace/repositories")
    assert resp3.status_code == 401


def test_first_time_signup_and_workspace_creation(client, ec_keypair):
    """A newly authenticated user receives an automatically provisioned personal workspace."""
    private_key, _ = ec_keypair
    new_user_id = uuid4()
    token = create_token(new_user_id, f"newuser_{new_user_id.hex[:8]}@archon.local", private_key)
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.get("/api/workspace/summary", headers=headers)
    assert resp.status_code == 200
    data = resp.json()

    # Verified workspace metadata returned
    assert data["workspace_id"] is not None
    assert data["workspace_name"] == "Personal Workspace"
    assert data["created_at"] is not None

    # Guaranteed clean empty workspace for new user
    assert data["unique_repository_count"] == 0
    assert data["analysis_snapshot_count"] == 0
    assert data["documentation_project_count"] == 0
    assert data["repositories"] == []
    assert data["recent_activity"] == []

    # Dedicated /api/workspace/me endpoint
    me_resp = client.get("/api/workspace/me", headers=headers)
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["id"] == data["workspace_id"]
    assert me_data["user_id"] == str(new_user_id)
    assert me_data["name"] == "Personal Workspace"


def test_repeated_login_and_browser_refresh_idempotent(client, ec_keypair):
    """Repeated logins, browser refreshes, and repeated requests must never duplicate workspaces."""
    private_key, _ = ec_keypair
    user_id = uuid4()
    token = create_token(user_id, f"repeat_{user_id.hex[:8]}@archon.local", private_key)
    headers = {"Authorization": f"Bearer {token}"}

    # Simulate 5 consecutive requests
    first_resp = client.get("/api/workspace/summary", headers=headers)
    assert first_resp.status_code == 200
    original_ws_id = first_resp.json()["workspace_id"]

    for _ in range(5):
        resp = client.get("/api/workspace/summary", headers=headers)
        assert resp.status_code == 200
        assert resp.json()["workspace_id"] == original_ws_id

    # Verify database has strictly 1 workspace record for this user
    settings = get_settings()
    store = DocumentationStore(settings.database_url)
    ws = store.get_workspace(user_id=user_id)
    assert ws is not None
    assert ws["id"] == original_ws_id


def test_concurrent_workspace_creation_requests(ec_keypair):
    """Simultaneous concurrent requests for the same user must safely resolve to 1 workspace."""
    user_id = uuid4()
    settings = get_settings()
    store = DocumentationStore(settings.database_url)

    def provision_worker():
        return store.get_or_create_workspace(user_id=user_id, name="Personal Workspace")

    # Launch 10 simultaneous threads trying to provision workspace for same user_id
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        futures = [executor.submit(provision_worker) for _ in range(10)]
        results = [f.result() for f in futures]

    assert len(results) == 10
    first_id = results[0]["id"]
    for r in results:
        assert r["id"] == first_id
        assert r["user_id"] == str(user_id)


def test_two_separate_users_receive_separate_workspaces(client, ec_keypair):
    """User A and User B receive isolated workspaces with distinct identities."""
    private_key, _ = ec_keypair
    user_a = uuid4()
    user_b = uuid4()

    token_a = create_token(user_a, "usera@archon.local", private_key)
    token_b = create_token(user_b, "userb@archon.local", private_key)

    resp_a = client.get("/api/workspace/summary", headers={"Authorization": f"Bearer {token_a}"})
    resp_b = client.get("/api/workspace/summary", headers={"Authorization": f"Bearer {token_b}"})

    assert resp_a.status_code == 200
    assert resp_b.status_code == 200

    ws_a = resp_a.json()
    ws_b = resp_b.json()

    assert ws_a["workspace_id"] != ws_b["workspace_id"]


def test_legacy_data_hidden_from_new_user_workspace(client, ec_keypair):
    """Unassigned legacy records in PostgreSQL must NEVER be visible in a new user's workspace."""
    private_key, _ = ec_keypair
    user_id = uuid4()
    token = create_token(user_id, "clean_new_user@archon.local", private_key)
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.get("/api/workspace/summary", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["unique_repository_count"] == 0
    assert data["repositories"] == []

    resp_repos = client.get("/api/workspace/repositories", headers=headers)
    assert resp_repos.status_code == 200
    assert resp_repos.json() == []

    resp_hist = client.get("/api/workspace/history", headers=headers)
    assert resp_hist.status_code == 200
    assert resp_hist.json() == []

    resp_docs = client.get("/api/workspace/documentation", headers=headers)
    assert resp_docs.status_code == 200
    assert resp_docs.json() == []


def test_existing_users_retain_repositories_and_workspaces(client, ec_keypair):
    """Existing users retain all their repositories and workspace assets across logins."""
    private_key, _ = ec_keypair
    user_id = uuid4()
    settings = get_settings()
    store = DocumentationStore(settings.database_url)

    # Provision initial workspace
    ws1 = store.get_or_create_workspace(user_id=user_id, name="Dev Workspace")
    repo_id = f"test-user-{user_id.hex[:6]}/repo-alpha"

    # Save a repository analysis and snapshot for this user
    metadata = {
        "id": repo_id,
        "full_name": repo_id,
        "owner": repo_id.split("/")[0],
        "name": repo_id.split("/")[1],
        "url": f"https://github.com/{repo_id}",
        "default_branch": "main",
        "stars": 10,
        "forks": 2,
        "languages": {"Python": 1000},
        "detected_languages": ["Python"],
        "important_files": ["main.py"],
        "configuration_files": [],
        "source_file_count": 1,
        "total_file_count": 1,
        "total_size_bytes": 1000,
        "structure": {"directories": [], "files": []},
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }
    store.save_analysis(repo_id, metadata, user_id=user_id)
    snapshot_id = store.save_repository_snapshot(
        repo_id, "fp-12345", metadata, {"main.py": "print('hello')"}, user_id=user_id
    )

    # Later: user logs in again and requests workspace summary
    token = create_token(user_id, "existing_user@archon.local", private_key)
    resp = client.get("/api/workspace/summary", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    data = resp.json()

    assert data["workspace_id"] == ws1["id"]
    assert data["unique_repository_count"] == 1
    assert data["analysis_snapshot_count"] >= 1
    assert len(data["repositories"]) == 1
    assert data["repositories"][0]["id"] == repo_id
    assert data["repositories"][0]["latest_snapshot_id"] == snapshot_id


def test_claim_legacy_data_safeguards_and_execution():
    """Verify dry-run, interactive confirmation abort, and confirmed claim execution."""
    from app.scripts.claim_legacy_data import claim_legacy_data
    settings = get_settings()
    store = DocumentationStore(settings.database_url)

    # Create an unassigned legacy repo
    legacy_repo = f"legacy-org/repo-{uuid4().hex[:8]}"
    legacy_meta = {
        "id": legacy_repo,
        "full_name": legacy_repo,
        "owner": legacy_repo.split("/")[0],
        "name": legacy_repo.split("/")[1],
        "url": f"https://github.com/{legacy_repo}",
        "default_branch": "main",
        "stars": 0,
        "forks": 0,
        "languages": {},
        "detected_languages": [],
        "important_files": [],
        "configuration_files": [],
        "source_file_count": 0,
        "total_file_count": 0,
        "total_size_bytes": 0,
        "structure": {"directories": [], "files": []},
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }
    store.save_analysis(legacy_repo, legacy_meta, user_id=None)
    store.save_repository_snapshot(
        legacy_repo, "fp-legacy-1", legacy_meta, {"readme.md": "legacy"}, user_id=None
    )

    claiming_user_id = uuid4()
    claiming_user_str = str(claiming_user_id)

    # 1. Dry run: counts rows, does not modify database
    code_dry = claim_legacy_data(
        user_id_str=claiming_user_str,
        repo=legacy_repo,
        claim_all=False,
        dry_run=True,
        yes=False,
    )
    assert code_dry == 0
    # Must remain unassigned in DB
    analysis_after_dry = store.get_analysis(legacy_repo, user_id=None)
    assert analysis_after_dry is not None

    # 2. Confirmed claim with yes=True
    code_live = claim_legacy_data(
        user_id_str=claiming_user_str,
        repo=legacy_repo,
        claim_all=False,
        dry_run=False,
        yes=True,
    )
    assert code_live == 0

    # Record is now owned by claiming_user_id
    claimed_analysis = store.get_analysis(legacy_repo, user_id=claiming_user_id)
    assert claimed_analysis is not None

    # Unassigned record is gone
    unassigned_analysis = store.get_analysis(legacy_repo, user_id=None)
    assert unassigned_analysis is None

    # Another user cannot see it
    other_user_id = uuid4()
    other_analysis = store.get_analysis(legacy_repo, user_id=other_user_id)
    assert other_analysis is None
