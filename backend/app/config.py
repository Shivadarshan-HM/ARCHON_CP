from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values, load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict


# Resolve backend and project root paths deterministically based on this file's location
_CONFIG_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _CONFIG_DIR.parent
_ROOT_DIR = _BACKEND_DIR.parent

_CANDIDATE_ENV_FILES: list[Path] = [
    _BACKEND_DIR / ".env",
    _ROOT_DIR / ".env",
    _ROOT_DIR / ".env.local",
]

# If GEMINI_API_KEY or GITHUB_TOKEN is present in os.environ but empty/whitespace,
# remove it so it does not override valid values in the .env file.
for key in ("GEMINI_API_KEY", "GITHUB_TOKEN"):
    if key in os.environ and not os.environ[key].strip():
        del os.environ[key]

# Ensure python-dotenv loads the existing .env file into os.environ
for env_path in _CANDIDATE_ENV_FILES:
    if env_path.is_file():
        load_dotenv(env_path, override=False)

_EXISTING_ENV_FILES = tuple(str(f) for f in _CANDIDATE_ENV_FILES if f.is_file()) or (".env",)
_LOCAL_NEON_ENV_PATH = _ROOT_DIR / ".env.local"


def _read_local_neon_env_var(key: str) -> str:
    if not _LOCAL_NEON_ENV_PATH.is_file():
        return ""
    values = dotenv_values(_LOCAL_NEON_ENV_PATH)
    return (values.get(key) or "").strip()


def _normalized_pg_host(url: str) -> str:
    host = (urlsplit(url.strip()).hostname or "").lower()
    return host.replace("-pooler", "")


class Settings(BaseSettings):
    github_token: str = ""
    gemini_api_key: str = ""
    database_url: str = "sqlite:///./archon.db"
    database_url_unpooled: str = ""
    database_target: str = "default"
    neon_branch: str = ""
    neon_realtime_url: str = ""
    postgres_database_url: str = ""
    frontend_url: str = "http://localhost:5173"
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: float = 60
    gemini_retry_attempts: int = 2
    documentation_context_max_chars: int = 50_000
    supabase_url: str = "https://myjlagzwkxufpayxyixs.supabase.co"
    supabase_jwks_url: str = ""
    admin_emails: str = "developer@archon.ai"
    environment: str = "development"
    redis_url: str = "redis://127.0.0.1:6379/0"
    rate_limit_enabled: bool = True
    rate_limit_window_seconds: int = 60
    rate_limit_analyze_per_user: int = 10
    rate_limit_documentation_per_user: int = 10
    rate_limit_ask_per_user: int = 30
    rate_limit_unauthenticated_per_ip: int = 30
    analysis_cache_max_entries: int = 64
    analysis_cache_ttl_seconds: int = 900
    analysis_max_concurrency: int = 1
    max_archive_bytes: int = 30 * 1024 * 1024
    enable_embedded_worker: bool = False
    job_max_attempts: int = 3
    job_poll_timeout_seconds: int = 5
    job_visibility_timeout_seconds: int = 300
    worker_recovery_interval_seconds: float = 300.0
    worker_idle_max_sleep_seconds: float = 30.0
    snapshot_retention_keep: int = 5
    cors_origins: str = ""
    github_oauth_client_id: str = ""
    github_oauth_client_secret: str = ""
    github_oauth_redirect_uri: str = "http://localhost:5173/github/callback"
    github_token_encryption_key: str = ""
    usage_monthly_analyze_limit: int = 25
    usage_monthly_documentation_limit: int = 10
    usage_monthly_ask_limit: int = 50

    @property
    def parsed_cors_origins(self) -> list[str]:
        candidates: list[str] = []
        raw_parts = [p.strip().rstrip("/") for p in self.cors_origins.split(",") if p.strip()]
        if not raw_parts and self.frontend_url.strip():
            raw_parts = [self.frontend_url.strip().rstrip("/")]
        is_prod = self.environment.strip().lower() == "production"
        for origin in raw_parts:
            if origin == "*":
                if is_prod:
                    raise ValueError(
                        "Wildcard '*' CORS origin is disallowed in production when credentials are enabled."
                    )
                candidates.append(origin)
                continue
            if not (origin.startswith("https://") or origin.startswith("http://")):
                raise ValueError(f"Invalid CORS origin scheme: {origin!r}")
            if is_prod and origin.startswith("http://localhost"):
                continue
            if origin not in candidates:
                candidates.append(origin)
        return candidates

    @property
    def jwks_url(self) -> str:
        if self.supabase_jwks_url:
            return self.supabase_jwks_url
        base = self.supabase_url.rstrip("/")
        return f"{base}/auth/v1/.well-known/jwks.json"

    @property
    def auth_issuer(self) -> str:
        base = self.supabase_url.rstrip("/")
        return f"{base}/auth/v1"

    @property
    def parsed_admin_emails(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def effective_database_url(self) -> str:
        target = self.database_target.strip().lower()
        if target == "neon":
            for candidate in (self.database_url.strip(), self.postgres_database_url.strip()):
                if candidate and "neon.tech" in candidate.lower():
                    return candidate
            local_neon = _read_local_neon_env_var("DATABASE_URL")
            if local_neon:
                return local_neon
        if (
            self.database_url.strip() == "sqlite:///./archon.db"
            and self.postgres_database_url.strip()
        ):
            return self.postgres_database_url.strip()
        return self.database_url.strip()

    @property
    def effective_migration_url(self) -> str:
        db_url = self.effective_database_url
        target = self.database_target.strip().lower()
        unpooled = self.database_url_unpooled.strip()
        if target == "neon":
            if unpooled and "neon.tech" in unpooled.lower():
                return unpooled
            local_unpooled = _read_local_neon_env_var("DATABASE_URL_UNPOOLED")
            if local_unpooled:
                return local_unpooled
            return db_url
        if unpooled and _normalized_pg_host(unpooled) == _normalized_pg_host(db_url):
            return unpooled
        return db_url

    @property
    def GEMINI_API_KEY(self) -> str:
        return self.gemini_api_key

    @property
    def GITHUB_TOKEN(self) -> str:
        return self.github_token

    model_config = SettingsConfigDict(
        env_file=_EXISTING_ENV_FILES,
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
