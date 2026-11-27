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
        header = jwt.get_unverified_header(token)
        if header.get("kid") != self.kid:
            raise Exception("Key ID not found in mock JWKS")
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
    expired: bool = False,
    iss: str | None = None,
    aud: str = "authenticated",
) -> str:
    now = int(time.time())
    settings = get_settings()
    payload = {
        "sub": str(user_id),
        "email": email,
        "aud": aud,
        "iss": iss or settings.auth_issuer,
        "exp": (now - 3600) if expired else (now + 3600),
        "iat": now,
        "role": "authenticated",
    }
    return jwt.encode(
        payload,
        private_key,
        algorithm="ES256",
        headers={"kid": "test-kid"},
    )


@pytest.fixture(scope="module")
def store():
    return DocumentationStore(get_settings().database_url)


@pytest.fixture(scope="module")
def user_a_id():
    return uuid4()


@pytest.fixture(scope="module")
def user_b_id():
    return uuid4()


@pytest.fixture(scope="module")
def user_a_token(user_a_id, ec_keypair):
    private_key, _ = ec_keypair
    return create_token(user_a_id, "user_a@example.com", private_key)


@pytest.fixture(scope="module")
def user_b_token(user_b_id, ec_keypair):
    private_key, _ = ec_keypair
    return create_token(user_b_id, "user_b@example.com", private_key)


@pytest.fixture(scope="module")
def admin_token(ec_keypair):
    private_key, _ = ec_keypair
    admin_id = uuid4()
    admin_email = next(iter(get_settings().parsed_admin_emails))
    return create_token(admin_id, admin_email, private_key)


def test_public_health_endpoint(client):
    """Public probe must respond with 200 without any Authorization header."""
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize(
    "method,endpoint",
    [
        ("get", "/api/workspace/summary"),
        ("get", "/api/workspace/repositories"),
        ("get", "/api/workspace/history"),
        ("get", "/api/workspace/documentation"),
        ("get", "/api/documentation/library"),
        ("post", "/api/documentation/generate"),
        ("post", "/api/repository/analyze"),
        ("get", "/api/health/gemini"),
        ("get", "/api/diagnostics/gemini"),
    ],
)
def test_unauthenticated_endpoints_return_401(client, method, endpoint):
    """All non-public endpoints must reject unauthenticated requests with 401."""
    if method == "get":
        response = client.get(endpoint)
    else:
        response = client.post(endpoint, json={})
    assert response.status_code == 401
    assert "credentials" in response.json().get("detail", "").lower() or "not authenticated" in response.json().get("detail", "").lower()


def test_admin_endpoint_authorization(client, user_a_token, admin_token):
    """Diagnostics endpoint must enforce admin privileges."""
    # Non-admin user gets 403 Forbidden
    response = client.get(
        "/api/diagnostics/gemini",
        headers={"Authorization": f"Bearer {user_a_token}"},
    )
    assert response.status_code == 403
    assert "Administrative privileges required" in response.json().get("detail", "")

    # Admin user gets 200 OK
    admin_response = client.get(
        "/api/diagnostics/gemini",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert admin_response.status_code == 200


def test_cross_tenant_workspace_and_repository_isolation(
    client, store, user_a_id, user_b_id, user_a_token, user_b_token
):
    """User B must never see or access User A's repositories or snapshots."""
    from app.schemas.repository import RepositoryMetadata, RepositoryStructure
    from app.schemas.intelligence import (
        RepositoryContext,
        ArchitectureGraph,
        KnowledgeGraph,
        DeploymentGraph,
        ProjectUnderstanding,
    )

    repo_a = f"tenant-test/repo-a-{uuid4().hex[:8]}"
    fingerprint = uuid4().hex
    metadata = RepositoryMetadata(
        id=repo_a,
        url=f"https://github.com/{repo_a}",
        full_name=repo_a,
        name=repo_a.split("/")[1],
        owner=repo_a.split("/")[0],
        description="Tenant A test repository",
        default_branch="main",
        is_private=False,
        stars=0,
        forks=0,
        languages={"Python": 100},
        detected_languages=["Python"],
        important_files=["app.py"],
        configuration_files=[],
        source_file_count=1,
        total_file_count=1,
        total_size_bytes=100,
        structure=RepositoryStructure(directories=[], files=[]),
        intelligence=RepositoryContext(
            source_analysis=[],
            symbol_index=[],
            dependencies=[],
            project_overview_evidence=[],
            technology_stack=[],
            important_files=[],
            project_understanding=ProjectUnderstanding(
                entry_points=[],
                layers={"backend": [], "frontend": [], "database": []},
                api_endpoints=[],
                configuration_files=[],
            ),
            architecture=ArchitectureGraph(nodes=[], edges=[]),
            knowledge_graph=KnowledgeGraph(nodes=[], edges=[]),
            deployment_graph=DeploymentGraph(nodes=[], edges=[]),
        ),
        analyzed_at=datetime.now(timezone.utc),
    )
    meta_json = metadata.model_dump(mode="json")
    source_files = {"app.py": "print('hello tenant a')"}

    # Save data explicitly for User A
    store.save_analysis(repo_a, meta_json, user_id=user_a_id)
    snapshot_id = store.save_repository_snapshot(
        repo_a, fingerprint, meta_json, source_files, user_id=user_a_id
    )

    # 1. User A can list and view the repository
    headers_a = {"Authorization": f"Bearer {user_a_token}"}
    res_a = client.get("/api/workspace/repositories", headers=headers_a)
    assert res_a.status_code == 200
    repo_ids_a = [item["id"] for item in res_a.json()]
    assert repo_a in repo_ids_a

    res_get_a = client.get(f"/api/repository/{repo_a}", headers=headers_a)
    assert res_get_a.status_code == 200
    assert res_get_a.json()["repository"]["id"] == repo_a

    res_source_a = client.get(
        f"/api/repository/{repo_a}/source",
        params={"path": "app.py"},
        headers=headers_a,
    )
    assert res_source_a.status_code == 200
    assert "hello tenant a" in res_source_a.json()["content"]

    # 2. User B CANNOT see User A's repository in workspace
    headers_b = {"Authorization": f"Bearer {user_b_token}"}
    res_b = client.get("/api/workspace/repositories", headers=headers_b)
    assert res_b.status_code == 200
    repo_ids_b = [item["id"] for item in res_b.json()]
    assert repo_a not in repo_ids_b

    # 3. User B CANNOT access User A's repository directly by ID (IDOR prevention)
    res_get_b = client.get(f"/api/repository/{repo_a}", headers=headers_b)
    assert res_get_b.status_code == 404

    # 4. User B CANNOT read source code from User A's snapshot
    res_source_b = client.get(
        f"/api/repository/{repo_a}/source",
        params={"path": "app.py"},
        headers=headers_b,
    )
    assert res_source_b.status_code == 404

    # 5. User B CANNOT access snapshot by snapshot_id
    res_snap_b = client.get(
        f"/api/repository/{repo_a}/snapshots/{snapshot_id}",
        headers=headers_b,
    )
    assert res_snap_b.status_code == 404


def test_cross_tenant_documentation_isolation(
    client, store, user_a_id, user_b_id, user_a_token, user_b_token
):
    """User B must never see or download User A's generated documentation."""
    repo_a = f"tenant-test/doc-repo-{uuid4().hex[:8]}"
    doc_id = str(uuid4())
    documents = {
        "README.md": "# Secret Documentation for Tenant A\n\nConfidential system details.",
        "ARCHITECTURE.md": "# Architecture\n\nInternal secrets.",
    }

    store.save(
        document_id=doc_id,
        repository_id=repo_a,
        status="completed",
        documents=documents,
        user_id=user_a_id,
    )

    headers_a = {"Authorization": f"Bearer {user_a_token}"}
    headers_b = {"Authorization": f"Bearer {user_b_token}"}

    # User A can access document
    res_a = client.get(f"/api/documentation/{doc_id}", headers=headers_a)
    assert res_a.status_code == 200
    assert res_a.json()["id"] == doc_id

    # User A can download documentation zip
    res_dl_a = client.get(f"/api/documentation/{doc_id}/download", headers=headers_a)
    assert res_dl_a.status_code == 200
    assert res_dl_a.headers["content-type"] == "application/zip"

    # User B CANNOT access document
    res_b = client.get(f"/api/documentation/{doc_id}", headers=headers_b)
    assert res_b.status_code == 404

    # User B CANNOT download documentation zip
    res_dl_b = client.get(f"/api/documentation/{doc_id}/download", headers=headers_b)
    assert res_dl_b.status_code == 404

    # User B library does NOT contain User A's document
    res_lib_b = client.get("/api/documentation/library", headers=headers_b)
    assert res_lib_b.status_code == 200
    doc_ids_b = [item["id"] for item in res_lib_b.json()]
    assert doc_id not in doc_ids_b


def test_legacy_data_unassigned_isolation(client, store, user_a_token, user_b_token):
    """Unassigned legacy records (user_id IS NULL) must not be leaked to active users."""
    headers_a = {"Authorization": f"Bearer {user_a_token}"}
    headers_b = {"Authorization": f"Bearer {user_b_token}"}

    # Fetch legacy repository list directly from DB where user_id IS NULL
    legacy_analyses = store.list_repository_analyses(user_id=None)
    assert len(legacy_analyses) > 0, "Expected legacy analyses in database"
    legacy_repo_id = legacy_analyses[0]["repository_id"]

    # User A and User B cannot access legacy repo directly
    assert client.get(f"/api/repository/{legacy_repo_id}", headers=headers_a).status_code == 404
    assert client.get(f"/api/repository/{legacy_repo_id}", headers=headers_b).status_code == 404

    # User A and User B workspaces do not list legacy repositories
    res_a = client.get("/api/workspace/repositories", headers=headers_a)
    assert res_a.status_code == 200
    assert legacy_repo_id not in [item["id"] for item in res_a.json()]

    res_b = client.get("/api/workspace/repositories", headers=headers_b)
    assert res_b.status_code == 200
    assert legacy_repo_id not in [item["id"] for item in res_b.json()]


def test_source_analysis_cache_partitioning(store, user_a_id, user_b_id):
    """Source analysis cache must be isolated per tenant."""
    cache_key = f"cache-test-{uuid4().hex}"
    version = "test-parser-v1"

    data_a = {"summary": "Analysis for User A", "parser": "test", "imports": [], "symbols": []}
    data_b = {"summary": "Analysis for User B", "parser": "test", "imports": [], "symbols": []}

    # Save cache for User A
    store.save_source_analysis_cache(cache_key, version, data_a, user_id=user_a_id)

    # User B should have a cache miss
    res_b_miss = store.get_source_analysis_cache(cache_key, version, user_id=user_b_id)
    assert res_b_miss is None

    # User A should have a cache hit
    res_a = store.get_source_analysis_cache(cache_key, version, user_id=user_a_id)
    assert res_a is not None
    assert res_a["summary"] == "Analysis for User A"

    # User B saves different cache for the same cache_key
    store.save_source_analysis_cache(cache_key, version, data_b, user_id=user_b_id)

    # Both retrieve their respective isolated cache payloads
    assert store.get_source_analysis_cache(cache_key, version, user_id=user_a_id)["summary"] == "Analysis for User A"
    assert store.get_source_analysis_cache(cache_key, version, user_id=user_b_id)["summary"] == "Analysis for User B"
