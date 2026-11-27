from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict


# Resolve backend and project root paths deterministically based on this file's location
_CONFIG_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _CONFIG_DIR.parent
_ROOT_DIR = _BACKEND_DIR.parent

_CANDIDATE_ENV_FILES: list[Path] = [
    _BACKEND_DIR / ".env",
    _ROOT_DIR / ".env",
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


class Settings(BaseSettings):
    github_token: str = ""
    gemini_api_key: str = ""
    database_url: str = "sqlite:///./archon.db"
    postgres_database_url: str = ""
    frontend_url: str = "http://localhost:5173"
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: float = 60
    gemini_retry_attempts: int = 2
    documentation_context_max_chars: int = 50_000
    supabase_url: str = "https://myjlagzwkxufpayxyixs.supabase.co"
    supabase_jwks_url: str = ""
    admin_emails: str = "developer@archon.ai"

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
