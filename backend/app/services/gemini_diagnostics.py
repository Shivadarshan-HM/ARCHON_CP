from __future__ import annotations

from typing import Any

from app.config import Settings, get_settings


def check_gemini_configuration(
    settings: Settings | None = None,
    verify_connectivity: bool = False,
) -> dict[str, Any]:
    """Safely validate Gemini API key configuration and client initialization without leaking secrets."""
    if settings is None:
        settings = get_settings()

    model_name = settings.gemini_model or "gemini-2.5-flash"

    # Step 1: Check if key is configured
    if not settings.gemini_api_key or not settings.gemini_api_key.strip():
        return {
            "gemini_configured": False,
            "model": model_name,
            "client_initialized": False,
            "error": "GEMINI_API_KEY is not configured in backend/.env or environment variables.",
        }

    # Step 2: Initialize Gemini client with configured key
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options=types.HttpOptions(
                timeout=int(settings.gemini_timeout_seconds * 1000)
            ),
        )
    except Exception as exc:
        return {
            "gemini_configured": True,
            "model": model_name,
            "client_initialized": False,
            "error": f"Failed to initialize Gemini client: {type(exc).__name__}",
        }

    # Step 3: Optional live connectivity / authentication check
    if verify_connectivity:
        import time
        attempts = max(1, settings.gemini_retry_attempts)
        last_error: Exception | None = None
        for attempt in range(attempts):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents="ARCHON connectivity ping",
                )
                text = getattr(response, "text", "")
                if not isinstance(text, str) or not text.strip():
                    return {
                        "gemini_configured": True,
                        "model": model_name,
                        "client_initialized": True,
                        "connectivity_verified": False,
                        "error": "Gemini returned an empty response.",
                    }
                return {
                    "gemini_configured": True,
                    "model": model_name,
                    "client_initialized": True,
                    "connectivity_verified": True,
                }
            except Exception as exc:
                last_error = exc
                err_str = str(exc)
                if "API key not valid" in err_str or "API_KEY_INVALID" in err_str or getattr(exc, "code", None) == 400:
                    return {
                        "gemini_configured": True,
                        "model": model_name,
                        "client_initialized": False,
                        "connectivity_verified": False,
                        "error": "Gemini authentication failed: Invalid GEMINI_API_KEY credentials.",
                    }
                if attempt + 1 < attempts:
                    time.sleep(1.0)
                    continue

        return {
            "gemini_configured": True,
            "model": model_name,
            "client_initialized": True,
            "connectivity_verified": False,
            "error": f"Gemini API request error: {type(last_error).__name__}",
        }

    return {
        "gemini_configured": True,
        "model": model_name,
        "client_initialized": True,
    }
