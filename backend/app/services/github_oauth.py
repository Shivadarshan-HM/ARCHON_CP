from __future__ import annotations

from datetime import datetime, timedelta, timezone
import secrets
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
import httpx

from app.config import Settings
from app.services.documentation_store import DocumentationStore


class GitHubOAuthError(Exception):
    pass


class GitHubOAuthConfigError(GitHubOAuthError):
    pass


class GitHubTokenCipher:
    """Encrypts and decrypts per-user GitHub OAuth tokens using symmetric Fernet AEAD."""

    def __init__(self, key: str) -> None:
        raw_key = key.strip()
        if not raw_key:
            raise GitHubOAuthConfigError(
                "GITHUB_TOKEN_ENCRYPTION_KEY is not configured."
            )
        try:
            self._fernet = Fernet(raw_key.encode("utf-8"))
        except (ValueError, TypeError) as exc:
            raise GitHubOAuthConfigError(
                "GITHUB_TOKEN_ENCRYPTION_KEY must be a valid 32-byte URL-safe base64 Fernet key."
            ) from exc

    def encrypt(self, plaintext_token: str) -> str:
        return self._fernet.encrypt(plaintext_token.encode("utf-8")).decode("utf-8")

    def decrypt(self, encrypted_token: str) -> str:
        try:
            return self._fernet.decrypt(encrypted_token.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise GitHubOAuthError("Stored GitHub token could not be decrypted.") from exc


def create_oauth_authorization(
    *,
    user_id: UUID,
    store: DocumentationStore,
    settings: Settings,
    include_private_repos: bool = True,
) -> tuple[str, str]:
    if not settings.github_oauth_client_id.strip() or not settings.github_oauth_client_secret.strip():
        raise GitHubOAuthConfigError("GitHub OAuth client credentials are not configured.")
    # Require valid encryption configuration before starting OAuth flow
    GitHubTokenCipher(settings.github_token_encryption_key)

    state = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    store.save_github_oauth_state(state, user_id, expires_at)

    scope = "repo" if include_private_repos else "read:user"
    params = urlencode(
        {
            "client_id": settings.github_oauth_client_id.strip(),
            "redirect_uri": settings.github_oauth_redirect_uri.strip(),
            "scope": scope,
            "state": state,
        }
    )
    return f"https://github.com/login/oauth/authorize?{params}", state


def complete_oauth_callback(
    *,
    code: str,
    state: str,
    user_id: UUID,
    store: DocumentationStore,
    settings: Settings,
    http_client: Any = httpx,
) -> dict[str, Any]:
    if not code or not code.strip():
        raise GitHubOAuthError("Missing OAuth authorization code.")
    if not store.consume_github_oauth_state(state, user_id):
        raise GitHubOAuthError("Invalid, expired, or mismatched OAuth state.")

    cipher = GitHubTokenCipher(settings.github_token_encryption_key)
    if not settings.github_oauth_client_id.strip() or not settings.github_oauth_client_secret.strip():
        raise GitHubOAuthConfigError("GitHub OAuth client credentials are not configured.")

    token_resp = http_client.post(
        "https://github.com/login/oauth/access_token",
        headers={"Accept": "application/json", "User-Agent": "ARCHON"},
        data={
            "client_id": settings.github_oauth_client_id.strip(),
            "client_secret": settings.github_oauth_client_secret.strip(),
            "code": code.strip(),
            "redirect_uri": settings.github_oauth_redirect_uri.strip(),
        },
        timeout=15.0,
    )
    if token_resp.status_code >= 400:
        raise GitHubOAuthError("GitHub token exchange failed.")
    token_payload = token_resp.json()
    access_token = str(token_payload.get("access_token") or "").strip()
    if not access_token:
        raise GitHubOAuthError(str(token_payload.get("error_description") or "GitHub did not issue an access token."))
    scope = str(token_payload.get("scope") or "repo")

    user_resp = http_client.get(
        "https://api.github.com/user",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {access_token}",
            "User-Agent": "ARCHON",
        },
        timeout=15.0,
    )
    github_login = None
    if user_resp.status_code < 400:
        github_login = user_resp.json().get("login")

    encrypted = cipher.encrypt(access_token)
    store.save_github_token(
        user_id=user_id,
        encrypted_token=encrypted,
        github_login=github_login,
        scope=scope,
    )
    return {"connected": True, "github_login": github_login, "scope": scope}


def get_decrypted_user_github_token(
    user_id: UUID,
    store: DocumentationStore,
    settings: Settings,
) -> str | None:
    record = store.get_github_token(user_id)
    if record is None:
        return None
    cipher = GitHubTokenCipher(settings.github_token_encryption_key)
    return cipher.decrypt(record["encrypted_token"])
