from __future__ import annotations

import hashlib
from collections import defaultdict
from typing import Iterable

from app.schemas.documentation import (
    DocumentationWiki,
    EvidenceReference,
    WikiDiagram,
    WikiDiagramEdge,
    WikiDiagramNode,
    WikiPage,
    WikiPageType,
)
from app.schemas.intelligence import EvidenceRecord, KnowledgeEdge, KnowledgeNode, RepositoryContext
from app.schemas.repository import RepositoryMetadata


def _page_id(page_type: WikiPageType, identity: str) -> str:
    digest = hashlib.sha256(f"{page_type}:{identity}".encode("utf-8")).hexdigest()[:20]
    return f"{page_type}:{digest}"


def _citation(path: str | None, line_start: int | None = None) -> str | None:
    if not path:
        return None
    return f"{path}:{line_start}" if line_start else path


def _page(
    page_type: WikiPageType,
    title: str,
    summary: str,
    *,
    identity: str | None = None,
    parent_id: str | None = None,
    evidence: Iterable[str] = (),
    sections: dict[str, list[str]] | None = None,
) -> WikiPage:
    return WikiPage(
        id=_page_id(page_type, identity or title),
        type=page_type,
        title=title,
        summary=summary,
        parent_id=parent_id,
        evidence=list(dict.fromkeys(item for item in evidence if item)),
        sections=sections or {},
    )


def _evidence_reference(record: EvidenceRecord) -> EvidenceReference:
    status = record.resolution_status
    if status == "external":
        status = "unknown"
    claim_type = {
        "resolved": "static_fact",
        "inferred": "inference",
        "unresolved": "runtime_unknown",
        "unknown": "runtime_unknown",
    }[status]
    return EvidenceReference(
        evidence_id=record.id,
        path=record.path or "",
        line_start=record.line_start,
        line_end=record.line_end,
        analysis_method=record.extractor,
        confidence=record.confidence,
        resolution_status=status,
        claim_type=claim_type,
        description=record.description,
    )


def _node_map(context: RepositoryContext) -> dict[str, KnowledgeNode]:
    return {node.id: node for node in context.knowledge_graph.nodes}


def _subsystem_for_path(context: RepositoryContext, path: str | None) -> str | None:
    if not path:
        return None
    candidates = [
        item for item in context.project_understanding.subsystems
        if path == item.root_path or path.startswith(f"{item.root_path}/")
    ]
    if not candidates:
        return None
    subsystem = max(candidates, key=lambda item: len(item.root_path))
    return _page_id("subsystem", subsystem.id)


def _section_edges(
    edges: list[KnowledgeEdge],
    node_id: str,
    nodes: dict[str, KnowledgeNode],
    *,
    outgoing: bool,
) -> list[str]:
    selected = [edge for edge in edges if (edge.source if outgoing else edge.target) == node_id]
    result: list[str] = []
    for edge in selected:
        neighbor_id = edge.target if outgoing else edge.source
        neighbor = nodes.get(neighbor_id)
        label = neighbor.label if neighbor else neighbor_id
        result.append(f"{edge.type}: {label} ({edge.resolution_status}, {edge.confidence:.2f})")
    return result


def build_documentation_wiki(
    metadata: RepositoryMetadata,
    context: RepositoryContext,
) -> DocumentationWiki:
    pages: list[WikiPage] = []
    page_evidence_ids: dict[str, set[str]] = defaultdict(set)
    node_page_ids: dict[str, str] = {}
    edge_page_relations: dict[str, list[tuple[str, str]]] = defaultdict(list)
    root_id = _page_id("overview", metadata.full_name)
    architecture_id = _page_id("architecture", "architecture")
    nodes = _node_map(context)
    graph_edges = context.knowledge_graph.edges
    evidence_by_id = {item.id: item for item in context.evidence}

    overview = _page(
        "overview",
        metadata.full_name,
        metadata.description or "Repository overview generated from analyzed repository evidence.",
        identity=metadata.full_name,
        evidence=context.important_files,
        sections={
            "Capabilities": context.project_overview_evidence,
            "Technologies": context.technology_stack,
            "Applications": context.project_understanding.applications,
            "Runtime environments": context.project_understanding.runtime_environments,
            "Build tools": context.project_understanding.build_tools,
        },
    )
    pages.append(overview)
    page_evidence_ids[overview.id].update(
        item.id for item in context.evidence if item.path in context.important_files
    )

    architecture = _page(
        "architecture",
        "Architecture",
        "Architecture relationships and boundaries extracted from source and configuration evidence.",
        identity="architecture",
        parent_id=root_id,
        evidence=[item.path for item in context.architecture_evidence]
        + context.project_understanding.package_manifests
        + context.project_understanding.deployment_configuration,
        sections={
            "Applications": context.project_understanding.applications,
            "Layers": [
                f"{name}: {len(paths)} source files"
                for name, paths in context.project_understanding.layers.items()
                if paths
            ],
            "Subsystems": [
                f"{item.kind}: {item.name} ({item.root_path}; {len(item.files)} files)"
                for item in context.project_understanding.subsystems
            ],
            "Data models": [
                f"{item.name} ({item.technology})"
                for item in context.project_understanding.database_models
            ] or ["No database model or schema declarations were detected."],
            "Deployment resources": [
                f"{item.kind}: {item.name}"
                for item in context.project_understanding.deployment_resources
            ] or ["No deployment resources were detected."],
            "Deployment evidence": context.project_understanding.deployment_configuration
            or ["No deployment configuration was detected."],
        },
    )
    pages.append(architecture)
    page_evidence_ids[architecture.id].update(
        item.evidence_id for item in context.architecture_evidence if item.evidence_id
    )
    for subsystem in context.project_understanding.subsystems:
        page_evidence_ids[architecture.id].update(subsystem.evidence_ids)
    page_evidence_ids[architecture.id].update(
        item.id for item in context.evidence if item.fact_type == "deployment"
    )

    subsystem_page_ids: dict[str, str] = {}
    for subsystem in context.project_understanding.subsystems:
        page_id = _page_id("subsystem", subsystem.id)
        subsystem_page_ids[subsystem.id] = page_id
        page = _page(
            "subsystem",
            subsystem.name,
            f"{subsystem.kind.title()} subsystem rooted at {subsystem.root_path}.",
            identity=subsystem.id,
            parent_id=subsystem_page_ids.get(subsystem.parent_id or "", architecture_id),
            evidence=[subsystem.package_manifest or subsystem.root_path],
            sections={
                "Boundary": [subsystem.root_path],
                "Purpose": [f"Classified as a {subsystem.kind} subsystem."],
                "Files": subsystem.files,
                "Package manifest": [subsystem.package_manifest] if subsystem.package_manifest else [],
                "Confidence": [f"{subsystem.confidence:.2f} ({subsystem.resolution_status})"],
            },
        )
        pages.append(page)
        page_evidence_ids[page.id].update(subsystem.evidence_ids)

    module_page_ids: dict[str, str] = {}
    module_nodes = [node for node in context.knowledge_graph.nodes if node.type == "module"]
    for node in sorted(module_nodes, key=lambda item: (item.path or "", item.id)):
        path = node.path or node.label
        parent_path = path.rpartition("/")[0]
        parent_module = module_page_ids.get(parent_path)
        parent_id = parent_module or _subsystem_for_path(context, path) or architecture_id
        page = _page(
            "module",
            path,
            f"Module directory evidence for {path}.",
            identity=node.id,
            parent_id=parent_id,
            evidence=[path],
            sections={
                "Directory": [path],
                "Files": [item.path for item in context.source_analysis if item.path.rpartition("/")[0] == path],
                "Imports and relationships": _section_edges(graph_edges, node.id, nodes, outgoing=True)
                + _section_edges(graph_edges, node.id, nodes, outgoing=False),
            },
        )
        pages.append(page)
        module_page_ids[path] = page.id
        node_page_ids[node.id] = page.id
        page_evidence_ids[page.id].update(node.evidence_ids)
        for edge in graph_edges:
            if edge.source == node.id or edge.target == node.id:
                page_evidence_ids[page.id].update(edge.evidence_ids)

    file_page_ids: dict[str, str] = {}
    file_nodes = [node for node in context.knowledge_graph.nodes if node.type == "file"]
    for node in sorted(file_nodes, key=lambda item: (item.path or "", item.id)):
        path = node.path or node.label
        analysis = next((item for item in context.source_analysis if item.path == path), None)
        parent_path = path.rpartition("/")[0]
        parent_id = module_page_ids.get(parent_path) or _subsystem_for_path(context, path) or architecture_id
        outgoing = _section_edges(graph_edges, node.id, nodes, outgoing=True)
        incoming = _section_edges(graph_edges, node.id, nodes, outgoing=False)
        page = _page(
            "module",
            path,
            analysis.summary if analysis else f"Repository file at {path}.",
            identity=node.id,
            parent_id=parent_id,
            evidence=[path],
            sections={
                "Source location": [path],
                "Language": [analysis.language] if analysis else [],
                "Parser status": [analysis.parse_status] if analysis else [],
                "File summary": [analysis.summary] if analysis else [],
                "Symbols": [item.qualified_name or item.name for item in analysis.symbols] if analysis else [],
                "Incoming relationships": incoming,
                "Outgoing relationships": outgoing,
            },
        )
        pages.append(page)
        file_page_ids[path] = page.id
        node_page_ids[node.id] = page.id
        page_evidence_ids[page.id].update(node.evidence_ids)
        page_evidence_ids[page.id].update(
            item.id for item in context.evidence if item.path == path
        )
        for edge in graph_edges:
            if edge.source == node.id or edge.target == node.id:
                page_evidence_ids[page.id].update(edge.evidence_ids)

    symbol_by_id = {
        item.symbol_id: item
        for analysis in context.source_analysis
        for item in analysis.symbols
        if item.symbol_id
    }
    for node in context.knowledge_graph.nodes:
        if node.type not in {"function", "method", "class", "interface", "component", "hook"}:
            continue
        symbol = symbol_by_id.get(node.symbol_id or "")
        incoming = [edge for edge in graph_edges if edge.target == node.id]
        outgoing = [edge for edge in graph_edges if edge.source == node.id]
        parent_id = file_page_ids.get(node.path or "") or _subsystem_for_path(context, node.path) or architecture_id
        title = symbol.qualified_name if symbol else node.label
        page = _page(
            "symbol",
            title,
            symbol.docstring if symbol and symbol.docstring else f"Source-grounded symbol page for {title}.",
            identity=node.symbol_id or node.id,
            parent_id=parent_id,
            evidence=[_citation(node.path, symbol.line if symbol else node.line_start) or ""],
            sections={
                "Kind": [symbol.kind] if symbol else [node.type],
                "Signature": [symbol.signature] if symbol and symbol.signature else [],
                "Parameters": symbol.parameters if symbol else [],
                "Return type": [symbol.return_type] if symbol and symbol.return_type else [],
                "Docstring": [symbol.docstring] if symbol and symbol.docstring else [],
                "Bases": symbol.bases if symbol else [],
                "Callers": [nodes[edge.source].label for edge in incoming if edge.type == "CALLS" and edge.source in nodes],
                "Callees": [nodes[edge.target].label for edge in outgoing if edge.type == "CALLS" and edge.target in nodes],
                "Source location": [_citation(node.path, symbol.line if symbol else node.line_start) or ""] if node.path else [],
            },
        )
        pages.append(page)
        node_page_ids[node.id] = page.id
        if symbol and symbol.evidence_id:
            page_evidence_ids[page.id].add(symbol.evidence_id)
        for edge in [*incoming, *outgoing]:
            page_evidence_ids[page.id].update(edge.evidence_ids)

    route_by_id = {item.id: item for item in context.project_understanding.api_routes}
    for node in context.knowledge_graph.nodes:
        if node.type != "api_endpoint":
            continue
        route = route_by_id.get(node.id)
        incoming = [edge for edge in graph_edges if edge.target == node.id]
        outgoing = [edge for edge in graph_edges if edge.source == node.id]
        route_path = route.source_path if route else node.path
        page = _page(
            "api",
            node.label,
            f"API route declared in {route_path}." if route_path else "API endpoint detected from route evidence.",
            identity=node.id,
            parent_id=_subsystem_for_path(context, route_path) or architecture_id,
            evidence=[route_path or ""],
            sections={
                "HTTP operation": [node.label],
                "Framework": [route.framework] if route else [],
                "Handler": [nodes[edge.target].label for edge in outgoing if edge.target in nodes],
                "Client operations": [nodes[edge.source].label for edge in incoming if edge.source in nodes and nodes[edge.source].type == "http_operation"],
                "Authentication": ["Not established by the current static evidence."],
                "Request and response schemas": ["Not established by the current static evidence."],
                "Error handling": ["Not established by the current static evidence."],
            },
        )
        pages.append(page)
        node_page_ids[node.id] = page.id
        if route:
            page_evidence_ids[page.id].add(route.evidence_id)
        for edge in [*incoming, *outgoing]:
            page_evidence_ids[page.id].update(edge.evidence_ids)

    model_by_id = {item.id: item for item in context.project_understanding.database_models}
    for node in context.knowledge_graph.nodes:
        if node.type != "database_model":
            continue
        model = model_by_id.get(node.id)
        incoming = [edge for edge in graph_edges if edge.target == node.id]
        outgoing = [edge for edge in graph_edges if edge.source == node.id]
        page = _page(
            "database",
            node.label,
            f"Database model or table evidence from {model.path}." if model else f"Database node for {node.label}.",
            identity=node.id,
            parent_id=_subsystem_for_path(context, model.path if model else node.path) or architecture_id,
            evidence=[model.path if model else node.path or ""],
            sections={
                "Model or table": [node.label],
                "Technology": [model.technology] if model else [node.resource_kind or "Unknown"],
                "Source declaration": [_citation(model.path, model.line) or ""] if model else [],
                "Readers": [nodes[edge.source].label for edge in incoming if edge.type == "READS_FROM" and edge.source in nodes],
                "Writers": [nodes[edge.source].label for edge in incoming if edge.type == "WRITES_TO" and edge.source in nodes],
                "Relationships": [
                    f"{edge.type}: {nodes.get(edge.source, node).label} -> {nodes.get(edge.target, node).label}"
                    for edge in [*incoming, *outgoing]
                    if edge.type in {"READS_FROM", "WRITES_TO", "CONNECTS_TO", "DECLARES"}
                ],
                "Constraints and migrations": ["Not established by the current static evidence."],
            },
        )
        pages.append(page)
        node_page_ids[node.id] = page.id
        if model:
            page_evidence_ids[page.id].add(model.evidence_id)
        for edge in [*incoming, *outgoing]:
            page_evidence_ids[page.id].update(edge.evidence_ids)

    http_operations = [node for node in context.knowledge_graph.nodes if node.type == "http_operation"]
    for node in http_operations:
        incoming = [edge for edge in graph_edges if edge.target == node.id]
        outgoing = [edge for edge in graph_edges if edge.source == node.id]
        page = _page(
            "api",
            f"Client request {node.label}",
            f"HTTP client operation in {node.path or 'an analyzed source file'}.",
            identity=node.id,
            parent_id=file_page_ids.get(node.path or "") or _subsystem_for_path(context, node.path) or architecture_id,
            evidence=[node.path or ""],
            sections={
                "Operation": [node.label],
                "Caller": [nodes[edge.source].label for edge in incoming if edge.source in nodes],
                "Matched routes": [nodes[edge.target].label for edge in outgoing if edge.target in nodes],
                "Resolution": [edge.resolution_status for edge in outgoing] or ["No in-repository route match was established."],
            },
        )
        pages.append(page)
        node_page_ids[node.id] = page.id
        page_evidence_ids[page.id].update(node.evidence_ids)
        for edge in [*incoming, *outgoing]:
            page_evidence_ids[page.id].update(edge.evidence_ids)

    for flow in context.execution_flows:
        identity = "|".join([flow.name, *(step.node for step in flow.steps)])
        page = _page(
            "workflow",
            flow.name,
            "Execution flow reconstructed from statically supported call and route relationships.",
            identity=identity,
            parent_id=root_id,
            evidence=[
                _citation(evidence_by_id[step.evidence_id].path, evidence_by_id[step.evidence_id].line_start) or ""
                for step in flow.steps
                if step.evidence_id in evidence_by_id
            ],
            sections={
                "Steps": [step.action for step in flow.steps],
                "Source locations": [
                    f"{evidence_by_id[step.evidence_id].path}:{evidence_by_id[step.evidence_id].line_start}"
                    for step in flow.steps
                    if step.evidence_id in evidence_by_id and evidence_by_id[step.evidence_id].path
                ],
                "Confidence": [f"{step.confidence:.2f}" for step in flow.steps],
                "Uncertainty": [flow.uncertainty] if flow.uncertainty else [],
            },
        )
        pages.append(page)
        page_evidence_ids[page.id].update(
            step.evidence_id for step in flow.steps if step.evidence_id
        )

    deployment_nodes = context.deployment_graph.nodes
    deployment_node_map = {node.id: node for node in deployment_nodes}
    for node in deployment_nodes:
        if node.type not in {"deployment_resource", "configuration"}:
            continue
        neighbors = [edge for edge in context.deployment_graph.edges if edge.source == node.id or edge.target == node.id]
        page = _page(
            "deployment",
            node.label,
            f"Deployment resource evidence from {node.path}." if node.path else f"Deployment resource {node.label}.",
            identity=node.id,
            parent_id=architecture_id,
            evidence=[node.path or ""],
            sections={
                "Resource type": [node.resource_kind or node.type],
                "Configuration": [node.path] if node.path else [],
                "Relationships": [
                    f"{edge.type}: {deployment_node_map.get(edge.source, node).label} -> {deployment_node_map.get(edge.target, node).label} ({edge.resolution_status})"
                    for edge in neighbors
                ],
                "Limitations": ["Runtime network reachability and provider behavior are not established by static configuration alone."],
            },
        )
        pages.append(page)
        node_page_ids[node.id] = page.id
        page_evidence_ids[page.id].update(node.evidence_ids)
        for edge in neighbors:
            page_evidence_ids[page.id].update(edge.evidence_ids)

    page_by_id = {page.id: page for page in pages}
    for edge in context.deployment_graph.edges:
        source_page = node_page_ids.get(edge.source)
        target_page = node_page_ids.get(edge.target)
        if source_page and target_page and source_page != target_page:
            page_by_id[source_page].related_page_ids.append(target_page)
            page_by_id[target_page].related_page_ids.append(source_page)
            edge_page_relations[source_page].append((target_page, edge.type))
            edge_page_relations[target_page].append((source_page, edge.type))

    children: dict[str, list[str]] = defaultdict(list)
    for page in pages:
        if page.parent_id and page.parent_id in page_by_id:
            children[page.parent_id].append(page.id)
    for edge in graph_edges:
        source_page = node_page_ids.get(edge.source)
        target_page = node_page_ids.get(edge.target)
        if source_page and target_page and source_page != target_page:
            page_by_id[source_page].related_page_ids.append(target_page)
            page_by_id[target_page].related_page_ids.append(source_page)
            edge_page_relations[source_page].append((target_page, edge.type))
            edge_page_relations[target_page].append((source_page, edge.type))

    for page in pages:
        page.related_page_ids = list(dict.fromkeys(
            [*page.related_page_ids, *children.get(page.id, [])]
            + ([page.parent_id] if page.parent_id else [])
        ))[:16]
        page.backlink_page_ids = [
            candidate.id for candidate in pages if page.id in candidate.related_page_ids
        ]
        chain: list[str] = []
        cursor = page
        seen: set[str] = set()
        while cursor.id not in seen:
            seen.add(cursor.id)
            chain.append(cursor.title)
            if not cursor.parent_id or cursor.parent_id not in page_by_id:
                break
            cursor = page_by_id[cursor.parent_id]
        page.breadcrumbs = list(reversed(chain))
        evidence_ids = page_evidence_ids.get(page.id, set())
        records = [evidence_by_id[item] for item in evidence_ids if item in evidence_by_id]
        records.sort(key=lambda item: (item.path or "", item.line_start or 0, item.id))
        page.evidence_references = [_evidence_reference(item) for item in records]
        page.source_references = list(dict.fromkeys(item.path for item in records if item.path))
        if not page.source_references:
            page.source_references = list(dict.fromkeys(item for item in page.evidence if item))

        diagram_nodes = [WikiDiagramNode(id=page.id, label=page.title, type=page.type)]
        diagram_edges: list[WikiDiagramEdge] = []
        for related_id, relation in edge_page_relations.get(page.id, []):
            related = page_by_id.get(related_id)
            if related:
                diagram_nodes.append(WikiDiagramNode(id=related.id, label=related.title, type=related.type))
                diagram_edges.append(WikiDiagramEdge(source=page.id, target=related.id, relation=relation))
        if page.parent_id and page.parent_id in page_by_id:
            parent = page_by_id[page.parent_id]
            diagram_nodes.append(WikiDiagramNode(id=parent.id, label=parent.title, type=parent.type))
            diagram_edges.append(WikiDiagramEdge(source=parent.id, target=page.id, relation="CONTAINS"))
        page.diagram = WikiDiagram(
            nodes=list({node.id: node for node in diagram_nodes}.values()),
            edges=diagram_edges,
        )

    return DocumentationWiki(
        repository_id=metadata.full_name,
        root_id=root_id,
        pages=pages,
        generated_from="normalized graph, source symbols, execution flows, subsystem evidence, and deployment evidence",
    )
