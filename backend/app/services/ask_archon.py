from __future__ import annotations

from contextvars import ContextVar
import json
import re
import tempfile
from pathlib import Path
from typing import Any, Protocol

from app.config import Settings
from app.schemas.documentation import AskArchonResponse, AskCitation
from app.schemas.intelligence import RepositoryContext, SourceFileAnalysis
from app.schemas.repository import RepositoryMetadata
from app.services.repository_analyzer import MAX_FILE_BYTES, safe_extract, traverse_repository


MAX_SNAPSHOT_BYTES = 20 * 1024 * 1024
SECRET_KEY_PATTERN = re.compile(
    r"\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret(?:[_-]?key)?|password|passwd|private[_-]?key|credential)\b",
    re.IGNORECASE,
)


def _redact_source_secrets(source: str) -> str:
    quoted = re.compile(
        rf"({SECRET_KEY_PATTERN.pattern})(\s*[:=]\s*)(['\"])([^'\"\r\n]*)(['\"])",
        re.IGNORECASE,
    )
    source = quoted.sub(lambda match: f"{match.group(1)}{match.group(2)}{match.group(3)}[REDACTED]{match.group(5)}", source)
    unquoted = re.compile(
        rf"({SECRET_KEY_PATTERN.pattern})(\s*[:=]\s*)(?!['\"])([^,\s;#}}\]]+)",
        re.IGNORECASE,
    )
    source = unquoted.sub(lambda match: f"{match.group(1)}{match.group(2)}[REDACTED]", source)
    source = re.sub(r"(?i)(\bBearer\s+)[A-Za-z0-9._~+/-]+=*", r"\1[REDACTED]", source)
    source = re.sub(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{20,})\b", "[REDACTED]", source)
    return source


class AskGenerationError(Exception):
    pass


class AskClient(Protocol):
    def generate_content(self, *, model: str, contents: str) -> Any:
        ...


class PromptResult(tuple):
    """2-tuple (prompt, selected_paths) for backwards compatibility, with prompt_evidence_map attribute."""
    prompt_evidence_map: dict[str, Any]

    def __new__(cls, prompt: str, selected_paths: list[str], prompt_evidence_map: dict[str, Any] | None = None):
        return super().__new__(cls, (prompt, selected_paths))

    def __init__(self, prompt: str, selected_paths: list[str], prompt_evidence_map: dict[str, Any] | None = None):
        self.prompt_evidence_map = prompt_evidence_map or {}


def _terms(question: str) -> set[str]:
    return {term for term in re.findall(r"[a-zA-Z0-9_]{3,}", question.lower())}


def _score(path: str, analysis: SourceFileAnalysis, terms: set[str]) -> int:
    lower_path = path.lower()
    is_test_or_data = any(
        seg in lower_path
        for seg in ("test", "tests", "mock", "fixture", "copies", "data/copies")
    )
    wants_test = any(t in ("test", "tests", "mock", "fixture", "spec") for t in terms)
    penalty = 0 if (wants_test or not is_test_or_data) else 40

    path_matches = sum(10 for term in terms if term in lower_path)
    symbol_matches = sum(
        5 for symbol in analysis.symbols
        for term in terms
        if term in symbol.name.lower() or (symbol.qualified_name and term in symbol.qualified_name.lower())
    )
    summary_matches = sum(2 for term in terms if term in analysis.summary.lower())
    importance_bonus = 20 if analysis.important else 0

    raw = path_matches + symbol_matches + summary_matches + importance_bonus
    return max(0, raw - penalty) if raw > 0 else 0


def extract_source_snapshot(
    archive: bytes | Path, max_bytes: int = MAX_SNAPSHOT_BYTES
) -> dict[str, str]:
    with tempfile.TemporaryDirectory(prefix="archon-ask-") as directory:
        root = Path(directory)
        safe_extract(archive, root)
        extracted = [path for path in root.iterdir() if path.is_dir()]
        scan_root = extracted[0] if len(extracted) == 1 else root
        files, _, _ = traverse_repository(scan_root)
        contents: dict[str, str] = {}
        total_bytes = 0
        prioritized_files = sorted(
            files,
            key=lambda item: (
                {"source": 0, "configuration": 1, "documentation": 2}.get(item.category, 3),
                item.path,
            ),
        )
        for item in prioritized_files:
            if item.category not in {"source", "configuration", "documentation"} or item.size_bytes > MAX_FILE_BYTES:
                continue
            try:
                source = (scan_root / item.path).read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                continue
            size = len(source.encode("utf-8"))
            if total_bytes + size > max_bytes:
                continue
            contents[item.path] = _redact_source_secrets(source)
            total_bytes += size
        return contents


def _format_numbered_lines(text: str, max_chars: int) -> str:
    lines = text.splitlines()
    output_lines: list[str] = []
    current_chars = 0
    for idx, line in enumerate(lines, 1):
        formatted = f"{idx:4d} | {line}"
        if current_chars + len(formatted) + 1 > max_chars and idx > 3:
            output_lines.append(f"... [Truncated: {idx-1} of {len(lines)} lines shown]")
            break
        output_lines.append(formatted)
        current_chars += len(formatted) + 1
    return "\n".join(output_lines)


def build_ask_prompt(
    metadata: RepositoryMetadata,
    context: RepositoryContext,
    question: str,
    source_contents: dict[str, str],
    max_chars: int,
) -> PromptResult:
    terms = _terms(question)

    # Fast map of all evidence records by id
    evidence_by_id = {item.id: item for item in context.evidence}

    # 1. Identify relevant execution flows
    relevant_flows = [
        flow for flow in context.execution_flows
        if terms.intersection((flow.name + " " + " ".join(
            f"{step.node} {step.action}" for step in flow.steps
        )).lower().split())
    ][:8]
    if not relevant_flows and context.execution_flows:
        relevant_flows = context.execution_flows[:4]

    # Collect paths and evidence IDs involved in flows
    flow_paths: list[str] = []
    flow_evidence_ids: set[str] = set()
    for flow in relevant_flows:
        for step in flow.steps:
            if step.evidence_id:
                flow_evidence_ids.add(step.evidence_id)
                ev = evidence_by_id.get(step.evidence_id)
                if ev and ev.path and ev.path in source_contents and ev.path not in flow_paths:
                    flow_paths.append(ev.path)
            if step.evidence:
                match = re.search(r"([a-zA-Z0-9_\-./]+\.[a-zA-Z0-9]+)(?::(\d+))?", step.evidence)
                if match:
                    p = match.group(1)
                    if p in source_contents and p not in flow_paths:
                        flow_paths.append(p)

    # 2. Identify relevant API routes
    route_paths: list[str] = []
    is_api_query = any(t in terms for t in ("api", "route", "endpoint", "request", "http", "get", "post", "put", "delete", "flow", "execution"))
    matching_routes = [
        r for r in context.project_understanding.api_routes
        if is_api_query
        or any(
            t in (r.path or "").lower()
            or t in (r.source_path or "").lower()
            or t in (r.framework or "").lower()
            or t in (r.handler_symbol_id or "").lower()
            for t in terms
        )
    ]
    for r in matching_routes[:8]:
        if r.source_path in source_contents and r.source_path not in route_paths:
            route_paths.append(r.source_path)

    # 3. Identify relevant database models
    model_paths: list[str] = []
    is_db_query = any(t in terms for t in ("db", "database", "model", "schema", "table", "entity", "orm", "sql"))
    matching_models = [
        m for m in context.project_understanding.database_models
        if is_db_query or any(t in m.name.lower() for t in terms)
    ]
    for m in matching_models[:6]:
        if m.path in source_contents and m.path not in model_paths:
            model_paths.append(m.path)

    # 4. Rank source files from source_analysis
    ranked = sorted(
        context.source_analysis,
        key=lambda item: (_score(item.path, item, terms), item.important),
        reverse=True,
    )
    scored_paths = [
        item.path for item in ranked
        if _score(item.path, item, terms) > 0 and item.path in source_contents
    ]

    # Combine prioritized candidate paths (skipping empty files)
    candidate_paths: list[str] = []
    for p in flow_paths + route_paths + model_paths + scored_paths:
        if p not in candidate_paths and p in source_contents and source_contents[p].strip():
            candidate_paths.append(p)

    # Fallback if no candidate paths found
    if not candidate_paths:
        important_fallback = [
            item.path for item in ranked if item.important and item.path in source_contents and source_contents[item.path].strip()
        ]
        candidate_paths = important_fallback[:4] or [item.path for item in ranked if item.path in source_contents and source_contents[item.path].strip()][:4]

    selected_paths = candidate_paths[:10]
    selected_set = set(selected_paths)

    # Build symbols for selected paths
    selected_items = [item for item in context.source_analysis if item.path in selected_set]
    symbols = []
    for item in selected_items:
        ordered_symbols = sorted(
            item.symbols,
            key=lambda symbol: (
                bool(terms.intersection(_terms(f"{symbol.name} {symbol.qualified_name or ''}"))),
                symbol.line,
            ),
            reverse=True,
        )
        symbols.append({
            "path": item.path,
            "language": item.language,
            "summary": item.summary[:500],
            "parse_status": item.parse_status,
            "symbols": [
                {
                    "name": symbol.name,
                    "qualified_name": symbol.qualified_name,
                    "kind": symbol.kind,
                    "signature": symbol.signature,
                    "line": symbol.line,
                    "line_end": symbol.line_end,
                    "parent": symbol.parent,
                    "docstring": (symbol.docstring or "")[:240] or None,
                }
                for symbol in ordered_symbols[:18]
            ],
            "imports": [
                {
                    "name": item_import.name,
                    "kind": item_import.kind,
                    "target": item_import.target,
                    "imported_name": item_import.imported_name,
                    "line": item_import.line,
                }
                for item_import in item.imports[:12]
            ],
        })

    # Knowledge graph nodes and edges
    graph_nodes = [
        node.model_dump(mode="json")
        for node in context.knowledge_graph.nodes
        if node.path in selected_set or node.label.lower() in terms
    ][:70]
    node_ids = {node["id"] for node in graph_nodes}
    graph_node_by_id = {node.id: node for node in context.knowledge_graph.nodes}
    graph_edges = [
        {
            "source": edge.source,
            "source_label": graph_node_by_id[edge.source].label if edge.source in graph_node_by_id else edge.source,
            "target": edge.target,
            "target_label": graph_node_by_id[edge.target].label if edge.target in graph_node_by_id else edge.target,
            "type": edge.type,
            "evidence_file": edge.evidence_file,
            "line_start": edge.line_start,
            "line_end": edge.line_end,
            "confidence": edge.confidence,
            "resolution_status": edge.resolution_status,
            "evidence_ids": edge.evidence_ids[:2],
        }
        for edge in context.knowledge_graph.edges
        if edge.source in node_ids or edge.target in node_ids or (edge.evidence_file and edge.evidence_file in selected_set)
    ][:60]
    graph_evidence_ids = {
        evidence_id for edge in graph_edges for evidence_id in edge.get("evidence_ids", [])
    }
    graph_evidence_ids.update(flow_evidence_ids)

    # Build evidence records with stable aliases E1, E2... (filtering to real code locations)
    raw_evidence_records = [
        item for item in context.evidence
        if (item.id in graph_evidence_ids or item.path in selected_set)
        and item.line_start is not None
        and item.line_end is not None
    ][:60]

    prompt_evidence_map: dict[str, dict[str, Any]] = {}
    evidence_records_data: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_evidence_records):
        alias = f"E{idx + 1}"
        record_dict = {
            "id": alias,
            "evidence_id": item.id,
            "path": item.path,
            "line_start": item.line_start,
            "line_end": item.line_end,
            "fact_type": item.fact_type,
            "confidence": item.confidence,
            "description": item.description[:240],
        }
        evidence_records_data.append(record_dict)
        prompt_evidence_map[alias] = record_dict
        prompt_evidence_map[item.id] = record_dict

    source_char_budget = max(400, min(2500, max_chars // max(3 * len(selected_paths), 1)))

    evidence = {
        "repository": metadata.full_name,
        "question": question,
        "source_files": {
            path: _format_numbered_lines(source_contents[path], source_char_budget)
            for path in selected_paths
        },
        "symbols": symbols,
        "relationships": graph_edges,
        "evidence_records": evidence_records_data,
        "execution_flows": [
            {
                "name": flow.name,
                "uncertainty": flow.uncertainty,
                "steps": [step.model_dump(mode="json") for step in flow.steps[:10]],
            }
            for flow in relevant_flows
        ],
        "api_routes": [
            item.model_dump(mode="json")
            for item in context.project_understanding.api_routes
            if item.source_path in selected_set
        ],
        "api_calls": [
            item.model_dump(mode="json")
            for item in context.project_understanding.api_calls
            if item.source_path in selected_set
        ],
        "database_models": [
            item.model_dump(mode="json")
            for item in context.project_understanding.database_models
            if item.path in selected_set
        ],
        "database_accesses": [
            item.model_dump(mode="json")
            for item in context.project_understanding.database_accesses
            if item.source_path in selected_set
        ],
        "circular_dependencies": context.project_understanding.circular_dependencies,
    }

    serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        shrunk_budget = max(200, max_chars // max(8 * len(selected_paths), 1))
        evidence["source_files"] = {
            path: _format_numbered_lines(source_contents[path], shrunk_budget)
            for path in selected_paths
        }
        evidence["relationships"] = evidence["relationships"][:25]
        evidence["evidence_records"] = evidence["evidence_records"][:30]
        evidence["execution_flows"] = evidence["execution_flows"][:4]
        for file_analysis in evidence["symbols"]:
            file_analysis["symbols"] = file_analysis["symbols"][:8]
            file_analysis["imports"] = file_analysis["imports"][:6]
        serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        min_budget = max(100, max_chars // max(20 * len(selected_paths), 1))
        evidence["source_files"] = {
            path: _format_numbered_lines(source_contents[path], min_budget)
            for path in selected_paths
        }
        evidence["relationships"] = evidence["relationships"][:12]
        evidence["evidence_records"] = evidence["evidence_records"][:15]
        evidence["execution_flows"] = evidence["execution_flows"][:2]
        evidence["api_routes"] = evidence["api_routes"][:10]
        evidence["api_calls"] = evidence["api_calls"][:10]
        evidence["database_models"] = evidence["database_models"][:10]
        evidence["database_accesses"] = evidence["database_accesses"][:10]
        for file_analysis in evidence["symbols"]:
            file_analysis["symbols"] = file_analysis["symbols"][:4]
            file_analysis["imports"] = file_analysis["imports"][:3]
        serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        # Tier 3 reduction for tight budgets
        evidence["relationships"] = evidence["relationships"][:4]
        evidence["evidence_records"] = evidence["evidence_records"][:6]
        evidence["execution_flows"] = evidence["execution_flows"][:1]
        evidence["api_routes"] = evidence["api_routes"][:4]
        evidence["api_calls"] = evidence["api_calls"][:4]
        evidence["database_models"] = evidence["database_models"][:4]
        evidence["database_accesses"] = evidence["database_accesses"][:4]
        for file_analysis in evidence["symbols"]:
            file_analysis["symbols"] = file_analysis["symbols"][:2]
            file_analysis["imports"] = file_analysis["imports"][:2]
        serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        # Minimal skeleton reduction
        evidence["symbols"] = []
        evidence["relationships"] = []
        evidence["execution_flows"] = []
        evidence["evidence_records"] = evidence["evidence_records"][:3]
        serialized = json.dumps(evidence, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > max_chars:
        raise AskGenerationError("Relevant repository evidence exceeds the question context limit.")

    schema_example = """
OUTPUT FORMAT:
Return ONLY valid JSON matching this schema:
{
  "answer": "Detailed, professional explanation grounded in the evidence...",
  "citations": [
    {
      "evidence_id": "E1",
      "path": "backend/codetwin/api/main.py",
      "line_start": 57,
      "line_end": 59,
      "excerpt": "exact code excerpt from lines 57 to 59"
    }
  ],
  "evidence_sufficient": true,
  "confidence": 0.95
}
""".strip()

    prompt = f"""
You are Ask ARCHON. Answer the user's repository question using ONLY the verified
evidence below. Do not use general model knowledge to fill gaps.

When asked to walk through execution flows, request lifecycles, or system architecture,
synthesize the verified execution flows, route handlers, and application entry points provided in the evidence.
Walk through the concrete execution progression step-by-step and cite the specific source lines
and evidence records.

CITATION REQUIREMENTS:
1. Every citation must reference a valid file from source_files or evidence_records.
2. Each citation object in 'citations' must include:
   - 'path': exact canonical file path (e.g. "backend/codetwin/api/main.py").
   - 'line_start': 1-based start line integer (use the exact line numbers shown in the source_files prefix).
   - 'line_end': 1-based end line integer (must be >= line_start).
   - 'evidence_id': the evidence record ID (e.g. "E1" or "evidence:...") if referencing an extracted fact from evidence_records, or null.
   - 'excerpt': a short verbatim text snippet at that line range.
3. Every citation must be strictly within the provided files and line ranges. Do not cite files or line numbers not in the evidence.
4. Set 'evidence_sufficient' to true if verified evidence establishes the answer with valid citations. Only set evidence_sufficient to false if the evidence contains no relevant code or flows for the query.

{schema_example}

VERIFIED EVIDENCE:
{serialized}
""".strip()
    return PromptResult(prompt, selected_paths, prompt_evidence_map)


def _parse_response(
    text: str,
    source_contents: dict[str, str],
    context: RepositoryContext | None = None,
    prompt_paths: list[str] | None = None,
    prompt_evidence_map: dict[str, Any] | None = None,
) -> AskArchonResponse:
    candidate = text.strip()
    if candidate.startswith("```"):
        candidate = candidate.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        payload = json.loads(candidate)
        result = AskArchonResponse.model_validate({**payload, "context_files": list(source_contents)})
    except (json.JSONDecodeError, TypeError, ValueError) as exc:
        raise AskGenerationError("Gemini returned an invalid Ask ARCHON response.") from exc

    # Allowed paths pool
    allowed_paths = set(prompt_paths) if prompt_paths is not None else set(source_contents.keys())

    all_context_evidence = context.evidence if context is not None else []
    context_evidence_by_id = {item.id: item for item in all_context_evidence}

    valid: list[AskCitation] = []
    seen_citations: set[tuple[str, int, int]] = set()

    for citation in result.citations:
        norm_path = citation.path.strip().replace("\\", "/").lstrip("./").lstrip("/")
        if norm_path not in allowed_paths and "/" in norm_path:
            # Check if prefixed by repo or directory
            _, rest = norm_path.split("/", 1)
            if rest in allowed_paths:
                norm_path = rest

        if norm_path not in allowed_paths:
            raise AskGenerationError(
                f"Gemini returned a citation outside the verified evidence: '{citation.path}'."
            )
        text_lines = source_contents.get(norm_path)
        if text_lines is None:
            raise AskGenerationError(
                f"Gemini returned a citation outside the verified evidence: '{citation.path}'."
            )

        # Validate line numbers
        lines_list = text_lines.splitlines()
        line_count = len(lines_list)
        if citation.line_start < 1 or citation.line_end < citation.line_start or citation.line_end > line_count:
            raise AskGenerationError(
                f"Gemini returned a citation with invalid line numbers: lines {citation.line_start}-{citation.line_end} for '{norm_path}' (file has {line_count} lines)."
            )

        # Validate evidence_id if provided
        matched_evidence_ids: list[str] = []
        if citation.evidence_id:
            if prompt_evidence_map and citation.evidence_id in prompt_evidence_map:
                ev_data = prompt_evidence_map[citation.evidence_id]
                canonical_id = ev_data.get("evidence_id") or citation.evidence_id
                if ev_data.get("path") and ev_data["path"] != norm_path:
                    raise AskGenerationError(
                        f"Gemini returned an unknown or fabricated evidence ID: '{citation.evidence_id}'."
                    )
                matched_evidence_ids.append(canonical_id)
            elif citation.evidence_id in context_evidence_by_id:
                rec = context_evidence_by_id[citation.evidence_id]
                if rec.path and rec.path != norm_path:
                    raise AskGenerationError(
                        f"Gemini returned an unknown or fabricated evidence ID: '{citation.evidence_id}'."
                    )
                matched_evidence_ids.append(citation.evidence_id)
            else:
                raise AskGenerationError(
                    f"Gemini returned an unknown or fabricated evidence ID: '{citation.evidence_id}'."
                )

        # Match overlapping extracted facts from repository context
        overlapping_evidence = [
            item.id for item in all_context_evidence
            if item.path == norm_path
            and item.line_start is not None
            and item.line_end is not None
            and item.line_start <= citation.line_end
            and item.line_end >= citation.line_start
        ]
        for ev_id in overlapping_evidence:
            if ev_id not in matched_evidence_ids:
                matched_evidence_ids.append(ev_id)

        # Extract excerpt
        excerpt = citation.excerpt
        if not excerpt or not excerpt.strip():
            excerpt = "\n".join(lines_list[citation.line_start - 1:citation.line_end])[:800]
        else:
            excerpt = excerpt[:800]

        evidence_status = "evidence_backed" if matched_evidence_ids else "source_location_only"

        citation_key = (norm_path, citation.line_start, citation.line_end)
        if citation_key not in seen_citations:
            seen_citations.add(citation_key)
            valid.append(AskCitation(
                path=norm_path,
                line_start=citation.line_start,
                line_end=citation.line_end,
                excerpt=excerpt,
                evidence_id=citation.evidence_id,
                evidence_ids=matched_evidence_ids,
                evidence_status=evidence_status,
            ))

    result.citations = valid
    if result.evidence_sufficient and (
        not valid or any(item.evidence_status != "evidence_backed" or not item.evidence_ids for item in valid)
    ):
        result.evidence_sufficient = False

    return result


_last_ask_usage: ContextVar[tuple[int, int]] = ContextVar("archon_last_ask_usage", default=(0, 0))


def get_last_ask_usage() -> tuple[int, int]:
    return _last_ask_usage.get()


def answer_question(
    metadata: RepositoryMetadata,
    context: RepositoryContext,
    question: str,
    archive: bytes | dict[str, str],
    settings: Settings,
    client: AskClient | None = None,
) -> AskArchonResponse:
    source_contents = archive if isinstance(archive, dict) else extract_source_snapshot(archive)
    prompt_result = build_ask_prompt(
        metadata, context, question, source_contents, settings.documentation_context_max_chars
    )
    prompt = prompt_result[0]
    selected_paths = prompt_result[1]
    prompt_evidence_map = getattr(prompt_result, "prompt_evidence_map", {})

    if client is None:
        if not settings.gemini_api_key:
            raise AskGenerationError("GEMINI_API_KEY is not configured.")
        from google import genai
        from google.genai import types
        client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=int(settings.gemini_timeout_seconds * 1000)),
        )
    attempts = max(1, settings.gemini_retry_attempts)
    response = None
    last_exc = None
    for attempt in range(attempts):
        try:
            response = client.models.generate_content(model=settings.gemini_model, contents=prompt)
            break
        except Exception as exc:
            last_exc = exc
            err_str = str(exc)
            if "API key not valid" in err_str or "API_KEY_INVALID" in err_str or getattr(exc, "code", None) == 400:
                raise AskGenerationError("Gemini authentication failed: Invalid GEMINI_API_KEY credentials.") from exc
            if attempt + 1 < attempts:
                import time
                time.sleep(1.0 * (2 ** attempt))
                continue
    if response is None:
        raise AskGenerationError("Gemini Ask ARCHON generation failed.") from last_exc
    text = getattr(response, "text", None)
    if not isinstance(text, str) or not text.strip():
        raise AskGenerationError("Gemini returned an empty Ask ARCHON response.")
    _last_ask_usage.set(extract_gemini_usage_tokens(response))
    result = _parse_response(
        text,
        source_contents,
        context,
        prompt_paths=selected_paths,
        prompt_evidence_map=prompt_evidence_map,
    )
    result.context_files = selected_paths
    return result


def extract_gemini_usage_tokens(response: Any) -> tuple[int, int]:
    usage = getattr(response, "usage_metadata", None)
    if usage is None:
        return 0, 0
    in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
    out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
    return in_tok, out_tok
