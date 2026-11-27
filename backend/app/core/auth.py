from __future__ import annotations

import logging
import threading
import time
from typing import Any
from uuid import UUID

import jwt
from jwt import PyJWKClient
from pydantic import BaseModel, EmailStr
from fastapi import Depends, HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

# Security scheme for FastAPI OpenAPI documentation
security_bearer = HTTPBearer(auto_error=False)


class UserContext(BaseModel):
    """Authenticated user context extracted from verified Supabase JWT."""
    id: UUID
    email: str
    role: str = "authenticated"
    is_admin: bool = False


class SupabaseAuthVerifier:
    """Validates Supabase JWTs against the public JWKS endpoint with caching and rotation."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._jwks_client: PyJWKClient | None = None
        self._lock = threading.Lock()
        self._last_refresh_time: float = 0.0
        self._refresh_cooldown: float = 10.0  # seconds

    def _get_jwks_client(self) -> PyJWKClient:
        if self._jwks_client is None:
            with self._lock:
                if self._jwks_client is None:
                    self._jwks_client = PyJWKClient(
                        self.settings.jwks_url,
                        cache_keys=True,
                        max_cached_keys=16,
                        lifespan=3600,
                    )
        return self._jwks_client

    def verify_token(self, token: str) -> UserContext:
        """Verify JWT signature using public JWKS and validate claims.
        
        Raises HTTPException(401) on any failure.
        """
        if not token or not token.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing authorization token",
                headers={"WWW-Authenticate": "Bearer"},
            )

        token = token.strip()

        # Step 1: Decode header to inspect algorithm and key id
        try:
            unverified_header = jwt.get_unverified_header(token)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed authorization token header",
                headers={"WWW-Authenticate": "Bearer error=\"invalid_token\""},
            ) from exc

        alg = unverified_header.get("alg")
        if alg != "ES256":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Disallowed token algorithm: {alg!r}. Only ES256 is accepted.",
                headers={"WWW-Authenticate": "Bearer error=\"invalid_token\""},
            )

        kid = unverified_header.get("kid")
        if not kid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token header missing kid (Key ID)",
                headers={"WWW-Authenticate": "Bearer error=\"invalid_token\""},
            )

        # Step 2: Retrieve public signing key from JWKS
        jwks_client = self._get_jwks_client()
        try:
            signing_key = jwks_client.get_signing_key_from_jwt(token)
        except Exception as exc:
            # Check if key rotation occurred
            now = time.time()
            with self._lock:
                if now - self._last_refresh_time > self._refresh_cooldown:
                    self._last_refresh_time = now
                    try:
                        self._jwks_client = PyJWKClient(
                            self.settings.jwks_url,
                            cache_keys=True,
                            max_cached_keys=16,
                            lifespan=3600,
                        )
                        signing_key = self._jwks_client.get_signing_key_from_jwt(token)
                    except Exception:
                        signing_key = None
                else:
                    signing_key = None

            if not signing_key:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Unknown token signing key",
                    headers={"WWW-Authenticate": "Bearer error=\"invalid_token\""},
                ) from exc

        # Step 3: Verify signature and validate claims
        try:
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                audience="authenticated",
                issuer=self.settings.auth_issuer,
                leeway=60,  # 60s clock skew allowance
                options={
                    "require": ["exp", "iss", "aud", "sub"],
                    "verify_exp": True,
                    "verify_iss": True,
                    "verify_aud": True,
                },
            )
        except jwt.ExpiredSignatureError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication token has expired",
                headers={
                    "WWW-Authenticate": 'Bearer error="invalid_token", error_description="The token has expired"'
                },
            ) from exc
        except jwt.InvalidIssuerError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token issuer",
                headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
            ) from exc
        except jwt.InvalidAudienceError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token audience",
                headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
            ) from exc
        except jwt.PyJWTError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid authentication token: {exc}",
                headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
            ) from exc

        # Step 4: Validate subject UUID
        sub = payload.get("sub")
        try:
            user_id = UUID(str(sub))
        except (ValueError, TypeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token subject is not a valid UUID",
                headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
            ) from exc

        email = str(payload.get("email") or "").strip().lower()
        role = str(payload.get("role") or "authenticated")
        is_admin = email in self.settings.parsed_admin_emails

        return UserContext(
            id=user_id,
            email=email,
            role=role,
            is_admin=is_admin,
        )


_default_verifier: SupabaseAuthVerifier | None = None


def get_auth_verifier() -> SupabaseAuthVerifier:
    global _default_verifier
    if _default_verifier is None:
        _default_verifier = SupabaseAuthVerifier()
    return _default_verifier


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
    verifier: SupabaseAuthVerifier = Depends(get_auth_verifier),
) -> UserContext:
    """Dependency: Mandates a verified Supabase JWT and returns UserContext."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authorization credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verifier.verify_token(credentials.credentials)


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
    verifier: SupabaseAuthVerifier = Depends(get_auth_verifier),
) -> UserContext | None:
    """Dependency: Returns UserContext if valid credentials provided; else None."""
    if credentials is None or not credentials.credentials:
        return None
    try:
        return verifier.verify_token(credentials.credentials)
    except HTTPException:
        return None


def get_admin_user(
    current_user: UserContext = Depends(get_current_user),
) -> UserContext:
    """Dependency: Enforces server-side administrator authorization."""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative privileges required",
        )
    return current_user
