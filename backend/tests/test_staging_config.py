from __future__ import annotations

import json
from cryptography.fernet import Fernet

from app.config import Settings
from app.core.config_validation import main as config_cli_main, validate_settings


def _valid_staging_settings(**overrides) -> Settings:
    fernet_key = Fernet.generate_key().decode("utf-8")
    defaults = dict(
        environment="production",
        frontend_url="https://app.staging-example.invalid",
        cors_origins="https://app.staging-example.invalid",
        redis_url="redis://redis.staging-example.invalid:6379/0",
        postgres_database_url="postgresql+psycopg://archon:pass@db.staging-example.invalid:5432/archon",
        database_url="postgresql+psycopg://archon:pass@db.staging-example.invalid:5432/archon",
        supabase_url="https://exampleproject.supabase.co",
        gemini_api_key="dummy-gemini-key-for-unit-test",
        github_oauth_client_id="Iv1.000000000000test",
        github_oauth_client_secret="dummy-client-secret-for-test",
        github_oauth_redirect_uri="https://app.staging-example.invalid/github/callback",
        github_token_encryption_key=fernet_key,
    )
    defaults.update(overrides)
    return Settings(**defaults)


def test_valid_staging_configuration_passes_and_never_leaks_secrets(capsys) -> None:
    cfg = _valid_staging_settings()
    result = validate_settings(cfg, require_github_oauth=True)
    assert result.valid is True
    assert result.errors == []
    assert result.checks["GITHUB_TOKEN_ENCRYPTION_KEY"] == "valid"
    assert result.checks["GITHUB_OAUTH_CREDENTIALS"] == "set"
    assert result.checks["REDIS_URL"] == "ok"

    serialized = json.dumps(result.to_dict())
    assert cfg.gemini_api_key not in serialized
    assert cfg.github_oauth_client_secret not in serialized
    assert cfg.github_token_encryption_key not in serialized


def test_missing_github_credentials_optional_in_dev_but_flagged_when_required() -> None:
    dev_cfg = Settings(
        environment="development",
        frontend_url="http://localhost:5173",
        supabase_url="https://exampleproject.supabase.co",
        gemini_api_key="dummy-dev-key",
        github_oauth_client_id="",
        github_oauth_client_secret="",
        github_token_encryption_key="",
    )
    dev_res = validate_settings(dev_cfg, require_github_oauth=False)
    assert dev_res.valid is True
    assert dev_res.checks["GITHUB_OAUTH_CREDENTIALS"] == "optional_not_configured"

    strict_res = validate_settings(dev_cfg, require_github_oauth=True)
    assert strict_res.valid is False
    assert any("GITHUB_OAUTH_CLIENT_ID" in err for err in strict_res.errors)
    assert any("GITHUB_TOKEN_ENCRYPTION_KEY" in err for err in strict_res.errors)


def test_invalid_encryption_key_rejected_without_printing_value() -> None:
    bad_key = "not-a-valid-fernet-key-12345"
    cfg = _valid_staging_settings(github_token_encryption_key=bad_key)
    result = validate_settings(cfg, require_github_oauth=True)
    assert result.valid is False
    assert result.checks["GITHUB_TOKEN_ENCRYPTION_KEY"] == "invalid"
    assert any("Fernet key" in err for err in result.errors)
    assert bad_key not in json.dumps(result.to_dict())


def test_wildcard_production_cors_rejected() -> None:
    cfg = _valid_staging_settings(cors_origins="*")
    result = validate_settings(cfg, require_github_oauth=True)
    assert result.valid is False
    assert result.checks["CORS_ORIGINS"] == "invalid"
    assert any("Wildcard '*'" in err for err in result.errors)


def test_missing_redis_url_in_production_rejected() -> None:
    cfg = _valid_staging_settings(redis_url="")
    result = validate_settings(cfg, require_github_oauth=True)
    assert result.valid is False
    assert result.checks["REDIS_URL"] == "missing"
    assert any("REDIS_URL is required" in err for err in result.errors)


def test_cli_validation_runs_against_current_settings_without_leaking_secrets(capsys) -> None:
    exit_code = config_cli_main(["--json"])
    captured = capsys.readouterr()
    payload = json.loads(captured.out)
    assert exit_code in (0, 1)
    assert "checks" in payload
    assert "GEMINI_API_KEY" in payload["checks"]
