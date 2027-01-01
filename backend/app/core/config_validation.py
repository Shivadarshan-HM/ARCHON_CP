from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import json
import sys
from typing import Any
from urllib.parse import urlsplit

from app.config import Settings, get_settings
from app.services.github_oauth import GitHubOAuthConfigError, GitHubTokenCipher

_VALID_ENVIRONMENTS = {"development", "test", "staging", "production"}


@dataclass
class ConfigValidationResult:
    environment: str
    valid: bool
    checks: dict[str, str] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "environment": self.environment,
            "valid": self.valid,
            "checks": self.checks,
            "errors": self.errors,
            "warnings": self.warnings,
        }


def _is_valid_http_url(value: str, *, require_https: bool = False) -> bool:
    raw = value.strip()
    if not raw or "<" in raw or ">" in raw:
        return False
    parsed = urlsplit(raw)
    if require_https and parsed.scheme != "https":
        return False
    if parsed.scheme not in {"http", "https"}:
        return False
    return bool(parsed.hostname)


def _is_valid_redis_url(value: str) -> bool:
    raw = value.strip()
    if not raw:
        return False
    parsed = urlsplit(raw)
    return parsed.scheme in {"redis", "rediss"} and bool(parsed.hostname)


def _is_valid_database_url(value: str, *, allow_sqlite: bool = True) -> bool:
    raw = value.strip()
    if not raw:
        return False
    if raw.startswith("sqlite:///"):
        return allow_sqlite and len(raw) > len("sqlite:///")
    parsed = urlsplit(raw)
    return parsed.scheme in {"postgresql", "postgresql+psycopg", "postgres"} and bool(
        parsed.hostname
    )


def validate_settings(
    settings: Settings | None = None,
    *,
    require_github_oauth: bool = False,
) -> ConfigValidationResult:
    """Validate ARCHON configuration without printing or exposing secret values."""
    cfg = settings or get_settings()
    env = (cfg.environment or "").strip().lower()
    is_strict = env in {"staging", "production"}

    checks: dict[str, str] = {}
    errors: list[str] = []
    warnings: list[str] = []

    if env not in _VALID_ENVIRONMENTS:
        checks["ENVIRONMENT"] = "invalid"
        errors.append(
            f"ENVIRONMENT must be one of {sorted(_VALID_ENVIRONMENTS)}."
        )
    else:
        checks["ENVIRONMENT"] = env

    # Core URLs
    if _is_valid_http_url(cfg.frontend_url, require_https=(env == "production")):
        checks["FRONTEND_URL"] = "ok"
    else:
        checks["FRONTEND_URL"] = "invalid"
        errors.append(
            "FRONTEND_URL must be a valid URL"
            + (" using https:// in production." if env == "production" else ".")
        )

    if _is_valid_http_url(cfg.supabase_url, require_https=True):
        checks["SUPABASE_URL"] = "ok"
    else:
        checks["SUPABASE_URL"] = "invalid"
        errors.append("SUPABASE_URL must be a valid https:// Supabase project URL.")

    # Gemini API key (presence check only)
    if cfg.gemini_api_key.strip():
        checks["GEMINI_API_KEY"] = "set"
    else:
        checks["GEMINI_API_KEY"] = "missing"
        msg = "GEMINI_API_KEY is missing; AI documentation generation and Ask ARCHON will fail."
        if is_strict:
            errors.append(msg)
        else:
            warnings.append(msg)

    # Database
    effective_db_url = (
        cfg.effective_database_url
        if cfg.database_target.strip().lower() == "neon"
        else (cfg.postgres_database_url.strip() or cfg.effective_database_url)
    )
    if _is_valid_database_url(effective_db_url, allow_sqlite=not is_strict):
        checks["DATABASE"] = "ok"
    else:
        checks["DATABASE"] = "invalid"
        if is_strict and effective_db_url.startswith("sqlite:///"):
            errors.append("SQLite DATABASE_URL is disallowed in staging/production; configure POSTGRES_DATABASE_URL.")
        else:
            errors.append("DATABASE_URL / POSTGRES_DATABASE_URL must be a valid database connection URI.")

    # CORS
    try:
        origins = cfg.parsed_cors_origins
    except ValueError as exc:
        checks["CORS_ORIGINS"] = "invalid"
        errors.append(str(exc))
    else:
        if is_strict:
            if not cfg.cors_origins.strip() or not origins:
                checks["CORS_ORIGINS"] = "missing"
                errors.append("CORS_ORIGINS must explicitly list non-localhost origins in staging/production.")
            elif any(o == "*" or o.startswith("http://localhost") for o in origins):
                checks["CORS_ORIGINS"] = "invalid"
                errors.append("Wildcard '*' and localhost CORS_ORIGINS are disallowed in staging/production.")
            else:
                checks["CORS_ORIGINS"] = f"ok ({len(origins)} origin(s))"
        else:
            checks["CORS_ORIGINS"] = f"ok ({len(origins)} origin(s))"

    # Redis
    redis_url = cfg.redis_url.strip()
    if not redis_url:
        if is_strict:
            checks["REDIS_URL"] = "missing"
            errors.append("REDIS_URL is required in staging/production for rate limiting and durable job queues.")
        else:
            checks["REDIS_URL"] = "skipped_dev"
            warnings.append("REDIS_URL is empty; local memory fallback will be used in development.")
    elif _is_valid_redis_url(redis_url):
        checks["REDIS_URL"] = "ok"
    else:
        checks["REDIS_URL"] = "invalid"
        errors.append("REDIS_URL must use redis:// or rediss:// with a valid hostname.")

    # GitHub OAuth & Fernet encryption
    has_client_id = bool(cfg.github_oauth_client_id.strip())
    has_client_secret = bool(cfg.github_oauth_client_secret.strip())
    has_enc_key = bool(cfg.github_token_encryption_key.strip())
    any_oauth_field = has_client_id or has_client_secret

    if has_enc_key:
        try:
            GitHubTokenCipher(cfg.github_token_encryption_key)
            checks["GITHUB_TOKEN_ENCRYPTION_KEY"] = "valid"
        except GitHubOAuthConfigError:
            checks["GITHUB_TOKEN_ENCRYPTION_KEY"] = "invalid"
            errors.append("GITHUB_TOKEN_ENCRYPTION_KEY is not a valid 32-byte URL-safe base64 Fernet key.")
    elif require_github_oauth or any_oauth_field:
        checks["GITHUB_TOKEN_ENCRYPTION_KEY"] = "missing"
        errors.append("GITHUB_TOKEN_ENCRYPTION_KEY is required when GitHub OAuth is enabled.")
    else:
        checks["GITHUB_TOKEN_ENCRYPTION_KEY"] = "not_configured"

    if require_github_oauth or any_oauth_field or has_enc_key:
        if has_client_id and has_client_secret:
            checks["GITHUB_OAUTH_CREDENTIALS"] = "set"
        else:
            checks["GITHUB_OAUTH_CREDENTIALS"] = "missing"
            errors.append("Both GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET are required for GitHub OAuth.")

        redirect_uri = cfg.github_oauth_redirect_uri.strip()
        if _is_valid_http_url(redirect_uri, require_https=(env == "production")) and redirect_uri.endswith(
            "/github/callback"
        ):
            checks["GITHUB_OAUTH_REDIRECT_URI"] = "ok"
        else:
            checks["GITHUB_OAUTH_REDIRECT_URI"] = "invalid"
            errors.append(
                "GITHUB_OAUTH_REDIRECT_URI must be a valid callback URL ending in /github/callback"
                + (" (https:// required in production)." if env == "production" else ".")
            )
    else:
        checks["GITHUB_OAUTH_CREDENTIALS"] = "optional_not_configured"
        checks["GITHUB_OAUTH_REDIRECT_URI"] = (
            "ok" if _is_valid_http_url(cfg.github_oauth_redirect_uri) else "invalid"
        )
        if is_strict:
            warnings.append("GitHub OAuth credentials are not configured; private repository connections will be disabled.")

    return ConfigValidationResult(
        environment=env or "unset",
        valid=len(errors) == 0,
        checks=checks,
        errors=errors,
        warnings=warnings,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate ARCHON configuration safely without exposing secret values."
    )
    parser.add_argument(
        "--require-github-oauth",
        action="store_true",
        help="Fail validation if GitHub OAuth client credentials or Fernet encryption key are missing.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit validation report as JSON.",
    )
    args = parser.parse_args(argv)

    result = validate_settings(require_github_oauth=args.require_github_oauth)
    if args.json:
        print(json.dumps(result.to_dict(), indent=2))
    else:
        print(f"ARCHON Config Validation (environment={result.environment}, valid={result.valid})")
        for key, state in result.checks.items():
            print(f"  - {key}: {state}")
        for warning in result.warnings:
            print(f"  [WARN] {warning}")
        for error in result.errors:
            print(f"  [ERROR] {error}")
    return 0 if result.valid else 1


if __name__ == "__main__":
    sys.exit(main())
