import time
from uuid import uuid4
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

from app.config import Settings
from app.core.auth import SupabaseAuthVerifier, UserContext, get_admin_user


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


@pytest.fixture
def ec_keypair():
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    return private_key, public_key


@pytest.fixture
def auth_verifier(ec_keypair):
    _, public_key = ec_keypair
    settings = Settings(
        supabase_url="https://test-project.supabase.co",
        admin_emails="admin@archon.ai,lead@archon.ai",
    )
    verifier = SupabaseAuthVerifier(settings)
    verifier._jwks_client = MockJWKClient(public_key, kid="test-kid")
    return verifier


def test_valid_es256_token(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    user_id = uuid4()
    now = int(time.time())
    payload = {
        "sub": str(user_id),
        "email": "user@archon.ai",
        "aud": "authenticated",
        "iss": "https://test-project.supabase.co/auth/v1",
        "exp": now + 3600,
        "iat": now,
        "role": "authenticated",
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    
    ctx = auth_verifier.verify_token(token)
    assert ctx.id == user_id
    assert ctx.email == "user@archon.ai"
    assert ctx.is_admin is False


def test_admin_email_recognized(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    user_id = uuid4()
    now = int(time.time())
    payload = {
        "sub": str(user_id),
        "email": "admin@archon.ai",
        "aud": "authenticated",
        "iss": "https://test-project.supabase.co/auth/v1",
        "exp": now + 3600,
        "iat": now,
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    
    ctx = auth_verifier.verify_token(token)
    assert ctx.is_admin is True
    admin_ctx = get_admin_user(ctx)
    assert admin_ctx.email == "admin@archon.ai"


def test_non_admin_forbidden():
    user = UserContext(id=uuid4(), email="regular@archon.ai", is_admin=False)
    with pytest.raises(HTTPException) as exc_info:
        get_admin_user(user)
    assert exc_info.value.status_code == 403


def test_reject_disallowed_algorithm():
    # Attempt to sign with HS256 symmetric secret
    token = jwt.encode(
        {"sub": str(uuid4()), "aud": "authenticated", "iss": "test", "exp": int(time.time()) + 3600},
        "fake-secret",
        algorithm="HS256",
        headers={"kid": "test-kid"},
    )
    verifier = SupabaseAuthVerifier()
    with pytest.raises(HTTPException) as exc_info:
        verifier.verify_token(token)
    assert exc_info.value.status_code == 401
    assert "Disallowed token algorithm" in exc_info.value.detail


def test_reject_expired_token(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    now = int(time.time())
    payload = {
        "sub": str(uuid4()),
        "email": "user@archon.ai",
        "aud": "authenticated",
        "iss": "https://test-project.supabase.co/auth/v1",
        "exp": now - 120,  # Expired 2 minutes ago
        "iat": now - 3600,
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    with pytest.raises(HTTPException) as exc_info:
        auth_verifier.verify_token(token)
    assert exc_info.value.status_code == 401
    assert "expired" in exc_info.value.detail.lower()


def test_reject_invalid_issuer(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    now = int(time.time())
    payload = {
        "sub": str(uuid4()),
        "email": "user@archon.ai",
        "aud": "authenticated",
        "iss": "https://attacker-project.supabase.co/auth/v1",
        "exp": now + 3600,
        "iat": now,
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    with pytest.raises(HTTPException) as exc_info:
        auth_verifier.verify_token(token)
    assert exc_info.value.status_code == 401
    assert "issuer" in exc_info.value.detail.lower()


def test_reject_invalid_audience(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    now = int(time.time())
    payload = {
        "sub": str(uuid4()),
        "email": "user@archon.ai",
        "aud": "wrong-audience",
        "iss": "https://test-project.supabase.co/auth/v1",
        "exp": now + 3600,
        "iat": now,
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    with pytest.raises(HTTPException) as exc_info:
        auth_verifier.verify_token(token)
    assert exc_info.value.status_code == 401
    assert "audience" in exc_info.value.detail.lower()


def test_reject_non_uuid_subject(ec_keypair, auth_verifier):
    private_key, _ = ec_keypair
    now = int(time.time())
    payload = {
        "sub": "not-a-valid-uuid-1234",
        "email": "user@archon.ai",
        "aud": "authenticated",
        "iss": "https://test-project.supabase.co/auth/v1",
        "exp": now + 3600,
        "iat": now,
    }
    token = jwt.encode(payload, private_key, algorithm="ES256", headers={"kid": "test-kid"})
    with pytest.raises(HTTPException) as exc_info:
        auth_verifier.verify_token(token)
    assert exc_info.value.status_code == 401
    assert "UUID" in exc_info.value.detail


def test_reject_missing_token(auth_verifier):
    with pytest.raises(HTTPException) as exc_info:
        auth_verifier.verify_token("")
    assert exc_info.value.status_code == 401
