from __future__ import annotations

import json
import time
from typing import Any, Protocol

from app.config import Settings
from app.schemas.documentation import DOCUMENT_NAMES
from app.schemas.intelligence import RepositoryContext
from app.schemas.repository import RepositoryMetadata


class GeminiClient(Protocol):
    def generate_content(self, *, model: str, contents: str) -> Any:
        ...


class DocumentationGenerationError(Exception):
    pass


class GeminiDocumentationGenerator:
    def __init__(self, settings: Settings, client: GeminiClient | None = None) -> None:
        self.settings = settings
        self.last_usage_tokens: tuple[int, int] = (0, 0)
        if client is None:
            if not settings.gemini_api_key:
                raise DocumentationGenerationError("GEMINI_API_KEY is not configured.")
            from google import genai
            from google.genai import types

            self.client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options=types.HttpOptions(
                    timeout=int(settings.gemini_timeout_seconds * 1000)
                ),
            )
        else:
            self.client = client

    def generate(self, metadata: RepositoryMetadata) -> dict[str, str]:
        if metadata.intelligence is None:
            raise DocumentationGenerationError("Repository intelligence is unavailable.")
        prompt = build_prompt(
            metadata,
            metadata.intelligence,
            self.settings.documentation_context_max_chars,
        )
        response = self._generate_content(prompt)
        text = getattr(response, "text", None)
        if not isinstance(text, str) or not text.strip():
            raise DocumentationGenerationError("Gemini returned an empty response.")
        return parse_documents(text)

    def generate_synthesis(self, synthesis: dict[str, Any]) -> dict[str, str]:
        prompt = build_synthesis_prompt(synthesis, self.settings.documentation_context_max_chars)
        response = self._generate_content(prompt)
        text = getattr(response, "text", None)
        if not isinstance(text, str) or not text.strip():
            raise DocumentationGenerationError("Gemini returned an empty response.")
        return parse_documents(text)

    def _generate_content(self, prompt: str) -> Any:
        attempts = max(1, self.settings.gemini_retry_attempts)
        for attempt in range(attempts):
            try:
                response = self.client.models.generate_content(
                    model=self.settings.gemini_model,
                    contents=prompt,
                )
                usage = getattr(response, "usage_metadata", None)
                if usage is not None:
                    in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
                    out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
                    prev_in, prev_out = self.last_usage_tokens
                    self.last_usage_tokens = (prev_in + in_tok, prev_out + out_tok)
                return response
            except Exception as exc:
                if attempt + 1 >= attempts or not _is_retryable_provider_error(exc):
                    raise DocumentationGenerationError(
                        f"Gemini documentation generation failed ({_provider_error_category(exc)})."
                    ) from exc
                time.sleep(0.5 * (attempt + 1))
        raise DocumentationGenerationError("Gemini documentation generation failed.")


def _is_retryable_provider_error(error: Exception) -> bool:
    status_code = getattr(error, "code", None) or getattr(error, "status_code", None)
    if status_code in {408, 429, 500, 502, 503, 504}:
        return True
    message = str(error).lower()
    return any(
        marker in message
        for marker in ("timeout", "timed out", "temporarily unavailable", "client has been closed")
    )


def _provider_error_category(error: Exception) -> str:
    status_code = getattr(error, "code", None) or getattr(error, "status_code", None)
    if status_code in {401, 403}:
        return "authentication or permission error"
    if status_code == 404:
        return "model or endpoint not found"
    if status_code == 429:
        return "rate limit or quota exceeded"
    if status_code in {408, 500, 502, 503, 504}:
        return "temporary provider error"
    message = str(error).lower()
    if "timeout" in message or "timed out" in message:
        return "request timeout"
    if "client has been closed" in message:
        return "client lifecycle error"
    return "provider request error"


def build_prompt(
    metadata: RepositoryMetadata,
    context: RepositoryContext,
    max_chars: int,
) -> str:
    evidence = {
        "repository": {
            "full_name": metadata.full_name,
            "description": metadata.description,
            "default_branch": metadata.default_branch,
            "languages": metadata.languages,
            "detected_languages": metadata.detected_languages,
        },
        "intelligence": context.model_dump(mode="json"),
    }
    serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        reduced_intelligence = {
            "project_overview_evidence": context.project_overview_evidence,
            "technology_stack": context.technology_stack,
            "important_files": context.important_files,
            "source_analysis": [
                item.model_dump(mode="json")
                for item in context.source_analysis
                if item.important
            ],
            "dependencies": [
                edge.model_dump(mode="json") for edge in context.dependencies[:100]
            ],
            "architecture": {
                "nodes": [
                    node.model_dump(mode="json")
                    for node in context.architecture.nodes[:150]
                ],
                "edges": [
                    edge.model_dump(mode="json")
                    for edge in context.architecture.edges[:100]
                ],
            },
            "project_understanding": context.project_understanding.model_dump(
                mode="json"
            ),
        }
        reduced = {"repository": evidence["repository"], "intelligence": reduced_intelligence}
        serialized = json.dumps(reduced, separators=(",", ":"), ensure_ascii=True)
        while len(serialized) > max_chars and (
            reduced_intelligence["dependencies"]
            or reduced_intelligence["architecture"]["edges"]
            or reduced_intelligence["architecture"]["nodes"]
        ):
            reduced_intelligence["dependencies"] = reduced_intelligence["dependencies"][: max(0, len(reduced_intelligence["dependencies"]) // 2)]
            reduced_intelligence["architecture"]["edges"] = reduced_intelligence["architecture"]["edges"][: max(0, len(reduced_intelligence["architecture"]["edges"]) // 2)]
            reduced_intelligence["architecture"]["nodes"] = reduced_intelligence["architecture"]["nodes"][: max(0, len(reduced_intelligence["architecture"]["nodes"]) // 2)]
            serialized = json.dumps(reduced, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        raise DocumentationGenerationError(
            "Repository intelligence exceeds the documentation context limit."
        )
    return f"""
You are generating factual technical documentation for ARCHON.
Use only the verified repository evidence below. Never invent features, endpoints,
dependencies, commands, configuration values, or relationships. If evidence is
missing, say so explicitly. Include source paths when evidence provides them.
Environment variable names may be mentioned, but never expose values or secrets.
Return ONLY a JSON object whose keys are exactly:
{json.dumps(list(DOCUMENT_NAMES))}
Each value must be Markdown content for that document.
For ARCHITECTURE.md, include Mermaid only for relationships represented in the evidence.
For API_DOCUMENTATION.md, state when request/response details are unavailable.

VERIFIED REPOSITORY EVIDENCE:
{serialized}
""".strip()


def build_synthesis_prompt(synthesis: dict[str, Any], max_chars: int) -> str:
    serialized = json.dumps(synthesis, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        raise DocumentationGenerationError(
            "Repository synthesis exceeds the documentation context limit."
        )
    return f"""
You are generating factual technical documentation for ARCHON from a multi-pass
repository synthesis. Use only the verified pass outputs below. Never invent
features, endpoints, dependencies, commands, configuration values, or
relationships. If evidence is missing, say so explicitly. Preserve source paths
when present. Classify claims as verified static facts, resolved relationships,
inferred architectural explanations, or unknown runtime behavior. Every important
claim must include a source path and line reference when the pass evidence
provides one. Do not claim complete or 100% understanding. Return ONLY a JSON object whose keys are exactly:
{json.dumps(list(DOCUMENT_NAMES))}
Each value must be Markdown content. Include source-grounded relationships and
state uncertainty where static analysis cannot establish runtime behavior.

MULTI-PASS SYNTHESIS:
{serialized}
""".strip()


def parse_documents(text: str) -> dict[str, str]:
    candidate = text.strip()
    if candidate.startswith("```"):
        candidate = candidate.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        payload = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise DocumentationGenerationError(
            "Gemini returned invalid documentation JSON."
        ) from exc
    if not isinstance(payload, dict) or set(payload) != set(DOCUMENT_NAMES):
        raise DocumentationGenerationError(
            "Gemini returned an incomplete documentation set."
        )
    if not all(isinstance(value, str) and value.strip() for value in payload.values()):
        raise DocumentationGenerationError(
            "Gemini returned empty or invalid document content."
        )
    return {name: payload[name] for name in DOCUMENT_NAMES}
