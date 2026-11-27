from __future__ import annotations

import ast
import hashlib
import json
import re
from pathlib import Path
from typing import Any

from app.schemas.intelligence import (
    AnalysisCacheStats,
    ArchitectureEvidence,
    ArchitectureGraph,
    DependencyEdge,
    EvidenceRecord,
    ExecutionFlow,
    GraphNode,
    DeploymentGraph,
    KnowledgeEdge,
    KnowledgeGraph,
    KnowledgeNode,
    ProjectUnderstanding,
    RepositoryContext,
    SourceFileAnalysis,
    SourceImport,
    SourceSymbol,
    SymbolIndexEntry,
)
from app.services.architecture_analyzer import enrich_architecture
from app.services.execution_flow_analyzer import analyze_execution_flows

_IMPORT_RE = re.compile(
    r"""(?:import\s+(?:[^'"]+\s+from\s+)?['"]([^'"]+)['"]|from\s+['"]([^'"]+)['"]\s+import|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+([A-Za-z0-9_.$]+))"""
)
_FUNCTION_RE = re.compile(
    r"(?m)^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)"
)
_ARROW_RE = re.compile(
    r"(?m)^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>"
)
_CLASS_RE = re.compile(r"(?m)^\s*(?:public\s+|private\s+|export\s+)?class\s+([A-Za-z_$][\w$]*)")
_JAVA_METHOD_RE = re.compile(
    r"(?m)^\s*(?:public|private|protected)?\s*(?:static\s+)?[\w<>,[\]. ?]+\s+(\w+)\s*\(([^)]*)\)\s*\{"
)
_METHOD_RE = re.compile(r"(?m)^\s{2,}([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{")
_EXPORT_RE = re.compile(
    r"(?m)^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type)\s+([A-Za-z_$][\w$]*)"
)
_INTERFACE_RE = re.compile(r"(?m)^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)")
_TYPE_RE = re.compile(r"(?m)^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)")
_COMPONENT_RE = re.compile(
    r"(?m)^\s*(?:export\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_$]*)"
)
_HOOK_RE = re.compile(r"(?m)^\s*(?:export\s+)?(?:function|const)\s+(use[A-Z][A-Za-z0-9_$]*)")
_CALL_RE = re.compile(r"\b([A-Za-z_$][\w$]*)\s*\(")
SOURCE_PARSER_VERSION = "symbol-parser-v3"


def _python_signature(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    positional = [*node.args.posonlyargs, *node.args.args]
    defaults = [None] * (len(positional) - len(node.args.defaults)) + list(node.args.defaults)
    parameters: list[str] = []

    for index, (argument, default) in enumerate(zip(positional, defaults)):
        value = argument.arg
        if argument.annotation:
            value += f": {ast.unparse(argument.annotation)}"
        if default is not None:
            value += " = …"
        parameters.append(value)
        if node.args.posonlyargs and index == len(node.args.posonlyargs) - 1:
            parameters.append("/")

    if node.args.vararg:
        value = f"*{node.args.vararg.arg}"
        if node.args.vararg.annotation:
            value += f": {ast.unparse(node.args.vararg.annotation)}"
        parameters.append(value)
    elif node.args.kwonlyargs:
        parameters.append("*")

    for argument, default in zip(node.args.kwonlyargs, node.args.kw_defaults):
        value = argument.arg
        if argument.annotation:
            value += f": {ast.unparse(argument.annotation)}"
        if default is not None:
            value += " = …"
        parameters.append(value)

    if node.args.kwarg:
        value = f"**{node.args.kwarg.arg}"
        if node.args.kwarg.annotation:
            value += f": {ast.unparse(node.args.kwarg.annotation)}"
        parameters.append(value)

    signature = f"{node.name}({', '.join(parameters)})"
    if node.returns:
        signature += f" -> {ast.unparse(node.returns)}"
    return signature


def _python_analysis(
    path: str, text: str
) -> tuple[list[SourceImport], list[SourceSymbol], list[str], str, list[str]]:
    try:
        tree = ast.parse(text, filename=path)
    except SyntaxError as error:
        location = f" at line {error.lineno}" if error.lineno else ""
        return (
            [],
            [],
            [f"Python source could not be parsed{location} ({error.msg})."],
            "failed",
            [f"SyntaxError{location}: {error.msg}"],
        )

    imports: list[SourceImport] = []
    symbols: list[SourceSymbol] = []
    explicit_exports: set[str] = set()
    for statement in tree.body:
        if isinstance(statement, (ast.Assign, ast.AnnAssign)):
            targets = statement.targets if isinstance(statement, ast.Assign) else [statement.target]
            if any(isinstance(target, ast.Name) and target.id == "__all__" for target in targets):
                value = statement.value
                if isinstance(value, (ast.List, ast.Tuple, ast.Set)):
                    explicit_exports = {
                        item.value
                        for item in value.elts
                        if isinstance(item, ast.Constant) and isinstance(item.value, str)
                    }

    def visit(node: ast.AST, scope: list[tuple[str, str, str]]) -> None:
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.append(
                    SourceImport(
                        name=alias.name,
                        kind="external",
                        alias=alias.asname,
                        line=node.lineno,
                        start_column=node.col_offset,
                        end_column=node.end_col_offset,
                        evidence_id=_stable_id(
                            "evidence",
                            f"{path}|import|{node.lineno}|{node.col_offset}|{alias.name}|{alias.asname or ''}",
                        ),
                    )
                )
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            for alias in node.names:
                imports.append(
                    SourceImport(
                        name=module,
                        kind="unknown" if node.level else "external",
                        alias=alias.asname,
                        imported_name=alias.name,
                        line=node.lineno,
                        start_column=node.col_offset,
                        end_column=node.end_col_offset,
                        evidence_id=_stable_id(
                            "evidence",
                            f"{path}|import|{node.lineno}|{node.col_offset}|{module}|{alias.name}|{alias.asname or ''}",
                        ),
                    )
                )

        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            qualified_name = ".".join([*(entry[0] for entry in scope), node.name])
            parent = scope[-1] if scope else None
            is_class = isinstance(node, ast.ClassDef)
            kind = "class" if is_class else ("method" if parent and parent[2] == "class" else "function")
            symbol_id = _stable_id(
                "symbol", f"{path}:{qualified_name}:{kind}:{node.lineno}"
            )
            if is_class:
                symbol = SourceSymbol(
                    name=node.name,
                    kind="class",
                    line=node.lineno,
                    line_end=getattr(node, "end_lineno", node.lineno),
                    parent=parent[0] if parent else None,
                    parent_symbol_id=parent[1] if parent else None,
                    qualified_name=qualified_name,
                    symbol_id=symbol_id,
                    start_column=node.col_offset,
                    end_column=node.end_col_offset,
                    evidence_id=_stable_id(
                        "evidence",
                        f"{path}|symbol|{qualified_name}|{node.lineno}|{node.col_offset}",
                    ),
                    docstring=ast.get_docstring(node),
                    decorators=[ast.unparse(decorator) for decorator in node.decorator_list],
                    bases=[ast.unparse(base) for base in node.bases],
                    exported=(node.name in explicit_exports if explicit_exports else not node.name.startswith("_")),
                )
            else:
                positional = [*node.args.posonlyargs, *node.args.args]
                parameters = [
                    f"{argument.arg}: {ast.unparse(argument.annotation)}"
                    if argument.annotation else argument.arg
                    for argument in positional
                ]
                parameters.extend(
                    f"*{argument.arg}: {ast.unparse(argument.annotation)}"
                    if argument.annotation else f"*{argument.arg}"
                    for argument in ([node.args.vararg] if node.args.vararg else [])
                )
                parameters.extend(
                    f"{argument.arg}: {ast.unparse(argument.annotation)}"
                    if argument.annotation else argument.arg
                    for argument in node.args.kwonlyargs
                )
                if node.args.kwarg:
                    parameters.append(
                        f"**{node.args.kwarg.arg}: {ast.unparse(node.args.kwarg.annotation)}"
                        if node.args.kwarg.annotation else f"**{node.args.kwarg.arg}"
                    )
                symbol = SourceSymbol(
                    name=node.name,
                    kind=kind,
                    signature=_python_signature(node),
                    line=node.lineno,
                    line_end=getattr(node, "end_lineno", node.lineno),
                    parent=parent[0] if parent else None,
                    parent_symbol_id=parent[1] if parent else None,
                    qualified_name=qualified_name,
                    symbol_id=symbol_id,
                    start_column=node.col_offset,
                    end_column=node.end_col_offset,
                    evidence_id=_stable_id(
                        "evidence",
                        f"{path}|symbol|{qualified_name}|{node.lineno}|{node.col_offset}",
                    ),
                    parameters=parameters,
                    return_type=ast.unparse(node.returns) if node.returns else None,
                    docstring=ast.get_docstring(node),
                    decorators=[ast.unparse(decorator) for decorator in node.decorator_list],
                    exported=(node.name in explicit_exports if explicit_exports else not node.name.startswith("_")),
                )
            symbols.append(symbol)
            scope = [*scope, (node.name, symbol_id, "class" if is_class else "function")]

        for child in ast.iter_child_nodes(node):
            visit(child, scope)

    visit(tree, [])
    return (
        imports,
        symbols,
        [f"{len(symbols)} Python symbols extracted with the Python AST."],
        "complete",
        [],
    )


def _text_block_end_line(text: str, start_offset: int) -> int | None:
    """Return the line closing the first JavaScript-like brace block after a declaration."""
    index = start_offset
    depth = 0
    opened = False
    quote: str | None = None
    line_comment = False
    block_comment = False
    escaped = False
    while index < len(text):
        character = text[index]
        next_character = text[index + 1] if index + 1 < len(text) else ""
        if line_comment:
            if character == "\n":
                line_comment = False
        elif block_comment:
            if character == "*" and next_character == "/":
                block_comment = False
                index += 1
        elif quote:
            if escaped:
                escaped = False
            elif character == "\\":
                escaped = True
            elif character == quote:
                quote = None
        elif character == "/" and next_character == "/":
            line_comment = True
            index += 1
        elif character == "/" and next_character == "*":
            block_comment = True
            index += 1
        elif character in {"'", '"', "`"}:
            quote = character
        elif character == "{":
            depth += 1
            opened = True
        elif character == "}" and opened:
            depth -= 1
            if depth == 0:
                return text.count("\n", 0, index) + 1
        index += 1
    return None


def _text_analysis(language: str, text: str) -> tuple[list[SourceImport], list[SourceSymbol], list[str]]:
    imports: list[SourceImport] = []
    symbols: list[SourceSymbol] = []
    for match in _IMPORT_RE.finditer(text):
        name = next(value for value in match.groups() if value is not None)
        imports.append(
            SourceImport(
                name=name,
                kind="internal" if name.startswith((".", "/")) else "external",
                line=text.count("\n", 0, match.start()) + 1,
            )
        )
    for match in _CLASS_RE.finditer(text):
        symbols.append(
            SourceSymbol(
                name=match.group(1),
                kind="class",
                line=text.count("\n", 0, match.start()) + 1,
                line_end=text.count("\n", 0, match.end()) + 1,
            )
        )
    for pattern, kind in ((_INTERFACE_RE, "interface"), (_TYPE_RE, "type")):
        for match in pattern.finditer(text):
            symbols.append(
                SourceSymbol(
                    name=match.group(1),
                    kind=kind,
                    line=text.count("\n", 0, match.start()) + 1,
                    line_end=text.count("\n", 0, match.end()) + 1,
                    exported=match.group(0).lstrip().startswith("export"),
                )
            )
    for pattern in (_FUNCTION_RE, _ARROW_RE):
        for match in pattern.finditer(text):
            block_end = _text_block_end_line(text, match.end())
            symbols.append(
                SourceSymbol(
                    name=match.group(1),
                    kind="function",
                    signature=f"{match.group(1)}({match.group(2).strip()})",
                    line=text.count("\n", 0, match.start()) + 1,
                    line_end=block_end or text.count("\n", 0, match.end()) + 1,
                    parameters=[part.strip() for part in match.group(2).split(",") if part.strip()],
                    exported=match.group(0).lstrip().startswith("export"),
                )
            )
    if language == "Java":
        for match in _JAVA_METHOD_RE.finditer(text):
            symbols.append(
                SourceSymbol(
                    name=match.group(1),
                    kind="method",
                    signature=f"{match.group(1)}({match.group(2).strip()})",
                    line=text.count("\n", 0, match.start()) + 1,
                    line_end=text.count("\n", 0, match.end()) + 1,
                )
            )
    elif language in {"JavaScript", "TypeScript"}:
        for match in _METHOD_RE.finditer(text):
            name = match.group(1)
            if name not in {symbol.name for symbol in symbols}:
                block_end = _text_block_end_line(text, match.end())
                symbols.append(
                    SourceSymbol(
                        name=name,
                        kind="method",
                        signature=f"{name}({match.group(2).strip()})",
                        line=text.count("\n", 0, match.start()) + 1,
                        line_end=block_end or text.count("\n", 0, match.end()) + 1,
                    )
                )
    if language in {"JavaScript", "TypeScript"}:
        existing = {symbol.name for symbol in symbols}
        for match in _COMPONENT_RE.finditer(text):
            if match.group(1) not in existing:
                symbols.append(
                    SourceSymbol(
                        name=match.group(1),
                        kind="component",
                        line=text.count("\n", 0, match.start()) + 1,
                        exported=match.group(0).lstrip().startswith("export"),
                    )
                )
                existing.add(match.group(1))
        for match in _HOOK_RE.finditer(text):
            for symbol in symbols:
                if symbol.name == match.group(1):
                    symbol.kind = "hook"
    return imports, symbols, [f"{len(symbols)} {language} symbols extracted."]


def _resolve_import(
    source_path: str,
    imported: str,
    known_paths: set[str],
    imported_name: str | None = None,
) -> str | None:
    extensions = (".py", ".js", ".jsx", ".ts", ".tsx", ".java")
    module = imported.replace("\\", "/")
    if module.startswith("."):
        level = len(module) - len(module.lstrip("."))
        module_path = module[level:].lstrip("/").replace(".", "/")
        base_dir = Path(source_path).parent
        for _ in range(max(0, level - 1)):
            base_dir = base_dir.parent
        names = [module_path] if module_path else []
        if imported_name and imported_name != "*":
            names.append(imported_name.replace(".", "/"))
        candidates: list[str] = []
        if not names:
            candidates.append(base_dir.as_posix())
        for name in names:
            base = (base_dir / name).as_posix()
            candidates.extend([base, *(f"{base}{extension}" for extension in extensions)])
            candidates.extend(
                [f"{base}/__init__.py", f"{base}/index.js", f"{base}/index.ts"]
            )
    else:
        module_path = module.replace(".", "/")
        names = [module_path]
        if imported_name and imported_name != "*":
            names.append(f"{module_path}/{imported_name.replace('.', '/')}")
        candidates = []
        for name in names:
            candidates.extend([name, *(f"{name}{extension}" for extension in extensions)])
            candidates.extend(
                [f"{name}/__init__.py", f"{name}/index.js", f"{name}/index.ts"]
            )

    known = set(known_paths)
    for candidate in candidates:
        if candidate in known:
            return candidate
        suffix = f"/{candidate.lstrip('./')}"
        if candidate and not candidate.startswith("/"):
            match = next((path for path in known_paths if path.endswith(suffix)), None)
            if match:
                return match
    return None


def _technology_stack(files: list[Any], root: Path, analyses: list[SourceFileAnalysis]) -> list[str]:
    stack: set[str] = set()
    names = {Path(file.path).name.lower() for file in files}
    if "package.json" in names:
        stack.add("Node.js")
        package_file = next((file for file in files if file.path.lower().endswith("package.json")), None)
        if package_file:
            try:
                package = json.loads((root / package_file.path).read_text(encoding="utf-8"))
                dependencies = {**package.get("dependencies", {}), **package.get("devDependencies", {})}
                for technology, label in (("react", "React"), ("next", "Next.js"), ("express", "Express")):
                    if technology in dependencies:
                        stack.add(label)
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                pass
    if "requirements.txt" in names or "pyproject.toml" in names:
        stack.add("Python")
    if "tsconfig.json" in names:
        stack.add("TypeScript")
    for analysis in analyses:
        for item in analysis.imports:
            if item.name in {"fastapi", "django", "flask"}:
                stack.add(item.name.title())
    return sorted(stack)


def _python_calls(
    text: str,
    symbols: list[SourceSymbol],
    imports: list[SourceImport],
) -> list[tuple[str, str, int, int, int, str | None]]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return []
    symbol_names = {symbol.name for symbol in symbols}
    symbols_by_qualified = {
        symbol.qualified_name: symbol
        for symbol in symbols
        if symbol.qualified_name is not None
    }
    imported_names = {
        name
        for item in imports
        for name in [
            item.alias
            or item.imported_name
            or (item.name.split(".")[0] if item.name else "")
        ]
        if name
    }
    instance_bindings = _python_instance_bindings(text, imports)
    calls: list[tuple[str, str, int, int, int, str | None]] = []

    def visit(node: ast.AST, scope: list[str]) -> None:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            scope = [*scope, node.name]
        if isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name):
                target = node.func.id
            elif isinstance(node.func, ast.Attribute):
                target = node.func.attr
            else:
                target = None
            receiver_bound = (
                isinstance(node.func, ast.Attribute)
                and (
                    ast.unparse(node.func.value) in instance_bindings
                    or ast.unparse(node.func.value).rsplit(".", 1)[-1] in instance_bindings
                )
            ) if isinstance(node.func, ast.Attribute) else False
            if target and (target in symbol_names | imported_names or receiver_bound):
                caller = ".".join(scope) if scope else "<module>"
                caller_symbol = symbols_by_qualified.get(caller)
                calls.append(
                    (
                        caller,
                        ast.unparse(node.func),
                        node.lineno,
                        node.col_offset,
                        node.end_col_offset,
                        caller_symbol.symbol_id if caller_symbol else None,
                    )
                )
        for child in ast.iter_child_nodes(node):
            visit(child, scope)

    visit(tree, [])
    return calls


def _text_calls(text: str, symbols: list[SourceSymbol]) -> list[tuple[str, str, int]]:
    names = {symbol.name for symbol in symbols}
    calls: list[tuple[str, str, int]] = []
    for match in _CALL_RE.finditer(text):
        target = match.group(1)
        if target in names and target not in {"if", "for", "while", "switch", "catch"}:
            calls.append(("<module>", target, text.count("\n", 0, match.start()) + 1))
    return calls


def _python_instance_bindings(
    text: str,
    imports: list[SourceImport],
) -> dict[str, tuple[str, str]]:
    """Resolve simple variable assignments to imported or local class constructors."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return {}
    imported_classes = {
        item.alias or item.imported_name: (item.target, item.imported_name)
        for item in imports
        if item.target and item.imported_name and item.imported_name != "*"
    }
    instance_bindings: dict[str, tuple[str, str]] = {}
    for node in ast.walk(tree):
        if not isinstance(node, (ast.Assign, ast.AnnAssign)):
            continue
        value = node.value
        binding: tuple[str, str] | None = None
        if isinstance(value, ast.Call) and isinstance(value.func, ast.Name):
            binding = imported_classes.get(value.func.id)
        if binding is None and isinstance(node, ast.AnnAssign) and isinstance(node.annotation, ast.Name):
            binding = imported_classes.get(node.annotation.id)
        if binding is None:
            continue
        targets = node.targets if isinstance(node, ast.Assign) else [node.target]
        for target in targets:
            if isinstance(target, (ast.Name, ast.Attribute)):
                key = ast.unparse(target)
                instance_bindings[key] = binding
                if isinstance(target, ast.Attribute):
                    instance_bindings[target.attr] = binding
    return instance_bindings


def _find_cycles(edges: list[DependencyEdge]) -> list[list[str]]:
    adjacency: dict[str, set[str]] = {}
    for edge in edges:
        if edge.relation == "imports" and edge.kind == "internal":
            adjacency.setdefault(edge.source, set()).add(edge.target)
    cycles: list[list[str]] = []

    def visit(node: str, path: list[str], active: set[str]) -> None:
        if node in active:
            cycle = path[path.index(node):]
            if cycle and cycle not in cycles:
                cycles.append(cycle)
            return
        active.add(node)
        for target in adjacency.get(node, set()):
            visit(target, [*path, target], active)
        active.remove(node)

    for node in adjacency:
        visit(node, [node], set())
    return cycles


def _stable_id(kind: str, value: str) -> str:
    digest = hashlib.sha256(f"{kind}:{value}".encode("utf-8")).hexdigest()[:20]
    return f"{kind}:{digest}"


def _build_symbol_index(
    analyses: list[SourceFileAnalysis],
) -> list[SymbolIndexEntry]:
    entries: list[SymbolIndexEntry] = []
    for analysis in analyses:
        for symbol in analysis.symbols:
            qualified_name = symbol.qualified_name or (
                f"{symbol.parent}.{symbol.name}" if symbol.parent else symbol.name
            )
            symbol_id = symbol.symbol_id or _stable_id(
                "symbol",
                f"{analysis.path}:{qualified_name}:{symbol.kind}:{symbol.line}",
            )
            symbol.symbol_id = symbol_id
            symbol.qualified_name = qualified_name
            entries.append(
                SymbolIndexEntry(
                    symbol_id=symbol_id,
                    name=symbol.name,
                    qualified_name=qualified_name,
                    kind=symbol.kind,
                    path=analysis.path,
                    language=analysis.language,
                    line=symbol.line,
                    line_end=symbol.line_end,
                    parent_symbol_id=symbol.parent_symbol_id,
                    signature=symbol.signature,
                    exported=symbol.exported,
                )
            )
    return sorted(
        entries,
        key=lambda entry: (entry.path, entry.line, entry.qualified_name, entry.symbol_id),
    )


def _knowledge_node(
    nodes: dict[str, KnowledgeNode],
    node_type: str,
    value: str,
    label: str,
    path: str | None = None,
    *,
    stable_id: str | None = None,
    symbol_id: str | None = None,
    qualified_name: str | None = None,
    line_start: int | None = None,
    line_end: int | None = None,
    evidence_ids: list[str] | None = None,
    resource_kind: str | None = None,
) -> str:
    node_id = stable_id or _stable_id(node_type, value)
    nodes.setdefault(
        node_id,
        KnowledgeNode(
            id=node_id,
            type=node_type,
            label=label,
            path=path,
            symbol_id=symbol_id,
            qualified_name=qualified_name,
            line_start=line_start,
            line_end=line_end,
            evidence_ids=evidence_ids or [],
            resource_kind=resource_kind,
        ),
    )
    return node_id


def _knowledge_edge(
    edges: dict[str, KnowledgeEdge],
    source: str,
    target: str,
    edge_type: str,
    *,
    evidence_file: str | None,
    line_start: int | None,
    line_end: int | None,
    column_start: int | None = None,
    column_end: int | None = None,
    analysis_method: str,
    confidence: float,
    resolution_status: str = "resolved",
    evidence_ids: list[str] | None = None,
) -> None:
    identity = "|".join(
        [
            source,
            target,
            edge_type,
            evidence_file or "",
            str(line_start or ""),
            str(column_start or ""),
        ]
    )
    edge_id = _stable_id("edge", identity)
    edges.setdefault(
        edge_id,
        KnowledgeEdge(
            id=edge_id,
            source=source,
            target=target,
            type=edge_type,
            evidence_file=evidence_file,
            line_start=line_start,
            line_end=line_end,
            column_start=column_start,
            column_end=column_end,
            analysis_method=analysis_method,
            confidence=confidence,
            resolution_status=resolution_status,
            evidence_ids=evidence_ids or [],
        ),
    )


def _build_knowledge_graph(
    repository_id: str,
    files: list[Any],
    context: RepositoryContext,
) -> tuple[KnowledgeGraph, DeploymentGraph]:
    nodes: dict[str, KnowledgeNode] = {}
    edges: dict[str, KnowledgeEdge] = {}
    repository_node = _knowledge_node(
        nodes, "repository", repository_id, repository_id.rsplit("/", 1)[-1]
    )
    file_nodes = {
        file.path: _knowledge_node(nodes, "file", file.path, Path(file.path).name, file.path)
        for file in files
    }

    for application in context.project_understanding.applications:
        application_node = _knowledge_node(nodes, "application", application, application.title())
        _knowledge_edge(
            edges, repository_node, application_node, "CONTAINS",
            evidence_file=None, line_start=None, line_end=None,
            analysis_method="directory-and-layer-inference", confidence=0.55,
            resolution_status="inferred",
        )
        for file in files:
            path = file.path.lower()
            if (application == "frontend" and any(part in path for part in ("frontend", "client", "components", "pages"))) or (
                application == "backend" and any(part in path for part in ("backend", "server", "api", "routes"))
            ):
                _knowledge_edge(
                    edges, application_node, file_nodes[file.path], "CONTAINS",
                    evidence_file=file.path, line_start=None, line_end=None,
                    analysis_method="directory-and-layer-inference", confidence=0.55,
                    resolution_status="inferred",
                )

    subsystem_nodes: dict[str, str] = {}
    subsystem_for_path: dict[str, str] = {}
    for subsystem in context.project_understanding.subsystems:
        subsystem_node = _knowledge_node(
            nodes,
            "subsystem",
            subsystem.root_path,
            subsystem.name,
            subsystem.root_path,
            stable_id=subsystem.id,
            evidence_ids=subsystem.evidence_ids,
        )
        subsystem_nodes[subsystem.id] = subsystem_node
        evidence_record = next(
            (item for item in context.evidence if item.id in subsystem.evidence_ids),
            None,
        )
        _knowledge_edge(
            edges,
            repository_node,
            subsystem_node,
            "CONTAINS",
            evidence_file=evidence_record.path if evidence_record else subsystem.root_path,
            line_start=evidence_record.line_start if evidence_record else None,
            line_end=evidence_record.line_end if evidence_record else None,
            analysis_method=evidence_record.extractor if evidence_record else "directory-subsystem-inference",
            confidence=subsystem.confidence,
            resolution_status=subsystem.resolution_status,
            evidence_ids=subsystem.evidence_ids,
        )
        for member_path in subsystem.files:
            member_node = file_nodes.get(member_path)
            if member_node:
                _knowledge_edge(
                    edges,
                    subsystem_node,
                    member_node,
                    "CONTAINS",
                    evidence_file=evidence_record.path if evidence_record else member_path,
                    line_start=evidence_record.line_start if evidence_record else None,
                    line_end=evidence_record.line_end if evidence_record else None,
                    analysis_method=evidence_record.extractor if evidence_record else "directory-membership",
                    confidence=subsystem.confidence,
                    resolution_status=subsystem.resolution_status,
                    evidence_ids=subsystem.evidence_ids,
                )
                previous = subsystem_for_path.get(member_path)
                if previous is None or len(subsystem.root_path) > len(
                    next(item.root_path for item in context.project_understanding.subsystems if item.id == previous)
                ):
                    subsystem_for_path[member_path] = subsystem.id

    for dependency in context.dependencies:
        if dependency.relation != "imports" or dependency.kind != "internal":
            continue
        source_subsystem = subsystem_for_path.get(dependency.source)
        target_subsystem = subsystem_for_path.get(dependency.target)
        if source_subsystem and target_subsystem and source_subsystem != target_subsystem:
            _knowledge_edge(
                edges,
                subsystem_nodes[source_subsystem],
                subsystem_nodes[target_subsystem],
                "DEPENDS_ON",
                evidence_file=dependency.source,
                line_start=dependency.line,
                line_end=dependency.line_end,
                column_start=dependency.start_column,
                column_end=dependency.end_column,
                analysis_method=dependency.analysis_method or "import-resolution",
                confidence=dependency.confidence,
                resolution_status=dependency.resolution_status,
                evidence_ids=[dependency.evidence_id] if dependency.evidence_id else [],
            )

    for file in files:
        file_node = file_nodes[file.path]
        if file.category == "configuration":
            config_node = _knowledge_node(nodes, "configuration", file.path, Path(file.path).name, file.path)
            _knowledge_edge(
                edges, repository_node, config_node, "CONTAINS",
                evidence_file=file.path, line_start=None, line_end=None,
                analysis_method="file-classification", confidence=1.0,
            )
        if Path(file.path).name.lower() in {"package.json", "pyproject.toml", "requirements.txt", "pom.xml", "build.gradle", "cargo.toml"}:
            package_node = _knowledge_node(nodes, "package", file.path, Path(file.path).name, file.path)
            _knowledge_edge(
                edges, repository_node, package_node, "CONTAINS",
                evidence_file=file.path, line_start=None, line_end=None,
                analysis_method="manifest-detection", confidence=1.0,
            )
        parent = Path(file.path).parent
        if str(parent) != ".":
            module_value = parent.as_posix()
            module_node = _knowledge_node(nodes, "module", module_value, parent.name, module_value)
            _knowledge_edge(
                edges, module_node, file_node, "CONTAINS",
                evidence_file=file.path, line_start=None, line_end=None,
                analysis_method="directory-traversal", confidence=1.0,
            )

    symbol_nodes: dict[tuple[str, str], str] = {}
    symbol_nodes_by_id: dict[str, str] = {}
    legacy_node_ids: dict[str, str] = {}
    for analysis in context.source_analysis:
        file_node = file_nodes.get(analysis.path)
        if file_node is None:
            continue
        for symbol in analysis.symbols:
            node_type = {
                "function": "function",
                "method": "method",
                "class": "class",
                "interface": "interface",
                "type": "interface",
                "component": "component",
                "hook": "function",
            }.get(symbol.kind, "function")
            symbol_node = _knowledge_node(
                nodes,
                node_type,
                f"{analysis.path}:{symbol.qualified_name or symbol.name}",
                symbol.name,
                analysis.path,
                stable_id=symbol.symbol_id,
                symbol_id=symbol.symbol_id,
                qualified_name=symbol.qualified_name,
                line_start=symbol.line,
                line_end=symbol.line_end,
                evidence_ids=[symbol.evidence_id] if symbol.evidence_id else [],
            )
            symbol_nodes[(analysis.path, symbol.name)] = symbol_node
            if symbol.symbol_id:
                symbol_nodes_by_id[symbol.symbol_id] = symbol_node
            _knowledge_edge(
                edges, file_node, symbol_node, "CONTAINS",
                evidence_file=analysis.path, line_start=symbol.line, line_end=symbol.line_end,
                column_start=symbol.start_column, column_end=symbol.end_column,
                analysis_method="ast" if analysis.language == "Python" else "syntax-pattern",
                confidence=1.0 if analysis.language == "Python" else 0.7,
                evidence_ids=[symbol.evidence_id] if symbol.evidence_id else [],
            )

    for model in context.project_understanding.database_models:
        model_node = _knowledge_node(
            nodes,
            "database_model",
            f"{model.path}:{model.symbol_id or model.name}",
            model.name,
            model.path,
            stable_id=model.id,
            symbol_id=model.symbol_id,
            line_start=model.line,
            line_end=model.line,
            evidence_ids=[model.evidence_id],
            resource_kind=model.technology,
        )
        file_node = file_nodes.get(model.path)
        if file_node:
            _knowledge_edge(
                edges,
                file_node,
                model_node,
                "DECLARES",
                evidence_file=model.path,
                line_start=model.line,
                line_end=model.line,
                analysis_method="database-model-evidence",
                confidence=model.confidence,
                resolution_status="resolved",
                evidence_ids=[model.evidence_id],
            )
        if model.symbol_id and model.symbol_id in symbol_nodes_by_id:
            _knowledge_edge(
                edges,
                symbol_nodes_by_id[model.symbol_id],
                model_node,
                "DECLARES",
                evidence_file=model.path,
                line_start=model.line,
                line_end=model.line,
                analysis_method="database-model-evidence",
                confidence=model.confidence,
                resolution_status="resolved",
                evidence_ids=[model.evidence_id],
            )

    for route in context.project_understanding.api_routes:
        _knowledge_node(
            nodes,
            "api_endpoint",
            f"{route.method} {route.path}",
            f"{route.method} {route.path}",
            route.source_path,
            stable_id=route.id,
            line_start=route.line,
            evidence_ids=[route.evidence_id],
            resource_kind=route.framework,
        )
    for call in context.project_understanding.api_calls:
        _knowledge_node(
            nodes,
            "http_operation",
            f"{call.method} {call.path}",
            f"{call.method} {call.path}",
            call.source_path,
            stable_id=call.id,
            line_start=call.line,
            evidence_ids=[call.evidence_id],
        )

    for dependency in context.dependencies:
        source_path, _, source_symbol = dependency.source.partition(":")
        if dependency.source.startswith("route:"):
            source_path = dependency.evidence.rsplit(" ", 1)[-1]
        target_path, _, target_symbol = dependency.target.partition(":")
        source_node = (
            nodes.get(dependency.source_node_id).id
            if dependency.source_node_id and dependency.source_node_id in nodes
            else
            symbol_nodes_by_id.get(dependency.source_symbol_id)
            or
            legacy_node_ids.get(dependency.source)
            or symbol_nodes.get((source_path, source_symbol), file_nodes.get(source_path))
        )
        target_node = (
            nodes.get(dependency.target_node_id).id
            if dependency.target_node_id and dependency.target_node_id in nodes
            else
            symbol_nodes_by_id.get(dependency.target_symbol_id)
            or symbol_nodes.get((target_path, target_symbol))
        )
        if target_node is None:
            target_node = file_nodes.get(target_path)
        if target_node is None:
            target_node = _knowledge_node(
                nodes, "external_service", dependency.target, dependency.target
            )
        if source_node is None:
            continue
        source_graph_node = nodes.get(source_node)
        edge_type = {
            "imports": "IMPORTS",
            "calls": "CALLS",
            "inherits": "EXTENDS",
            "implements": "IMPLEMENTS",
            "references": (
                "ROUTES_TO"
                if source_graph_node and source_graph_node.type in {"api_endpoint", "http_operation"}
                else "REFERENCES"
            ),
            "uses": "DEPENDS_ON",
            "reads_from": "READS_FROM",
            "writes_to": "WRITES_TO",
            "renders": "RENDERS",
        }.get(dependency.relation, "REFERENCES")
        evidence_record = next(
            (item for item in context.evidence if item.id == dependency.evidence_id), None
        )
        _knowledge_edge(
            edges, source_node, target_node, edge_type,
            evidence_file=evidence_record.path if evidence_record else source_path,
            line_start=evidence_record.line_start if evidence_record else dependency.line,
            line_end=evidence_record.line_end if evidence_record else dependency.line_end or dependency.line,
            column_start=evidence_record.column_start if evidence_record else dependency.start_column,
            column_end=evidence_record.column_end if evidence_record else dependency.end_column,
            analysis_method=dependency.analysis_method or (
                "ast" if source_path.endswith(".py") else "syntax-pattern"
            ),
            confidence=dependency.confidence,
            resolution_status=dependency.resolution_status,
            evidence_ids=[dependency.evidence_id] if dependency.evidence_id else [],
        )

    for flow in context.execution_flows:
        workflow_node = _knowledge_node(nodes, "workflow", flow.name, flow.name)
        for step in flow.steps:
            target = nodes.get(step.node)
            if target is None:
                continue
            evidence_record = next(
                (item for item in context.evidence if item.id == step.evidence_id), None
            )
            _knowledge_edge(
                edges, workflow_node, target.id, "PART_OF_WORKFLOW",
                evidence_file=evidence_record.path if evidence_record else target.path,
                line_start=evidence_record.line_start if evidence_record else target.line_start,
                line_end=evidence_record.line_end if evidence_record else target.line_end,
                analysis_method="execution-flow-inference",
                confidence=step.confidence,
                resolution_status="inferred",
                evidence_ids=[step.evidence_id] if step.evidence_id else [],
            )

    deployment_nodes: dict[str, KnowledgeNode] = {}
    deployment_edges: dict[str, KnowledgeEdge] = {}
    deployment_repository_node = _knowledge_node(
        deployment_nodes,
        "repository",
        repository_id,
        repository_id.rsplit("/", 1)[-1],
    )
    for path in context.project_understanding.deployment_configuration:
        config_evidence = next(
            (
                item
                for item in context.evidence
                if item.path == path and item.fact_type == "deployment"
            ),
            None,
        )
        config_id = _knowledge_node(
            deployment_nodes,
            "configuration",
            path,
            Path(path).name,
            path,
            evidence_ids=[config_evidence.id] if config_evidence else [],
        )
        _knowledge_edge(
            deployment_edges,
            deployment_repository_node,
            config_id,
            "CONTAINS",
            evidence_file=path,
            line_start=None,
            line_end=None,
            analysis_method="deployment-file-detection",
            confidence=config_evidence.confidence if config_evidence else 0.8,
            resolution_status="resolved" if config_evidence else "inferred",
            evidence_ids=[config_evidence.id] if config_evidence else [],
        )

    deployment_resource_nodes: dict[tuple[str, str], str] = {}
    for resource in context.project_understanding.deployment_resources:
        resource_node = _knowledge_node(
            deployment_nodes,
            "deployment_resource",
            f"{resource.config_path}:{resource.name}",
            resource.name,
            resource.config_path,
            stable_id=resource.id,
            line_start=resource.line_start,
            line_end=resource.line_end,
            evidence_ids=resource.evidence_ids,
            resource_kind=resource.kind,
        )
        deployment_resource_nodes[(resource.config_path, resource.name)] = resource_node
        evidence_record = next(
            (item for item in context.evidence if item.id in resource.evidence_ids),
            None,
        )
        _knowledge_edge(
            deployment_edges,
            deployment_repository_node,
            resource_node,
            "CONTAINS",
            evidence_file=resource.config_path,
            line_start=resource.line_start,
            line_end=resource.line_end,
            analysis_method=evidence_record.extractor if evidence_record else "deployment-resource-analysis",
            confidence=evidence_record.confidence if evidence_record else 0.75,
            resolution_status="resolved" if evidence_record else "inferred",
            evidence_ids=[evidence_record.id] if evidence_record else [],
        )

    for resource in context.project_understanding.deployment_resources:
        source_node = deployment_resource_nodes[(resource.config_path, resource.name)]
        for dependency_name in resource.depends_on:
            target_node = deployment_resource_nodes.get((resource.config_path, dependency_name))
            evidence_id = resource.dependency_evidence_ids.get(dependency_name)
            evidence_record = next(
                (item for item in context.evidence if item.id == evidence_id), None
            )
            if target_node is None:
                target_node = _knowledge_node(
                    deployment_nodes,
                    "unknown",
                    f"{resource.config_path}:{dependency_name}",
                    dependency_name,
                    resource.config_path,
                    resource_kind="unresolved_deployment_reference",
                )
            _knowledge_edge(
                deployment_edges,
                source_node,
                target_node,
                "DEPENDS_ON",
                evidence_file=resource.config_path,
                line_start=evidence_record.line_start if evidence_record else None,
                line_end=evidence_record.line_end if evidence_record else None,
                analysis_method=evidence_record.extractor if evidence_record else "docker-compose-depends-on",
                confidence=evidence_record.confidence if evidence_record else 0.6,
                resolution_status=(
                    "resolved" if target_node in deployment_resource_nodes.values() else "unresolved"
                ),
                evidence_ids=[evidence_id] if evidence_id else [],
            )
    knowledge_graph = KnowledgeGraph(
        repository_id=repository_id,
        nodes=list(nodes.values()),
        edges=list(edges.values()),
    )
    deployment_graph = DeploymentGraph(
        repository_id=repository_id,
        nodes=list(deployment_nodes.values()),
        edges=list(deployment_edges.values()),
    )
    return knowledge_graph, deployment_graph


def _validate_normalized_graph(
    graph: KnowledgeGraph | DeploymentGraph,
    evidence_ids: set[str] | None = None,
) -> None:
    node_ids = [node.id for node in graph.nodes]
    edge_ids = [edge.id for edge in graph.edges]
    if len(node_ids) != len(set(node_ids)):
        raise ValueError("Normalized graph contains duplicate node IDs.")
    if len(edge_ids) != len(set(edge_ids)):
        raise ValueError("Normalized graph contains duplicate edge IDs.")
    node_id_set = set(node_ids)
    for edge in graph.edges:
        if edge.source not in node_id_set or edge.target not in node_id_set:
            raise ValueError(f"Normalized graph edge {edge.id} has a missing endpoint.")
        if evidence_ids is not None and not set(edge.evidence_ids) <= evidence_ids:
            raise ValueError(f"Normalized graph edge {edge.id} has missing evidence.")


def _attach_graph_evidence(
    graph: KnowledgeGraph | DeploymentGraph,
    evidence_records: dict[str, EvidenceRecord],
    default_fact_type: str = "architecture",
) -> None:
    fact_types = {
        "IMPORTS": "import",
        "CALLS": "call",
        "EXTENDS": "inheritance",
        "ROUTES_TO": "route",
        "PART_OF_WORKFLOW": "workflow",
    }
    for edge in graph.edges:
        if edge.evidence_ids and all(item in evidence_records for item in edge.evidence_ids):
            continue
        evidence_id = (
            edge.evidence_ids[0]
            if edge.evidence_ids
            else _stable_id("evidence", f"graph-edge:{edge.id}")
        )
        edge.evidence_ids = [evidence_id]
        if evidence_id in evidence_records:
            continue
        evidence_records[evidence_id] = EvidenceRecord(
            id=evidence_id,
            fact_type=fact_types.get(edge.type, default_fact_type),
            path=edge.evidence_file,
            line_start=edge.line_start,
            line_end=edge.line_end,
            column_start=edge.column_start,
            column_end=edge.column_end,
            extractor=edge.analysis_method,
            confidence=edge.confidence,
            resolution_status=edge.resolution_status,
            description=f"{edge.type} graph relationship {edge.source} -> {edge.target}",
        )


def analyze_source_tree(
    root: Path,
    files: list[Any],
    repository_id: str = "repository",
    file_cache: Any | None = None,
    user_id: Any = None,
) -> RepositoryContext:
    known_paths = {file.path for file in files}
    source_files = [file for file in files if file.category == "source"]
    analyses: list[SourceFileAnalysis] = []
    source_texts: dict[str, str] = {}
    evidence_records: dict[str, EvidenceRecord] = {}
    nodes: list[GraphNode] = []
    edges: list[DependencyEdge] = []
    entry_points: list[str] = []
    layers: dict[str, list[str]] = {"backend": [], "frontend": [], "database": []}
    api_endpoints: list[str] = []
    architecture_evidence: list[ArchitectureEvidence] = []
    execution_flows: list[ExecutionFlow] = []
    role_paths: dict[str, list[str]] = {}
    package_manifests: list[str] = []
    environment_files: list[str] = []
    deployment_configuration: list[str] = []
    runtime_environments: set[str] = set()
    build_tools: set[str] = set()
    cache_hits = 0
    cache_misses = 0
    for file in source_files:
        path = root / file.path
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        source_texts[file.path] = text
        cache_key = hashlib.sha256(
            f"{SOURCE_PARSER_VERSION}\0{file.path}\0{file.language or 'Unknown'}\0{text}".encode("utf-8")
        ).hexdigest()
        cached_parse = (
            file_cache.get_source_analysis_cache(cache_key, SOURCE_PARSER_VERSION, user_id=user_id)
            if file_cache is not None else None
        )
        if cached_parse is not None:
            try:
                imports = [SourceImport.model_validate(item) for item in cached_parse["imports"]]
                symbols = [SourceSymbol.model_validate(item) for item in cached_parse["symbols"]]
                summary = cached_parse["summary"]
                parse_status = cached_parse["parse_status"]
                parse_errors = cached_parse["parse_errors"]
                parser = cached_parse["parser"]
                cache_hits += 1
            except (KeyError, TypeError, ValueError):
                cached_parse = None
        if cached_parse is None:
            if file_cache is not None:
                cache_misses += 1
            parser = "regex-patterns"
            parse_errors: list[str] = []
            parse_status = "partial"
            if file.language == "Python":
                imports, symbols, summary, parse_status, parse_errors = _python_analysis(
                    file.path, text
                )
                parser = "python-ast"
            else:
                imports, symbols, summary = _text_analysis(file.language or "Unknown", text)
            if file_cache is not None:
                file_cache.save_source_analysis_cache(
                    cache_key,
                    SOURCE_PARSER_VERSION,
                    {
                        "imports": [item.model_dump(mode="json") for item in imports],
                        "symbols": [item.model_dump(mode="json") for item in symbols],
                        "summary": summary,
                        "parse_status": parse_status,
                        "parse_errors": parse_errors,
                        "parser": parser,
                    },
                    user_id=user_id,
                )
        parse_confidence = 1.0 if parser == "python-ast" and parse_status == "complete" else 0.7
        for symbol in symbols:
            if not symbol.qualified_name:
                symbol.qualified_name = (
                    f"{symbol.parent}.{symbol.name}" if symbol.parent else symbol.name
                )
            if not symbol.symbol_id:
                symbol.symbol_id = _stable_id(
                    "symbol",
                    f"{file.path}:{symbol.qualified_name}:{symbol.kind}:{symbol.line}",
                )
            if not symbol.evidence_id:
                symbol.evidence_id = _stable_id(
                    "evidence",
                    f"{file.path}|symbol|{symbol.qualified_name}|{symbol.line}|{symbol.start_column or 0}",
                )
            evidence_records[symbol.evidence_id] = EvidenceRecord(
                id=symbol.evidence_id,
                fact_type="symbol",
                path=file.path,
                line_start=symbol.line,
                line_end=symbol.line_end,
                column_start=symbol.start_column,
                column_end=symbol.end_column,
                extractor=parser,
                confidence=parse_confidence,
                resolution_status="resolved" if parse_status == "complete" else "inferred",
                description=f"{symbol.kind} {symbol.qualified_name}",
            )
        for imported in imports:
            if not imported.evidence_id:
                imported.evidence_id = _stable_id(
                    "evidence",
                    f"{file.path}|import|{imported.name}|{imported.imported_name or ''}|{imported.alias or ''}|{imported.line or 0}|{imported.start_column or 0}",
                )
            target = _resolve_import(
                file.path, imported.name, known_paths, imported.imported_name
            )
            imported.target = target
            if target:
                imported.kind = "internal"
                import_status = "resolved"
            elif imported.name.startswith(".") or imported.kind == "unknown":
                imported.kind = "unknown"
                import_status = "unresolved"
            else:
                imported.kind = "external"
                import_status = "external"
            evidence_records[imported.evidence_id] = EvidenceRecord(
                id=imported.evidence_id,
                fact_type="import",
                path=file.path,
                line_start=imported.line,
                line_end=imported.line,
                column_start=imported.start_column,
                column_end=imported.end_column,
                extractor=parser,
                confidence=1.0 if target else 0.8 if import_status == "external" else 0.6,
                resolution_status=import_status,
                description=(
                    f"imports {imported.name}"
                    + (f"::{imported.imported_name}" if imported.imported_name else "")
                    + (f" as {imported.alias}" if imported.alias else "")
                ),
            )
        important = Path(file.path).name.lower() in {"main.py", "app.py", "index.js", "index.ts", "server.js"}
        exports = [match.group(1) for match in _EXPORT_RE.finditer(text)]
        documentation = next(
            (symbol.docstring for symbol in symbols if symbol.docstring),
            None,
        )
        analysis = SourceFileAnalysis(
            path=file.path,
            language=file.language or "Unknown",
            imports=imports,
            symbols=symbols,
            summary=summary[0],
            important=important,
            exports=exports,
            documentation=documentation,
            parse_status=parse_status,
            line_count=len(text.splitlines()) or 1,
            parser=parser,
            parse_errors=parse_errors,
        )
        analyses.append(analysis)
        nodes.append(GraphNode(id=f"file:{file.path}", type="file", label=Path(file.path).name, path=file.path))
        for symbol in symbols:
            node_type = symbol.kind if symbol.kind in {
                "class", "function", "method", "interface", "type", "component", "hook"
            } else "function"
            nodes.append(GraphNode(id=f"{symbol.kind}:{file.path}:{symbol.qualified_name or symbol.name}", type=node_type, label=symbol.name, path=file.path))
        for imported in imports:
            edges.append(
                DependencyEdge(
                    source=file.path,
                    target=imported.target or imported.name,
                    kind=imported.kind,
                    evidence=f"import in {file.path}",
                    relation="imports",
                    confidence=1.0 if imported.target else 0.8 if imported.kind == "external" else 0.6,
                    line=imported.line,
                    line_end=imported.line,
                    start_column=imported.start_column,
                    end_column=imported.end_column,
                    evidence_id=imported.evidence_id,
                    analysis_method=parser,
                    resolution_status=(
                        "resolved" if imported.target else
                        "external" if imported.kind == "external" else "unresolved"
                    ),
                )
            )
        lower = file.path.lower()
        if any(part in lower for part in ("backend", "server", "api", "routes")):
            layers["backend"].append(file.path)
        if any(part in lower for part in ("frontend", "client", "components", "pages")):
            layers["frontend"].append(file.path)
        if any(part in lower for part in ("database", "models", "migration", "schema")):
            layers["database"].append(file.path)
        name = Path(file.path).name.lower()
        if name in {"package.json", "pyproject.toml", "requirements.txt", "pom.xml", "build.gradle", "cargo.toml"}:
            package_manifests.append(file.path)
        if name.startswith(".env") or name in {"config.py", "settings.py"}:
            environment_files.append(file.path)
        if (
            name in {"dockerfile", "docker-compose.yml", "docker-compose.yaml"}
            or lower.endswith(".tf")
            or ".github/workflows/" in lower
        ):
            deployment_configuration.append(file.path)
        if name in {"vite.config.ts", "vite.config.js", "webpack.config.js", "tsconfig.json"}:
            build_tools.add("Vite" if name.startswith("vite") else "TypeScript/build configuration")
        if file.language in {"Python", "JavaScript", "TypeScript"}:
            runtime_environments.add(file.language)
        for role, markers in {
            "controller": ("route", "controller", "router"),
            "service": ("service",),
            "repository": ("repository", "repo"),
            "model": ("model", "schema", "migration"),
            "middleware": ("middleware",),
            "component": ("component", "page", "layout"),
            "test": ("test", "spec"),
        }.items():
            if any(marker in lower for marker in markers):
                role_paths.setdefault(role, []).append(file.path)
                architecture_evidence.append(
                    ArchitectureEvidence(
                        role=role,
                        path=file.path,
                        evidence=f"Path contains an architectural marker: {role}.",
                        confidence=0.45,
                    )
                )
        if important or Path(file.path).name.lower() in {"manage.py", "cli.py"}:
            entry_points.append(file.path)

    analyses_by_path = {analysis.path: analysis for analysis in analyses}
    for file in source_files:
        analysis = analyses_by_path.get(file.path)
        text = source_texts.get(file.path)
        if analysis is None or text is None:
            continue
        if analysis.language != "Python":
            for caller, callee, line in _text_calls(text, analysis.symbols):
                target_symbol = next(
                    (symbol for symbol in analysis.symbols if symbol.name == callee),
                    None,
                )
                evidence_id = _stable_id(
                    "evidence", f"{file.path}|regex-call|{line}|{callee}"
                )
                edges.append(
                    DependencyEdge(
                        source=f"{file.path}:{caller}",
                        target=f"{file.path}:{target_symbol.qualified_name if target_symbol and target_symbol.qualified_name else callee}",
                        kind="internal" if target_symbol else "unknown",
                        evidence=f"syntax-pattern call candidate {callee} in {file.path}",
                        relation="calls",
                        confidence=0.45,
                        line=line,
                        evidence_id=evidence_id,
                        target_symbol_id=target_symbol.symbol_id if target_symbol else None,
                        analysis_method="regex-call-pattern",
                        resolution_status="inferred",
                    )
                )
                evidence_records[evidence_id] = EvidenceRecord(
                    id=evidence_id,
                    fact_type="call",
                    path=file.path,
                    line_start=line,
                    extractor="regex-call-pattern",
                    confidence=0.45,
                    resolution_status="inferred",
                    description=f"possible call to {callee}; caller binding was not parsed",
                )
            continue

        instance_bindings = _python_instance_bindings(text, analysis.imports)
        calls = _python_calls(text, analysis.symbols, analysis.imports)
        for caller, expression, line, column_start, column_end, caller_id in calls:
            callee = expression.rsplit(".", 1)[-1]
            matched_import = next(
                (
                    item
                    for item in analysis.imports
                    if expression == (
                        item.alias
                        or item.imported_name
                        or (item.name.split(".")[0] if item.name else "")
                    )
                    or expression.startswith(
                        (
                            item.alias
                            or item.imported_name
                            or (item.name.split(".")[0] if item.name else "")
                        )
                        + "."
                    )
                ),
                None,
            )
            target_path: str | None = None
            target_symbol: SourceSymbol | None = None
            target_name = callee
            resolution_status = "unresolved"
            relationship_kind = "unknown"
            confidence = 0.55

            instance_key = expression.rsplit(".", 1)[0] if "." in expression else ""
            instance_binding = (
                instance_bindings.get(instance_key)
                or instance_bindings.get(instance_key.rsplit(".", 1)[-1])
            ) if instance_key else None
            if matched_import:
                target_path = matched_import.target
                if matched_import.imported_name and expression == (
                    matched_import.alias or matched_import.imported_name
                ):
                    target_name = matched_import.imported_name
                if target_path:
                    target_analysis = analyses_by_path.get(target_path)
                    target_symbol = next(
                        (
                            symbol
                            for symbol in (target_analysis.symbols if target_analysis else [])
                            if symbol.name == target_name
                        ),
                        None,
                    )
                    relationship_kind = "internal"
                    if target_symbol:
                        resolution_status = "resolved"
                        confidence = 0.96
                    else:
                        resolution_status = "unresolved"
                        confidence = 0.72
                else:
                    target_path = matched_import.name
                    relationship_kind = (
                        "external" if matched_import.kind == "external" else "unknown"
                    )
                    resolution_status = (
                        "external" if relationship_kind == "external" else "unresolved"
                    )
                    confidence = 0.75 if relationship_kind == "external" else 0.5
            elif instance_binding:
                target_path, class_name = instance_binding
                target_analysis = analyses_by_path.get(target_path)
                target_symbol = next(
                    (
                        symbol
                        for symbol in (target_analysis.symbols if target_analysis else [])
                        if symbol.name == callee
                        and symbol.qualified_name
                        and symbol.qualified_name.startswith(f"{class_name}.")
                    ),
                    None,
                )
                target_name = target_symbol.qualified_name if target_symbol else f"{class_name}.{callee}"
                relationship_kind = "internal"
                resolution_status = "resolved" if target_symbol else "unresolved"
                confidence = 0.91 if target_symbol else 0.6
            else:
                candidates = [
                    symbol for symbol in analysis.symbols if symbol.name == callee
                ]
                caller_owner = caller.rsplit(".", 1)[0] if "." in caller else ""
                preferred_names = [
                    f"{caller}.{callee}" if caller != "<module>" else "",
                    f"{caller_owner}.{callee}" if caller_owner else "",
                    callee,
                ]
                for preferred in preferred_names:
                    if preferred:
                        target_symbol = next(
                            (
                                symbol
                                for symbol in candidates
                                if symbol.qualified_name == preferred
                            ),
                            None,
                        )
                    if target_symbol:
                        break
                if target_symbol is None and len(candidates) == 1:
                    target_symbol = candidates[0]
                if target_symbol:
                    target_path = file.path
                    target_name = target_symbol.qualified_name or target_symbol.name
                    relationship_kind = "internal"
                    resolution_status = "resolved"
                    confidence = 0.95
                else:
                    target_path = file.path

            target_reference = f"{target_path}:{target_name}"
            evidence_id = _stable_id(
                "evidence",
                f"{file.path}|call|{line}|{column_start}|{expression}|{caller_id or ''}",
            )
            edges.append(
                DependencyEdge(
                    source=f"{file.path}:{caller}",
                    target=target_reference,
                    kind=relationship_kind,
                    evidence=f"call expression {expression} in {file.path}",
                    relation="calls",
                    confidence=confidence,
                    line=line,
                    line_end=line,
                    start_column=column_start,
                    end_column=column_end,
                    evidence_id=evidence_id,
                    source_symbol_id=caller_id,
                    target_symbol_id=target_symbol.symbol_id if target_symbol else None,
                    analysis_method="python-ast-call-binding",
                    resolution_status=resolution_status,
                )
            )
            evidence_records[evidence_id] = EvidenceRecord(
                id=evidence_id,
                fact_type="call",
                path=file.path,
                line_start=line,
                line_end=line,
                column_start=column_start,
                column_end=column_end,
                extractor="python-ast-call-binding",
                confidence=confidence,
                resolution_status=resolution_status,
                description=f"{caller} calls {expression}",
            )

        for symbol in analysis.symbols:
            if symbol.kind != "class":
                continue
            for base in symbol.bases:
                base_name = base.rsplit(".", 1)[-1]
                local_base = next(
                    (
                        item
                        for item in analysis.symbols
                        if item.kind == "class" and item.name == base_name
                    ),
                    None,
                )
                imported_base = next(
                    (
                        item
                        for item in analysis.imports
                        if base_name
                        in {
                            item.alias or "",
                            item.imported_name or "",
                        }
                    ),
                    None,
                )
                target_symbol = local_base
                target_path = file.path if local_base else None
                if imported_base:
                    target_path = imported_base.target
                    target_analysis = analyses_by_path.get(target_path or "")
                    target_symbol = next(
                        (
                            item
                            for item in (target_analysis.symbols if target_analysis else [])
                            if item.name == (imported_base.imported_name or base_name)
                        ),
                        None,
                    )
                if target_symbol:
                    relationship_kind = "internal"
                    resolution_status = "resolved"
                    confidence = 1.0
                    target_reference = (
                        f"{target_path}:{target_symbol.qualified_name or target_symbol.name}"
                    )
                elif imported_base and not target_path and imported_base.kind == "external":
                    relationship_kind = "external"
                    resolution_status = "external"
                    confidence = 0.8
                    target_reference = f"{imported_base.name}:{base_name}"
                elif base_name == "object":
                    relationship_kind = "external"
                    resolution_status = "external"
                    confidence = 1.0
                    target_reference = "builtins:object"
                else:
                    relationship_kind = "unknown"
                    resolution_status = "unresolved"
                    confidence = 0.5
                    target_reference = f"{base}"
                evidence_id = _stable_id(
                    "evidence",
                    f"{file.path}|inheritance|{symbol.qualified_name}|{symbol.line}|{base}",
                )
                edges.append(
                    DependencyEdge(
                        source=f"{file.path}:{symbol.qualified_name or symbol.name}",
                        target=target_reference,
                        kind=relationship_kind,
                        evidence=f"base declaration {base} in {file.path}",
                        relation="inherits",
                        confidence=confidence,
                        line=symbol.line,
                        line_end=symbol.line_end,
                        start_column=symbol.start_column,
                        end_column=symbol.end_column,
                        evidence_id=evidence_id,
                        source_symbol_id=symbol.symbol_id,
                        target_symbol_id=target_symbol.symbol_id if target_symbol else None,
                        analysis_method="python-ast-inheritance",
                        resolution_status=resolution_status,
                    )
                )
                evidence_records[evidence_id] = EvidenceRecord(
                    id=evidence_id,
                    fact_type="inheritance",
                    path=file.path,
                    line_start=symbol.line,
                    line_end=symbol.line_end,
                    column_start=symbol.start_column,
                    column_end=symbol.end_column,
                    extractor="python-ast-inheritance",
                    confidence=confidence,
                    resolution_status=resolution_status,
                    description=f"{symbol.qualified_name} extends {base}",
                )

    for edge in edges:
        if edge.evidence_id and edge.evidence_id in evidence_records:
            continue
        source_path = (
            edge.evidence.rsplit(" ", 1)[-1]
            if edge.source.startswith("route:")
            else edge.source.partition(":")[0]
        )
        evidence_id = edge.evidence_id or _stable_id(
            "evidence",
            f"{source_path}|{edge.relation}|{edge.source}|{edge.target}|{edge.line or 0}|{edge.start_column or 0}",
        )
        edge.evidence_id = evidence_id
        relation_fact = {
            "imports": "import",
            "calls": "call",
            "inherits": "inheritance",
            "references": "route",
        }.get(edge.relation, "other")
        evidence_records[evidence_id] = EvidenceRecord(
            id=evidence_id,
            fact_type=relation_fact,
            path=source_path,
            line_start=edge.line,
            line_end=edge.line_end or edge.line,
            column_start=edge.start_column,
            column_end=edge.end_column,
            extractor=edge.analysis_method or "legacy-heuristic",
            confidence=edge.confidence,
            resolution_status=edge.resolution_status,
            description=edge.evidence,
        )

    configuration_files = [file.path for file in files if file.category == "configuration"]
    for file in files:
        lower = file.path.lower()
        name = Path(file.path).name.lower()
        if (
            name in {"dockerfile", "docker-compose.yml", "docker-compose.yaml"}
            or lower.endswith(".tf")
            or ".github/workflows/" in lower
        ):
            deployment_configuration.append(file.path)
    circular_dependencies = _find_cycles(edges)
    important_files = sorted(set(configuration_files + [analysis.path for analysis in analyses if analysis.important]))
    graph = ArchitectureGraph(nodes=nodes, edges=edges)
    context = RepositoryContext(
        project_overview_evidence=[
            f"{len(source_files)} source files analyzed.",
            f"{len(edges)} import relationships extracted.",
        ],
        technology_stack=_technology_stack(files, root, analyses),
        important_files=important_files,
        source_analysis=analyses,
        dependencies=edges,
        architecture=graph,
        project_understanding=ProjectUnderstanding(
            entry_points=sorted(set(entry_points)),
            layers={key: sorted(set(value)) for key, value in layers.items()},
            api_endpoints=sorted(set(api_endpoints)),
            configuration_files=sorted(configuration_files),
            applications=sorted(set(
                (["frontend"] if layers["frontend"] else [])
                + (["backend"] if layers["backend"] else [])
            )),
            architecture_roles={key: sorted(set(value)) for key, value in role_paths.items()},
            deployment_configuration=sorted(set(deployment_configuration)),
            runtime_environments=sorted(runtime_environments),
            build_tools=sorted(build_tools),
            package_manifests=sorted(set(package_manifests)),
            environment_files=sorted(set(environment_files)),
            circular_dependencies=circular_dependencies,
        ),
        architecture_evidence=architecture_evidence,
        execution_flows=execution_flows,
        symbol_index=_build_symbol_index(analyses),
        evidence=sorted(
            evidence_records.values(),
            key=lambda record: (
                record.path,
                record.line_start or 0,
                record.column_start or 0,
                record.id,
            ),
        ),
        analysis_cache=AnalysisCacheStats(
            parser_version=SOURCE_PARSER_VERSION,
            enabled=file_cache is not None,
            cache_hits=cache_hits,
            cache_misses=cache_misses,
        ),
    )
    enrich_architecture(root, files, context)
    analyze_execution_flows(root, context)
    evidence_records.update({item.id: item for item in context.evidence})
    api_endpoints = list(context.project_understanding.api_endpoints)
    context.knowledge_graph, context.deployment_graph = _build_knowledge_graph(
        repository_id, files, context
    )
    _attach_graph_evidence(context.knowledge_graph, evidence_records)
    _attach_graph_evidence(
        context.deployment_graph, evidence_records, default_fact_type="deployment"
    )
    available_evidence_ids = set(evidence_records)
    _validate_normalized_graph(context.knowledge_graph, available_evidence_ids)
    _validate_normalized_graph(context.deployment_graph, available_evidence_ids)
    context.evidence = sorted(
        evidence_records.values(),
        key=lambda record: (
            record.path or "",
            record.line_start or 0,
            record.column_start or 0,
            record.id,
        ),
    )
    return context
