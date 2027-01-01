from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
from typing import Any

from app.config import Settings
from app.schemas.intelligence import RepositoryContext
from app.schemas.repository import RepositoryMetadata
from app.services.documentation_generator import (
    DocumentationGenerationError,
    GeminiDocumentationGenerator,
)
from app.services.documentation_store import DocumentationStore


PASS_NAMES = {
    1: "source-facts",
    2: "file-and-symbol-analysis",
    3: "subsystem-synthesis",
    4: "relationship-resolution",
    5: "workflow-analysis",
    6: "architecture-synthesis",
    7: "documentation-generation",
    8: "evidence-validation",
}
SYNTHESIS_CACHE_VERSION = "3"
DOCUMENTATION_CACHE_VERSION = "2"


def archive_fingerprint(archive: bytes | Path) -> str:
    if isinstance(archive, Path):
        digest = hashlib.sha256()
        with archive.open("rb") as handle:
            for chunk in iter(lambda: handle.read(65_536), b""):
                digest.update(chunk)
        return digest.hexdigest()
    return hashlib.sha256(archive).hexdigest()


def synthesis_pass_fingerprint(fingerprint: str) -> str:
    return hashlib.sha256(
        f"synthesis:{SYNTHESIS_CACHE_VERSION}:{fingerprint}".encode("utf-8")
    ).hexdigest()


def documentation_cache_fingerprint(fingerprint: str) -> str:
    return hashlib.sha256(
        f"documentation:{DOCUMENTATION_CACHE_VERSION}:{SYNTHESIS_CACHE_VERSION}:{fingerprint}".encode("utf-8")
    ).hexdigest()


def _pass_result(metadata: RepositoryMetadata, context: RepositoryContext) -> list[dict[str, Any]]:
    source = [
        {
            "path": item.path,
            "language": item.language,
            "summary": item.summary,
            "symbols": [symbol.model_dump(mode="json") for symbol in item.symbols[:40]],
            "imports": [item_import.model_dump(mode="json") for item_import in item.imports[:20]],
        }
        for item in context.source_analysis[:120]
    ]
    subsystems = [item.model_dump(mode="json") for item in context.project_understanding.subsystems]
    relationships = [
        edge.model_dump(mode="json") for edge in context.knowledge_graph.edges[:250]
    ]
    workflows = [flow.model_dump(mode="json") for flow in context.execution_flows]
    evidence_ids = {
        evidence_id
        for item in context.project_understanding.subsystems
        for evidence_id in item.evidence_ids
    }
    for collection in (
        context.project_understanding.api_routes,
        context.project_understanding.api_calls,
        context.project_understanding.database_models,
        context.project_understanding.database_accesses,
        context.project_understanding.deployment_resources,
    ):
        for item in collection:
            evidence_ids.update(getattr(item, "evidence_ids", []))
            evidence_id = getattr(item, "evidence_id", None)
            if evidence_id:
                evidence_ids.add(evidence_id)
    for flow in context.execution_flows:
        evidence_ids.update(step.evidence_id for step in flow.steps if step.evidence_id)
    for edge in context.knowledge_graph.edges:
        if edge.type in {"CALLS", "ROUTES_TO", "READS_FROM", "WRITES_TO", "DEPLOYS"}:
            evidence_ids.update(edge.evidence_ids)
    evidence = [
        item.model_dump(mode="json")
        for item in context.evidence
        if item.id in evidence_ids
    ][:800]
    architecture = {
        "applications": context.project_understanding.applications,
        "layers": context.project_understanding.layers,
        "roles": context.project_understanding.architecture_roles,
        "runtime_environments": context.project_understanding.runtime_environments,
        "build_tools": context.project_understanding.build_tools,
        "deployment_configuration": context.project_understanding.deployment_configuration,
        "deployment_resources": [item.model_dump(mode="json") for item in context.project_understanding.deployment_resources],
        "api_routes": [item.model_dump(mode="json") for item in context.project_understanding.api_routes],
        "api_calls": [item.model_dump(mode="json") for item in context.project_understanding.api_calls],
        "database_models": [item.model_dump(mode="json") for item in context.project_understanding.database_models],
        "database_accesses": [item.model_dump(mode="json") for item in context.project_understanding.database_accesses],
        "circular_dependencies": context.project_understanding.circular_dependencies,
    }
    return [
        {"phase": PASS_NAMES[1], "facts": {"repository": metadata.full_name, "languages": metadata.detected_languages, "important_files": context.important_files, "evidence": evidence}},
        {"phase": PASS_NAMES[2], "files": source},
        {"phase": PASS_NAMES[3], "subsystems": subsystems, "technology_stack": context.technology_stack},
        {
            "phase": PASS_NAMES[4],
            "relationships": relationships,
            "provenance_rule": "Use edge evidence_file and line_start/line_end; unresolved or inferred edges are not verified facts.",
        },
        {
            "phase": PASS_NAMES[5],
            "workflows": workflows,
            "provenance_rule": "Execution flows are static reconstructions; confidence below 1.0 is inferred and runtime behavior remains unknown.",
        },
        {"phase": PASS_NAMES[6], "architecture": architecture},
    ]


def synthesize(
    metadata: RepositoryMetadata,
    context: RepositoryContext,
    fingerprint: str,
    store: DocumentationStore,
    settings: Settings,
    client: Any = None,
    generator: Any = None,
    user_id: Any = None,
) -> tuple[dict[str, str], list[dict[str, Any]]]:
    passes: list[dict[str, Any]] = []
    pass_fingerprint = synthesis_pass_fingerprint(fingerprint)
    for number, result in enumerate(_pass_result(metadata, context), start=1):
        cached = store.get_pass(metadata.full_name, pass_fingerprint, number, user_id=user_id)
        if cached is None:
            store.save_pass(metadata.full_name, pass_fingerprint, number, result, user_id=user_id)
            cached = result
        passes.append(cached)

    synthesis = {
        "repository": metadata.full_name,
        "passes": passes,
        "source_grounding": {
            "verified_static_facts": "File classifications, extracted symbols, imports, and explicit configuration evidence.",
            "resolved_relationships": "Graph edges with resolution_status=resolved and evidence locations.",
            "inferred_explanations": "Architecture roles and execution steps marked inferred or with confidence below 1.0.",
            "unknown_runtime_behavior": "Dynamic dispatch, deployment behavior, authentication enforcement, performance, and unobserved runtime paths.",
        },
    }
    serialized = json.dumps(synthesis, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > settings.documentation_context_max_chars:
        synthesis["passes"][1]["files"] = synthesis["passes"][1]["files"][:40]
        synthesis["passes"][2]["subsystems"] = synthesis["passes"][2]["subsystems"][:80]
        synthesis["passes"][3]["relationships"] = synthesis["passes"][3]["relationships"][:120]
        synthesis["passes"][0]["facts"]["evidence"] = synthesis["passes"][0]["facts"]["evidence"][:200]
        serialized = json.dumps(synthesis, separators=(",", ":"), ensure_ascii=True)
    if len(serialized) > settings.documentation_context_max_chars:
        raise DocumentationGenerationError("Multi-pass synthesis exceeds the documentation context limit.")

    active_generator = generator or GeminiDocumentationGenerator(settings, client)
    if hasattr(active_generator, "generate_synthesis"):
        documents = active_generator.generate_synthesis(synthesis)
    else:
        documents = active_generator.generate(metadata)
    validated = _validate_documents(documents, context)
    store.save_pass(metadata.full_name, pass_fingerprint, 7, {"documents": documents}, user_id=user_id)
    store.save_pass(metadata.full_name, pass_fingerprint, 8, {"validated": validated}, user_id=user_id)
    return documents, passes


def _validate_documents(documents: dict[str, str], context: RepositoryContext) -> dict[str, Any]:
    source_by_path = {item.path: item for item in context.source_analysis}
    evidence_by_path: dict[str, list[Any]] = {}
    for record in context.evidence:
        if record.path:
            evidence_by_path.setdefault(record.path, []).append(record)
    known_paths = set(source_by_path)
    known_paths.update(evidence_by_path)
    known_paths.update(context.important_files)
    known_paths.update(context.project_understanding.configuration_files)
    known_paths.update(context.project_understanding.deployment_configuration)
    known_paths.update(context.project_understanding.package_manifests)
    known_paths.update(context.project_understanding.environment_files)
    line_counts = {
        item.path: item.line_count
        for item in context.source_analysis
        if item.line_count is not None
    }
    path_matches: dict[str, re.Pattern[str]] = {
        path: re.compile(
            rf"(?<![\w./-]){re.escape(path)}(?::(\d+)(?:-(\d+))?(?!\d))?(?=$|[\s`),.;\]}}])"
        )
        for path in sorted(known_paths, key=len, reverse=True)
    }
    file_reference_pattern = re.compile(
        r"(?<![\w./-])(?P<path>(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.(?:py|pyi|js|jsx|ts|tsx|vue|java|kt|go|rs|rb|php|c|cpp|cs|swift|sql|json|toml|ya?ml|xml|md|sh|tf|env))(?:[:#]L?(?P<start>\d+)(?:-(?:L)?(?P<end>\d+))?)?",
        re.IGNORECASE,
    )
    verified_references: list[dict[str, Any]] = []
    invalid_references: list[dict[str, Any]] = []
    document_references: dict[str, list[dict[str, Any]]] = {}

    for document_name, content in documents.items():
        doc_refs: list[dict[str, Any]] = []
        consumed: list[tuple[int, int]] = []
        for path, pattern in path_matches.items():
            for match in pattern.finditer(content):
                start = int(match.group(1)) if match.group(1) else None
                end = int(match.group(2)) if match.group(2) else start
                doc_line = content.count("\n", 0, match.start()) + 1
                source_records = evidence_by_path.get(path, [])
                matching_records = [
                    record for record in source_records
                    if start is None
                    or (
                        record.line_start is not None
                        and record.line_end is not None
                        and record.line_start <= end
                        and record.line_end >= start
                    )
                ]
                line_count = line_counts.get(path)
                invalid_reason = None
                if start is not None and (end is None or end < start):
                    invalid_reason = "line range ends before it starts"
                elif start is not None and line_count is not None and end is not None and end > line_count:
                    invalid_reason = f"line range exceeds source length ({line_count} lines)"
                ref = {
                    "document": document_name,
                    "document_line": doc_line,
                    "path": path,
                    "line_start": start,
                    "line_end": end,
                    "evidence_ids": [record.id for record in matching_records[:20]],
                    "status": "invalid" if invalid_reason else (
                        "evidence_backed" if start is not None and matching_records
                        else "valid_location_unmapped" if start is not None
                        else "path_only"
                    ),
                    "reason": invalid_reason,
                }
                if invalid_reason:
                    invalid_references.append(ref)
                else:
                    verified_references.append(ref)
                    doc_refs.append(ref)
                consumed.append((match.start(), match.end()))
        for match in file_reference_pattern.finditer(content):
            if any(start <= match.start() < end for start, end in consumed):
                continue
            if match.group("path") == document_name:
                continue
            ref = {
                "document": document_name,
                "document_line": content.count("\n", 0, match.start()) + 1,
                "path": match.group("path"),
                "line_start": int(match.group("start")) if match.group("start") else None,
                "line_end": int(match.group("end") or match.group("start")) if match.group("start") else None,
                "evidence_ids": [],
                "status": "invalid",
                "reason": "path is not present in analyzed repository evidence",
            }
            invalid_references.append(ref)
        document_references[document_name] = doc_refs

    known_routes = {
        (route.method.upper(), _normalize_documentation_path(route.path))
        for route in context.project_understanding.api_routes
    }
    unsupported_endpoints: list[dict[str, Any]] = []
    endpoint_pattern = re.compile(
        r"\b(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(/[^\s`),;]+)",
        re.IGNORECASE,
    )
    for document_name, content in documents.items():
        for match in endpoint_pattern.finditer(content):
            method = match.group(1).upper()
            endpoint = match.group(2).rstrip(".,:")
            if (method, _normalize_documentation_path(endpoint)) not in known_routes:
                unsupported_endpoints.append({
                    "document": document_name,
                    "document_line": content.count("\n", 0, match.start()) + 1,
                    "method": method,
                    "path": endpoint,
                    "reason": "endpoint does not match an extracted in-repository route",
                })

    graph_nodes = {node.id: node for node in context.knowledge_graph.nodes}
    graph_relations = {
        (graph_nodes[edge.source].label.casefold(), graph_nodes[edge.target].label.casefold())
        for edge in context.knowledge_graph.edges
        if edge.source in graph_nodes and edge.target in graph_nodes
    }
    unverified_diagram_edges: list[dict[str, Any]] = []
    for document_name, content in documents.items():
        inside_mermaid = False
        node_labels: dict[str, str] = {}
        current_diagram_start = 0
        for line_number, line in enumerate(content.splitlines(), start=1):
            if line.strip().startswith("```"):
                inside_mermaid = "mermaid" in line.casefold() if not inside_mermaid else False
                if inside_mermaid:
                    current_diagram_start = line_number
                    node_labels = {}
                continue
            if not inside_mermaid:
                continue
            for declaration in re.finditer(
                r"([A-Za-z_]\w*)\s*[\[({]\s*[\"']?(.+?)[\"']?\s*[\])}]",
                line,
            ):
                node_labels[declaration.group(1)] = declaration.group(2).strip(" \"'[](){}")
            relation = re.match(
                r"\s*([A-Za-z_]\w*)(?:\s*[\[({].*?[\])}])?\s*(?:-->|---|==>|-\.->|==>)\s*(?:\|[^|]*\|\s*)?([A-Za-z_]\w*)",
                line,
            )
            if not relation:
                continue
            left_id, right_id = relation.groups()
            left = node_labels.get(left_id, left_id).casefold()
            right = node_labels.get(right_id, right_id).casefold()
            if (left, right) not in graph_relations:
                unverified_diagram_edges.append({
                    "document": document_name,
                    "document_line": line_number,
                    "diagram_start_line": current_diagram_start,
                    "source": left,
                    "target": right,
                    "reason": "diagram edge is not present in the normalized knowledge graph",
                })

    manifest_paths = set(context.project_understanding.package_manifests)
    deployment_paths = set(context.project_understanding.deployment_configuration)
    unverified_commands: list[dict[str, Any]] = []
    command_pattern = re.compile(
        r"^\s*(?:\$\s*)?(npm|pnpm|yarn|bun|pip|uv|poetry|python|docker(?:\s+compose)?|make)\b(.*)$",
        re.IGNORECASE,
    )
    for document_name, content in documents.items():
        for line_number, line in enumerate(content.splitlines(), start=1):
            match = command_pattern.match(line)
            if not match:
                continue
            command, args = match.group(1).casefold(), match.group(2).strip()
            supported = False
            reason = "command semantics or configured script were not verified from repository files"
            if command in {"npm", "pnpm", "yarn", "bun"}:
                supported = any(path.endswith("package.json") for path in manifest_paths)
                reason = "package manifest was not detected" if not supported else reason
                if re.match(r"run\s+", args):
                    reason = "package script names are not indexed by this verifier"
                    supported = False
            elif command == "pip" and re.search(r"-r\s+requirements\.txt", args):
                supported = "requirements.txt" in manifest_paths or any(path.endswith("/requirements.txt") for path in manifest_paths)
                reason = "referenced requirements file was not detected"
            elif command == "uv":
                supported = any(path.endswith("pyproject.toml") for path in manifest_paths)
                reason = "pyproject.toml was not detected" if not supported else reason
                if args.startswith("run "):
                    reason = "the invoked Python module or command is not statically verified"
                    supported = False
            elif command == "poetry":
                supported = any(path.endswith("pyproject.toml") for path in manifest_paths)
                reason = "pyproject.toml was not detected" if not supported else reason
            elif command.startswith("docker"):
                supported = bool(deployment_paths)
                reason = "no deployment configuration was detected" if not supported else "Docker CLI syntax and service names were not fully validated"
                supported = False
            elif command == "python":
                supported = False
            elif command == "make":
                supported = False
            if not supported:
                unverified_commands.append({
                    "document": document_name,
                    "document_line": line_number,
                    "command": line.strip(),
                    "reason": reason,
                })

    symbol_names = {item.name for item in context.symbol_index}
    qualified_symbols = {item.qualified_name for item in context.symbol_index}
    unverified_symbols: list[dict[str, Any]] = []
    for document_name, content in documents.items():
        inside_code = False
        for line_number, line in enumerate(content.splitlines(), start=1):
            if line.strip().startswith("```"):
                inside_code = not inside_code
                continue
            if inside_code:
                continue
            for match in re.finditer(r"(?<!`)`([^`]+)`(?!`)", line):
                candidate = match.group(1).strip()
                if "/" in candidate or "." in candidate and candidate.split(".")[-1].lower() in {"py", "js", "jsx", "ts", "tsx", "md", "json", "toml", "yaml", "yml", "sql"}:
                    continue
                call_match = re.fullmatch(r"([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\([^)]*\)", candidate)
                qualified_match = re.fullmatch(r"[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+", candidate)
                token = call_match.group(1) if call_match else candidate if qualified_match else None
                if token and token not in qualified_symbols and token not in symbol_names:
                    unverified_symbols.append({
                        "document": document_name,
                        "document_line": line_number,
                        "symbol": token,
                        "reason": "symbol was not found in the extracted symbol index",
                    })

    unverified_claims: list[dict[str, Any]] = []
    total_claims = 0
    claims_with_citations = 0
    explicit_unknown = re.compile(
        r"\b(not established|not detected|not available|unknown|cannot determine|could not be determined|no evidence was found)\b",
        re.IGNORECASE,
    )
    for document_name, content in documents.items():
        for start_line, end_line, claim in _markdown_claim_blocks(content):
            if len(re.findall(r"\b\w+\b", claim)) < 5:
                continue
            total_claims += 1
            if explicit_unknown.search(claim):
                continue
            citations = [
                item for item in document_references.get(document_name, [])
                if start_line <= item["document_line"] <= end_line
            ]
            evidence_backed = any(item["status"] == "evidence_backed" for item in citations)
            if evidence_backed:
                claims_with_citations += 1
            else:
                unverified_claims.append({
                    "document": document_name,
                    "line_start": start_line,
                    "line_end": end_line,
                    "claim": claim[:400],
                    "reason": "no line citation overlapping extracted evidence was found in this Markdown block",
                    "status": "unverified",
                })

    claim_citation_complete = not unverified_claims
    valid = not (
        invalid_references
        or unsupported_endpoints
        or unverified_diagram_edges
        or unverified_commands
        or unverified_symbols
        or unverified_claims
    )
    return {
        "verifier_version": "2",
        "valid": valid,
        "claim_citation_complete": claim_citation_complete,
        "claim_entailment_verified": False,
        "total_claims": total_claims,
        "claims_with_citations": claims_with_citations,
        "verified_references": verified_references,
        "invalid_references": invalid_references,
        "unverified_claims": unverified_claims,
        "unsupported_endpoints": unsupported_endpoints,
        "unverified_diagram_edges": unverified_diagram_edges,
        "unverified_commands": unverified_commands,
        "unverified_symbols": unverified_symbols,
        "limitations": [
            "A valid source path and line span proves that the location exists; it does not prove that the cited lines entail a prose claim.",
            "Prose is checked for citation coverage, while routes, simple Mermaid edges, common install commands, and explicit backticked symbols are checked against extracted indexes.",
            "Dynamic behavior, semantic equivalence, arbitrary shell commands, and diagrams the verifier cannot parse remain unverified.",
        ],
        "document_count": len(documents),
    }


def _normalize_documentation_path(path: str) -> str:
    value = path.split("?", 1)[0].split("#", 1)[0]
    value = re.sub(r"\$\{[^}]+\}", "{param}", value)
    value = re.sub(r"\{[^}/]+\}", "{param}", value)
    value = re.sub(r":([A-Za-z_]\w*)", "{param}", value)
    return "/" + "/".join(part for part in value.strip("/").split("/") if part)


def _markdown_claim_blocks(content: str) -> list[tuple[int, int, str]]:
    blocks: list[tuple[int, int, str]] = []
    active: list[str] = []
    start_line = 0
    inside_code = False

    def flush(end_line: int) -> None:
        nonlocal active, start_line
        if active:
            text = " ".join(line.strip() for line in active).strip()
            text = re.sub(r"^(?:[-*+]\s+|\d+[.)]\s+|>\s*)+", "", text)
            if text and not text.startswith(("<!--", "![")):
                blocks.append((start_line, end_line, text))
        active = []
        start_line = 0

    for line_number, line in enumerate(content.splitlines(), start=1):
        if line.strip().startswith("```"):
            flush(line_number - 1)
            inside_code = not inside_code
            continue
        if inside_code:
            continue
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or re.fullmatch(r"[-*_]{3,}", stripped) or stripped.startswith("|"):
            flush(line_number - 1)
            continue
        if not active:
            start_line = line_number
        active.append(line)
    flush(len(content.splitlines()))
    return blocks
