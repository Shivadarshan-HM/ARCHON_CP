from __future__ import annotations

from contextvars import ContextVar
from datetime import datetime, timezone
import json
import logging
import re
from typing import Any

_request_id_ctx: ContextVar[str | None] = ContextVar("archon_request_id", default=None)

_SENSITIVE_FIELD_NAMES = {
    "api_key",
    "gemini_api_key",
    "github_token",
    "access_token",
    "refresh_token",
    "client_secret",
    "password",
    "passwd",
    "secret",
    "authorization",
    "token",
    "source_code",
    "source_files",
    "raw_source",
    "content",
    "private_key",
}

_SECRET_TEXT_PATTERNS = [
    re.compile(r"(?i)(\bBearer\s+)[A-Za-z0-9._~+/-]+=*"),
    re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|sb_secret_[A-Za-z0-9_-]{12,})\b"),
    re.compile(r"(?i)\b(api[_-]?key|access[_-]?token|client[_-]?secret|password|secret)\s*[:=]\s*(['\"]?)[^\s,'\";]+(['\"]?)"),
]


def set_request_id(request_id: str | None) -> Any:
    return _request_id_ctx.set(request_id)


def reset_request_id(token: Any) -> None:
    _request_id_ctx.reset(token)


def get_request_id() -> str | None:
    return _request_id_ctx.get()


def redact_sensitive_text(text: str) -> str:
    cleaned = text
    cleaned = _SECRET_TEXT_PATTERNS[0].sub(r"\1[REDACTED]", cleaned)
    cleaned = _SECRET_TEXT_PATTERNS[1].sub("[REDACTED]", cleaned)
    cleaned = _SECRET_TEXT_PATTERNS[2].sub(r"\1=[REDACTED]", cleaned)
    return cleaned


def redact_sensitive_data(value: Any, *, key_name: str | None = None) -> Any:
    if key_name and key_name.lower() in _SENSITIVE_FIELD_NAMES:
        return "[REDACTED]"
    if isinstance(value, dict):
        return {
            str(k): redact_sensitive_data(v, key_name=str(k))
            for k, v in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [redact_sensitive_data(item) for item in value]
    if isinstance(value, str):
        return redact_sensitive_text(value)
    return value


class StructuredJsonFormatter(logging.Formatter):
    """Formats operational log records as redacted single-line JSON."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive_text(record.getMessage()),
        }
        req_id = getattr(record, "request_id", None) or get_request_id()
        if req_id:
            payload["request_id"] = req_id
        for attr in ("job_id", "user_id", "operation", "duration_ms", "outcome", "error_category"):
            val = getattr(record, attr, None)
            if val is not None:
                payload[attr] = redact_sensitive_data(val, key_name=attr)
        return json.dumps(payload, default=str, ensure_ascii=True)


def log_operation(
    logger: logging.Logger,
    *,
    operation: str,
    outcome: str,
    duration_ms: float | None = None,
    request_id: str | None = None,
    job_id: str | None = None,
    user_id: Any = None,
    error_category: str | None = None,
    level: int = logging.INFO,
    message: str | None = None,
) -> None:
    extra = {
        "request_id": request_id or get_request_id(),
        "job_id": job_id,
        "user_id": str(user_id) if user_id is not None else None,
        "operation": operation,
        "duration_ms": round(duration_ms, 2) if duration_ms is not None else None,
        "outcome": outcome,
        "error_category": error_category,
    }
    logger.log(level, redact_sensitive_text(message or f"{operation}:{outcome}"), extra=extra)
