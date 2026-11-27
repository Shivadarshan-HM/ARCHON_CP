from __future__ import annotations

import json
from pathlib import Path
import sys
import time

# Ensure backend directory is in sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.config import get_settings
from app.services.gemini_diagnostics import check_gemini_configuration
from app.services.documentation_generator import DocumentationGenerationError, GeminiDocumentationGenerator


def main() -> int:
    settings = get_settings()
    started = time.perf_counter()

    # Step 1: Run safe diagnostic
    diagnostic = check_gemini_configuration(settings, verify_connectivity=False)
    print("DIAGNOSTIC=" + json.dumps(diagnostic))

    if not diagnostic.get("gemini_configured"):
        print(f"STATUS=error\nMODEL={settings.gemini_model}\nERROR=GEMINI_API_KEY is not configured")
        return 1

    # Step 2: Test live connectivity
    try:
        generator = GeminiDocumentationGenerator(settings)
        response = generator.client.models.generate_content(
            model=settings.gemini_model,
            contents="Reply with exactly: ARCHON Gemini connectivity confirmed.",
        )
        text = getattr(response, "text", "")
        elapsed = time.perf_counter() - started
        if not isinstance(text, str) or not text.strip():
            print(f"STATUS=error\nMODEL={settings.gemini_model}\nELAPSED_SECONDS={elapsed:.2f}\nERROR=empty response")
            return 1
        print(f"STATUS=success\nMODEL={settings.gemini_model}\nELAPSED_SECONDS={elapsed:.2f}\nRESPONSE_RECEIVED=true")
        print(f"RESPONSE_TEXT={text.strip()}")
        return 0
    except DocumentationGenerationError as exc:
        elapsed = time.perf_counter() - started
        print(
            f"STATUS=error\nMODEL={settings.gemini_model}\n"
            f"ELAPSED_SECONDS={elapsed:.2f}\nERROR_TYPE={type(exc).__name__}\n"
            "STATUS_CODE=unavailable"
        )
        return 1
    except Exception as exc:
        elapsed = time.perf_counter() - started
        print(
            f"STATUS=error\nMODEL={settings.gemini_model}\n"
            f"ELAPSED_SECONDS={elapsed:.2f}\nERROR=provider request failed\n"
            f"ERROR_TYPE={type(exc).__name__}"
        )
        status_code = getattr(exc, "code", "unknown")
        provider_status = getattr(exc, "status", "unknown")
        print(f"STATUS_CODE={status_code}\nPROVIDER_STATUS={provider_status}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
