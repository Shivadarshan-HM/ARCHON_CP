from __future__ import annotations

import ast
import hashlib
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.schemas.intelligence import (
    ApiCallEvidence,
    ApiRouteEvidence,
    DatabaseAccessEvidence,
    DependencyEdge,
    EvidenceRecord,
    ExecutionFlow,
    ExecutionStep,
    GraphNode,
    RepositoryContext,
)


_HTTP_METHODS = {"get", "post", "put", "patch", "delete", "options", "head"}
_ORM_READS = {"get", "query", "exec", "execute", "scalars", "all", "first", "one", "select", "filter", "filter_by"}
_ORM_WRITES = {"add", "add_all", "merge", "delete", "insert", "update", "save", "bulk_save_objects"}


def _id(kind: str, value: str) -> str:
    digest = hashlib.sha256(f"{kind}:{value}".encode("utf-8")).hexdigest()[:20]
    return f"{kind}:{digest}"


def _constant_string(node: ast.AST) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _framework_for(analysis: Any) -> str | None:
    imported = " ".join(
        f"{item.name}.{item.imported_name or ''}".casefold()
        for item in analysis.imports
    )
    if "fastapi" in imported:
        return "FastAPI"
    if "starlette" in imported:
        return "Starlette"
    if "flask" in imported:
        return "Flask"
    return None


def _python_routes(root: Path, context: RepositoryContext) -> list[ApiRouteEvidence]:
    routes: list[ApiRouteEvidence] = []
    parsed: dict[str, tuple[Any, ast.Module]] = {}
    local_prefixes: dict[str, dict[str, str]] = defaultdict(dict)
    includes: dict[tuple[str, str], list[str]] = defaultdict(list)
    for analysis in context.source_analysis:
        if analysis.language != "Python" or analysis.parse_status == "failed":
            continue
        try:
            tree = ast.parse((root / analysis.path).read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, SyntaxError):
            continue
        parsed[analysis.path] = (analysis, tree)
        for node in ast.walk(tree):
            if not isinstance(node, (ast.Assign, ast.AnnAssign)) or not isinstance(node.value, ast.Call):
                continue
            factory = node.value.func.id.casefold() if isinstance(node.value.func, ast.Name) else ""
            if not any(marker in factory for marker in ("router", "blueprint")):
                continue
            prefix_keyword = "url_prefix" if "blueprint" in factory else "prefix"
            prefix = next(
                (_constant_string(item.value) for item in node.value.keywords if item.arg == prefix_keyword),
                "",
            ) or ""
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            for target in targets:
                if isinstance(target, ast.Name):
                    local_prefixes[analysis.path][target.id] = prefix

    # Resolve include_router() prefixes back to the imported router declaration.
    for analysis, tree in parsed.values():
        imported_bindings = {
            (item.alias or item.imported_name): (item.target, item.imported_name)
            for item in analysis.imports
            if item.imported_name and item.target
        }
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute) or node.func.attr != "include_router" or not node.args:
                continue
            router_arg = node.args[0]
            if not isinstance(router_arg, ast.Name):
                continue
            binding = imported_bindings.get(router_arg.id)
            if not binding:
                continue
            prefix = next(
                (_constant_string(item.value) for item in node.keywords if item.arg == "prefix"),
                "",
            ) or ""
            includes[(binding[0], binding[1])].append(prefix)

    def join_path(*parts: str) -> str:
        values = [part.strip("/") for part in parts if part and part.strip("/")]
        return "/" + "/".join(values) if values else "/"

    for analysis, tree in parsed.values():
        framework = _framework_for(analysis) or "unverified route decorator"
        verified_framework = framework != "unverified route decorator"
        symbols_by_line = {
            (symbol.line, symbol.name): symbol for symbol in analysis.symbols
        }
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            symbol = symbols_by_line.get((node.lineno, node.name))
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call) or not isinstance(decorator.func, ast.Attribute):
                    continue
                method_name = decorator.func.attr.casefold()
                receiver_name = decorator.func.value.id if isinstance(decorator.func.value, ast.Name) else ""
                local_prefix = local_prefixes.get(analysis.path, {}).get(receiver_name, "")
                mounted_prefixes = includes.get((analysis.path, receiver_name), [""])
                if method_name in _HTTP_METHODS | {"api_route"}:
                    path_value = _constant_string(decorator.args[0]) if decorator.args else None
                    if path_value is None:
                        continue
                    effective_paths = [join_path(mounted, local_prefix, path_value) for mounted in mounted_prefixes]
                    methods = [method_name.upper()] if method_name in _HTTP_METHODS else []
                    if method_name == "api_route":
                        for keyword in decorator.keywords:
                            if keyword.arg == "methods" and isinstance(keyword.value, (ast.List, ast.Tuple, ast.Set)):
                                methods = [
                                    item.value.upper()
                                    for item in keyword.value.elts
                                    if isinstance(item, ast.Constant) and isinstance(item.value, str)
                                ]
                    for method in methods:
                      for effective_path in effective_paths:
                        line = decorator.lineno
                        evidence_id = _id("evidence", f"route|{analysis.path}|{line}|{method}|{effective_path}")
                        confidence = (0.98 if verified_framework else 0.72) if symbol else 0.55
                        context.evidence.append(
                            EvidenceRecord(
                                id=evidence_id,
                                fact_type="route",
                                path=analysis.path,
                                line_start=line,
                                line_end=getattr(decorator, "end_lineno", line),
                                column_start=getattr(decorator, "col_offset", None),
                                column_end=getattr(decorator, "end_col_offset", None),
                                extractor="python-ast-framework-route",
                                confidence=confidence,
                                resolution_status=("resolved" if verified_framework else "inferred") if symbol else "unresolved",
                                description=f"{framework} {method} {effective_path} decorator on {node.name}",
                            )
                        )
                        routes.append(
                            ApiRouteEvidence(
                                id=_id("api_route", f"{analysis.path}|{method}|{effective_path}|{line}"),
                                method=method,
                                path=effective_path,
                                framework=framework,
                                source_path=analysis.path,
                                line=line,
                                handler_symbol_id=symbol.symbol_id if symbol else None,
                                evidence_id=evidence_id,
                                confidence=confidence,
                                resolution_status=("resolved" if verified_framework else "inferred") if symbol else "unresolved",
                            )
                        )
                    continue
                if method_name == "route":
                    path_value = _constant_string(decorator.args[0]) if decorator.args else None
                    if path_value is None:
                        continue
                    effective_paths = [join_path(mounted, local_prefix, path_value) for mounted in mounted_prefixes]
                    methods = ["GET"]
                    for keyword in decorator.keywords:
                        if keyword.arg == "methods" and isinstance(keyword.value, (ast.List, ast.Tuple, ast.Set)):
                            explicit = [
                                item.value.upper()
                                for item in keyword.value.elts
                                if isinstance(item, ast.Constant) and isinstance(item.value, str)
                            ]
                            if explicit:
                                methods = explicit
                    for method in methods:
                      for effective_path in effective_paths:
                        line = decorator.lineno
                        evidence_id = _id("evidence", f"route|{analysis.path}|{line}|{method}|{effective_path}")
                        context.evidence.append(
                            EvidenceRecord(
                                id=evidence_id,
                                fact_type="route",
                                path=analysis.path,
                                line_start=line,
                                line_end=getattr(decorator, "end_lineno", line),
                                extractor="python-ast-framework-route",
                                confidence=(0.96 if verified_framework else 0.7) if symbol else 0.52,
                                resolution_status=("resolved" if verified_framework else "inferred") if symbol else "unresolved",
                                description=f"{framework} {method} {effective_path} route decorator on {node.name}",
                            )
                        )
                        routes.append(
                            ApiRouteEvidence(
                                id=_id("api_route", f"{analysis.path}|{method}|{effective_path}|{line}"),
                                method=method,
                                path=effective_path,
                                framework=framework,
                                source_path=analysis.path,
                                line=line,
                                handler_symbol_id=symbol.symbol_id if symbol else None,
                                evidence_id=evidence_id,
                                confidence=(0.96 if verified_framework else 0.7) if symbol else 0.52,
                                resolution_status=("resolved" if verified_framework else "inferred") if symbol else "unresolved",
                            )
                        )
    return routes


def _normalize_path(value: str) -> str:
    value = value.split("?", 1)[0].split("#", 1)[0]
    value = re.sub(r"\$\{[^}]+\}", "{param}", value)
    value = re.sub(r"\{[^}/]+\}", "{param}", value)
    value = re.sub(r":([A-Za-z_][\w]*)", "{param}", value)
    value = re.sub(r"\{\*[^}]+\}", "{param}", value)
    return "/" + "/".join(part for part in value.strip("/").split("/") if part)


def _paths_match(client_path: str, route_path: str) -> bool:
    left = _normalize_path(client_path).split("/")
    right = _normalize_path(route_path).split("/")
    return len(left) == len(right) and all(
        a == b or a == "{param}" or b == "{param}" for a, b in zip(left, right)
    )


def _enclosing_symbol(analysis: Any, line: int) -> Any | None:
    candidates = [
        item for item in analysis.symbols
        if item.line <= line and item.line_end is not None and line <= item.line_end
    ]
    return min(candidates, key=lambda item: item.line_end - item.line) if candidates else None


def _client_calls(root: Path, context: RepositoryContext) -> list[ApiCallEvidence]:
    routes = context.project_understanding.api_routes
    calls: list[ApiCallEvidence] = []
    pattern = re.compile(
        r"(?P<callee>\bfetch|\b(?:axios|api|client|http)\.(?:get|post|put|patch|delete|options|head))"
        r"(?:\s*<[^()]*>)?\s*\(\s*(?P<quote>['\"`])(?P<path>.*?)(?P=quote)",
        re.IGNORECASE,
    )
    for analysis in context.source_analysis:
        if analysis.language not in {"JavaScript", "TypeScript", "Vue"}:
            continue
        try:
            text = (root / analysis.path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        seen: set[tuple[int, str, str]] = set()
        for match in pattern.finditer(text):
            callee = match.group("callee").casefold()
            path_value = match.group("path").strip()
            if not path_value.startswith(("/", "${", "http://", "https://")):
                continue
            line = text.count("\n", 0, match.start()) + 1
            if path_value.startswith(("http://", "https://")):
                path_value = re.sub(r"^https?://[^/]+", "", path_value, flags=re.I) or "/"
            method = callee.rsplit(".", 1)[-1].upper() if "." in callee else "GET"
            if callee == "fetch":
                trailing = text[match.end() : match.end() + 350]
                method_match = re.search(r"\bmethod\s*:\s*['\"](GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)['\"]", trailing, re.I)
                if method_match:
                    method = method_match.group(1).upper()
            key = (line, method, path_value)
            if key in seen:
                continue
            seen.add(key)
            source_symbol = _enclosing_symbol(analysis, line)
            matched = next(
                (route for route in routes if route.method == method and _paths_match(path_value, route.path)),
                None,
            )
            evidence_id = _id("evidence", f"api-call|{analysis.path}|{line}|{method}|{path_value}")
            confidence = (0.76 if source_symbol else 0.68) if matched else 0.5
            status = "resolved" if matched else "unresolved"
            context.evidence.append(
                EvidenceRecord(
                    id=evidence_id,
                    fact_type="api_call",
                    path=analysis.path,
                    line_start=line,
                    line_end=line,
                    column_start=match.start(),
                    column_end=match.end(),
                    extractor="javascript-http-call-pattern",
                    confidence=confidence,
                    resolution_status=status,
                    description=(
                        f"HTTP {method} call to {path_value}"
                        + (f" matches {matched.framework} route {matched.path}" if matched else "; no matching repository route found")
                    ),
                )
            )
            calls.append(
                ApiCallEvidence(
                    id=_id("http_operation", f"{analysis.path}|{line}|{method}|{path_value}"),
                    method=method,
                    path=path_value,
                    source_path=analysis.path,
                    line=line,
                    source_symbol_id=source_symbol.symbol_id if source_symbol else None,
                    matched_route_id=matched.id if matched else None,
                    evidence_id=evidence_id,
                    confidence=confidence,
                    resolution_status=status,
                )
            )
    return calls


def _model_bindings(analysis: Any, context: RepositoryContext) -> dict[str, str]:
    bindings: dict[str, str] = {}
    models = context.project_understanding.database_models
    for model in models:
        if model.path == analysis.path:
            bindings[model.name] = model.id
    for imported in analysis.imports:
        if not imported.imported_name:
            continue
        for model in models:
            if imported.target == model.path and imported.imported_name == model.name:
                bindings[imported.alias or model.name] = model.id
    return bindings


def _database_accesses(root: Path, context: RepositoryContext) -> list[DatabaseAccessEvidence]:
    result: list[DatabaseAccessEvidence] = []
    models_by_table: dict[str, list[Any]] = defaultdict(list)
    for model in context.project_understanding.database_models:
        models_by_table[model.name.casefold()].append(model)
    for analysis in context.source_analysis:
        if analysis.language != "Python" or analysis.parse_status == "failed":
            continue
        bindings = _model_bindings(analysis, context)
        sqlite = any(item.name.casefold().startswith("sqlite3") for item in analysis.imports)
        if not bindings and not sqlite:
            continue
        try:
            tree = ast.parse((root / analysis.path).read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, SyntaxError):
            continue
        symbol_by_name_line = {(item.line, item.name): item for item in analysis.symbols}
        functions = [node for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]
        for function in functions:
            symbol = symbol_by_name_line.get((function.lineno, function.name))
            if symbol is None or symbol.symbol_id is None:
                continue
            aliases: dict[str, set[str]] = {}
            for argument in [*function.args.posonlyargs, *function.args.args, *function.args.kwonlyargs]:
                if argument.annotation and isinstance(argument.annotation, ast.Name) and argument.annotation.id in bindings:
                    aliases[argument.arg] = {bindings[argument.annotation.id]}

            def model_refs(node: ast.AST) -> set[str]:
                found: set[str] = set()
                for item in ast.walk(node):
                    if isinstance(item, ast.Name) and item.id in bindings:
                        found.add(bindings[item.id])
                    if isinstance(item, ast.Name) and item.id in aliases:
                        found.update(aliases[item.id])
                return found

            for _ in range(3):
                changed = False
                for statement in ast.walk(function):
                    if isinstance(statement, (ast.Assign, ast.AnnAssign)):
                        value = statement.value
                        if value is None:
                            continue
                        refs = model_refs(value)
                        if isinstance(value, ast.Call) and isinstance(value.func, ast.Name) and value.func.id in bindings:
                            refs.add(bindings[value.func.id])
                        targets = statement.targets if isinstance(statement, ast.Assign) else [statement.target]
                        for target in targets:
                            if isinstance(target, ast.Name) and refs and aliases.get(target.id) != refs:
                                aliases[target.id] = set(refs)
                                changed = True
                if not changed:
                    break

            candidates: dict[tuple[str, str, int], ast.Call] = {}
            for call in (node for node in ast.walk(function) if isinstance(node, ast.Call)):
                method = call.func.attr.casefold() if isinstance(call.func, ast.Attribute) else (
                    call.func.id.casefold() if isinstance(call.func, ast.Name) else ""
                )
                operation = "read" if method in _ORM_READS else "write" if method in _ORM_WRITES else None
                if operation:
                    for model_id in model_refs(call):
                        candidates.setdefault((operation, model_id, call.lineno), call)
                if sqlite and method in {"execute", "executemany", "executescript"}:
                    for argument in call.args:
                        for value in ast.walk(argument):
                            if not isinstance(value, ast.Constant) or not isinstance(value.value, str):
                                continue
                            sql = value.value.strip()
                            verb = re.match(r"(?is)^\s*(SELECT|INSERT|REPLACE|UPDATE|DELETE)\b", sql)
                            if not verb:
                                continue
                            command = verb.group(1).upper()
                            sql_operation = "read" if command == "SELECT" else "write"
                            if command == "SELECT":
                                table_names = re.findall(r"(?is)\b(?:FROM|JOIN)\s+[`\"\[]?([A-Za-z_][\w]*)", sql)
                            elif command in {"INSERT", "REPLACE"}:
                                table_names = re.findall(r"(?is)\bINTO\s+[`\"\[]?([A-Za-z_][\w]*)", sql)
                            elif command == "UPDATE":
                                table_names = re.findall(r"(?is)\bUPDATE\s+[`\"\[]?([A-Za-z_][\w]*)", sql)
                            else:
                                table_names = re.findall(r"(?is)\bDELETE\s+FROM\s+[`\"\[]?([A-Za-z_][\w]*)", sql)
                            for table_name in table_names:
                                candidates_for_table = models_by_table.get(table_name.casefold(), [])
                                if len(candidates_for_table) == 1:
                                    candidates.setdefault((sql_operation, candidates_for_table[0].id, call.lineno), call)
            for (operation, model_id, line), call in sorted(candidates.items()):
                evidence_id = _id("evidence", f"database-access|{analysis.path}|{line}|{symbol.symbol_id}|{operation}|{model_id}")
                model_name = next(item.name for item in context.project_understanding.database_models if item.id == model_id)
                is_sqlite_query = any(
                    isinstance(item, ast.Constant)
                    and isinstance(item.value, str)
                    and re.match(r"(?is)^\s*(SELECT|INSERT|REPLACE|UPDATE|DELETE)\b", item.value.strip())
                    for item in ast.walk(call)
                )
                extractor = "python-ast-inline-sqlite-query" if is_sqlite_query else "python-ast-orm-access"
                confidence = 0.86 if is_sqlite_query else 0.9
                result.append(
                    DatabaseAccessEvidence(
                        id=_id("database_access", f"{analysis.path}|{line}|{symbol.symbol_id}|{operation}|{model_id}"),
                        operation=operation,
                        source_path=analysis.path,
                        line=line,
                        source_symbol_id=symbol.symbol_id,
                        model_id=model_id,
                        evidence_id=evidence_id,
                        confidence=confidence,
                    )
                )
                context.evidence.append(
                    EvidenceRecord(
                        id=evidence_id,
                        fact_type="database_access",
                        path=analysis.path,
                        line_start=line,
                        line_end=getattr(call, "end_lineno", line),
                        column_start=getattr(call, "col_offset", None),
                        column_end=getattr(call, "end_col_offset", None),
                        extractor=extractor,
                        confidence=confidence,
                        resolution_status="resolved",
                        description=f"{operation} access to database table/model {model_name}",
                    )
                )
    return result


def _build_flows(context: RepositoryContext) -> list[ExecutionFlow]:
    symbol_by_id = {item.symbol_id: item for item in context.symbol_index}
    calls_by_source: dict[str, list[DependencyEdge]] = defaultdict(list)
    for edge in context.dependencies:
        if edge.relation == "calls" and edge.resolution_status == "resolved" and edge.source_symbol_id and edge.target_symbol_id:
            calls_by_source[edge.source_symbol_id].append(edge)
    db_by_symbol: dict[str, list[DatabaseAccessEvidence]] = defaultdict(list)
    for item in context.project_understanding.database_accesses:
        db_by_symbol[item.source_symbol_id].append(item)
    model_by_id = {item.id: item for item in context.project_understanding.database_models}
    database_reachable = set(db_by_symbol)
    changed = True
    while changed:
        changed = False
        for source_id, source_edges in calls_by_source.items():
            if source_id not in database_reachable and any(
                edge.target_symbol_id in database_reachable for edge in source_edges
            ):
                database_reachable.add(source_id)
                changed = True

    def chain(handler_id: str | None) -> tuple[list[ExecutionStep], bool]:
        if not handler_id or handler_id not in symbol_by_id:
            return [], True
        steps: list[ExecutionStep] = []
        visited: set[str] = set()
        truncated = False

        def visit(current: str, *, is_handler: bool = False, depth: int = 0) -> None:
            nonlocal truncated
            if len(steps) >= 24:
                truncated = True
                return
            if current in visited:
                return
            visited.add(current)
            symbol = symbol_by_id.get(current)
            if symbol is None:
                return
            if is_handler:
                steps.append(
                    ExecutionStep(
                        node=current,
                        action=f"handle request in {symbol.qualified_name}",
                        evidence=f"symbol declaration at {symbol.path}:{symbol.line}",
                        confidence=1.0,
                        evidence_id=next((item.evidence_id for item in context.source_analysis if item.path == symbol.path for item in item.symbols if item.symbol_id == current), None),
                    )
                )
            actions: list[tuple[int, str, Any]] = [
                (edge.line or 0, "call", edge) for edge in calls_by_source.get(current, [])
            ] + [
                (access.line, "database", access) for access in db_by_symbol.get(current, [])
            ]
            for _, kind, action in sorted(actions, key=lambda item: (item[0], item[1])):
                if len(steps) >= 24:
                    truncated = True
                    return
                if kind == "call":
                    target = symbol_by_id.get(action.target_symbol_id or "")
                    if target is None or target.kind == "class" or target.symbol_id in visited:
                        continue
                    steps.append(
                        ExecutionStep(
                            node=target.symbol_id,
                            action=f"call {target.qualified_name}",
                            evidence=f"resolved call at {action.source.split(':', 1)[0]}:{action.line}",
                            confidence=action.confidence,
                            evidence_id=action.evidence_id,
                        )
                    )
                    if target.symbol_id in database_reachable or depth < 1:
                        visit(target.symbol_id, depth=depth + 1)
                else:
                    model = model_by_id.get(action.model_id)
                    if model:
                        steps.append(
                            ExecutionStep(
                                node=model.id,
                                action=f"{action.operation} {model.name}",
                                evidence=f"database {action.operation} at {action.source_path}:{action.line}",
                                confidence=action.confidence,
                                evidence_id=action.evidence_id,
                            )
                        )

        visit(handler_id, is_handler=True)
        return steps, truncated

    flows: list[ExecutionFlow] = []
    matched_calls = {route.id: [] for route in context.project_understanding.api_routes}
    for call in context.project_understanding.api_calls:
        if call.matched_route_id:
            matched_calls.setdefault(call.matched_route_id, []).append(call)
    for route in context.project_understanding.api_routes:
        route_step = ExecutionStep(
            node=route.id,
            action=f"HTTP {route.method} {route.path}",
            evidence=f"{route.framework} route declaration at {route.source_path}:{route.line}",
            confidence=route.confidence,
            evidence_id=route.evidence_id,
        )
        handler_steps, truncated = chain(route.handler_symbol_id)
        clients = sorted(matched_calls.get(route.id, []), key=lambda item: (item.source_path, item.line))
        if clients:
            for call in clients:
                operation = ExecutionStep(
                    node=call.id,
                    action=f"client HTTP {call.method} {call.path}",
                    evidence=f"HTTP call at {call.source_path}:{call.line}",
                    confidence=call.confidence,
                    evidence_id=call.evidence_id,
                )
                client_symbol = symbol_by_id.get(call.source_symbol_id or "")
                client_steps = (
                    [
                        ExecutionStep(
                            node=client_symbol.symbol_id,
                            action=f"frontend caller {client_symbol.qualified_name}",
                            evidence=f"HTTP call is inside {client_symbol.path}:{call.line}",
                            confidence=min(call.confidence, 0.76),
                            evidence_id=call.evidence_id,
                        )
                    ]
                    if client_symbol and client_symbol.symbol_id
                    else []
                )
                steps = [*client_steps, operation, route_step, *handler_steps]
                uncertainty = "Frontend caller ownership is inferred from source ranges; non-data call expansion is limited to one additional layer, while identified data-reaching calls are followed. Dynamic dispatch, middleware, branches, and non-Python calls are not fully resolved."
                if truncated:
                    uncertainty += " The resolved call traversal reached its size limit."
                flows.append(ExecutionFlow(name=f"{call.method} {route.path}", steps=steps, uncertainty=uncertainty))
        else:
            steps = [route_step, *handler_steps]
            uncertainty = "No matching in-repository frontend HTTP call was found; only the backend route and statically resolved handler path are shown."
            if route.handler_symbol_id is None:
                uncertainty += " The route handler could not be resolved to an indexed symbol."
            if truncated:
                uncertainty += " The resolved call traversal reached its size limit."
            flows.append(ExecutionFlow(name=f"{route.method} {route.path}", steps=steps, uncertainty=uncertainty))
    return flows


def analyze_execution_flows(root: Path, context: RepositoryContext) -> None:
    """Extract evidence-backed API, ORM, and request execution relationships."""
    routes = _python_routes(root, context)
    context.project_understanding.api_routes = sorted(
        routes, key=lambda item: (item.source_path, item.line, item.method, item.path)
    )
    context.project_understanding.api_endpoints = sorted({
        f"{item.source_path}: {item.method} {item.path}" for item in routes
    })
    calls = _client_calls(root, context)
    context.project_understanding.api_calls = calls
    context.project_understanding.database_accesses = _database_accesses(root, context)

    symbols_by_id = {item.symbol_id: item for item in context.symbol_index}
    edges: list[DependencyEdge] = []
    for route in context.project_understanding.api_routes:
        context.architecture.nodes.append(
            GraphNode(id=route.id, type="route", label=f"{route.method} {route.path}", path=route.source_path)
        )
        if route.handler_symbol_id and route.handler_symbol_id in symbols_by_id:
            handler = symbols_by_id[route.handler_symbol_id]
            edges.append(
                DependencyEdge(
                    source=route.id,
                    target=f"{handler.path}:{handler.qualified_name}",
                    kind="internal",
                    evidence=f"{route.framework} route at {route.source_path}:{route.line} binds {handler.qualified_name}",
                    relation="references",
                    confidence=route.confidence,
                    line=route.line,
                    evidence_id=route.evidence_id,
                    target_symbol_id=handler.symbol_id,
                    source_node_id=route.id,
                    target_node_id=handler.symbol_id,
                    analysis_method="python-ast-framework-route",
                    resolution_status=route.resolution_status,
                )
            )
    for call in calls:
        if call.source_symbol_id:
            source_symbol = symbols_by_id.get(call.source_symbol_id)
            if source_symbol:
                edges.append(
                    DependencyEdge(
                        source=f"{source_symbol.path}:{source_symbol.qualified_name}",
                        target=call.path,
                        kind="internal" if call.matched_route_id else "unknown",
                        evidence=f"HTTP {call.method} call at {call.source_path}:{call.line}",
                        relation="uses",
                        confidence=call.confidence,
                        line=call.line,
                        evidence_id=call.evidence_id,
                        source_symbol_id=call.source_symbol_id,
                        source_node_id=call.source_symbol_id,
                        target_node_id=call.id,
                        analysis_method="javascript-http-call-pattern",
                        resolution_status="inferred",
                    )
                )
        if call.matched_route_id:
            route = next(item for item in routes if item.id == call.matched_route_id)
            edges.append(
                DependencyEdge(
                    source=call.path,
                    target=f"{route.method} {route.path}",
                    kind="internal",
                    evidence=f"HTTP call at {call.source_path}:{call.line} matches route at {route.source_path}:{route.line}",
                    relation="references",
                    confidence=min(call.confidence, route.confidence),
                    line=call.line,
                    evidence_id=call.evidence_id,
                    source_node_id=call.id,
                    target_node_id=route.id,
                    analysis_method="http-method-and-path-match",
                    resolution_status="resolved",
                )
            )
    model_by_id = {item.id: item for item in context.project_understanding.database_models}
    for access in context.project_understanding.database_accesses:
        model = model_by_id.get(access.model_id)
        if model:
            symbol = symbols_by_id.get(access.source_symbol_id)
            edges.append(
                DependencyEdge(
                    source=f"{access.source_path}:{symbol.qualified_name if symbol else access.source_symbol_id}",
                    target=f"{model.path}:{model.name}",
                    kind="internal",
                    evidence=f"ORM {access.operation} access at {access.source_path}:{access.line}",
                    relation="reads_from" if access.operation == "read" else "writes_to",
                    confidence=access.confidence,
                    line=access.line,
                    evidence_id=access.evidence_id,
                    source_symbol_id=access.source_symbol_id,
                    target_symbol_id=model.symbol_id,
                    source_node_id=access.source_symbol_id,
                    target_node_id=model.id,
                    analysis_method="python-ast-orm-access",
                    resolution_status="resolved",
                )
            )
    context.dependencies.extend(edges)
    context.execution_flows = _build_flows(context)
