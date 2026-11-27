from __future__ import annotations

import hashlib
import ast
import json
import re
from pathlib import Path
from typing import Any

from app.schemas.intelligence import (
    ArchitectureEvidence,
    DatabaseModelEvidence,
    DeploymentResourceEvidence,
    EvidenceRecord,
    RepositoryContext,
    Subsystem,
)


_APP_ROOTS = {"backend", "frontend", "server", "client", "apps", "packages", "tests", "test"}
_SUBSYSTEM_MARKERS = {
    "api": "api",
    "routes": "api",
    "controllers": "api",
    "services": "service",
    "workers": "service",
    "models": "data",
    "database": "data",
    "db": "data",
    "migrations": "data",
    "components": "frontend",
    "pages": "frontend",
    "hooks": "frontend",
    "shared": "shared",
    "common": "shared",
    "tests": "test",
    "test": "test",
}
_MANIFEST_NAMES = {"package.json", "pyproject.toml", "requirements.txt", "pom.xml", "build.gradle", "cargo.toml"}


def _id(kind: str, value: str) -> str:
    digest = hashlib.sha256(f"{kind}:{value}".encode("utf-8")).hexdigest()[:20]
    return f"{kind}:{digest}"


def _kind_for_root(root: str) -> str:
    parts = [part.casefold() for part in Path(root).parts]
    name = parts[-1]
    if any(part in {"tests", "test"} for part in parts):
        return "test"
    if name in {"shared", "common"}:
        return "shared"
    frontend_root = parts[0] in {"frontend", "client", "web", "ui"}
    if frontend_root:
        return "frontend"
    backend_root = parts[0] in {"backend", "server"}
    if backend_root and name in {"api", "routes", "controllers"}:
        return "api"
    if backend_root and name in {"services", "workers"}:
        return "service"
    if backend_root and name in {"models", "database", "db", "migrations"}:
        return "data"
    if backend_root:
        return "backend"
    if name in {"frontend", "client", "web", "ui", "components", "pages", "hooks"}:
        return "frontend"
    if name in {"api", "routes", "controllers"}:
        return "api"
    if name in {"services", "workers"}:
        return "service"
    if name in {"models", "database", "db", "migrations"}:
        return "data"
    if root.split("/", 1)[0] in {"apps", "packages"}:
        return "package"
    return "module"


def _evidence(
    context: RepositoryContext,
    *,
    fact_type: str,
    path: str | None,
    line_start: int | None,
    line_end: int | None,
    extractor: str,
    confidence: float,
    resolution_status: str,
    description: str,
    identity: str,
) -> str:
    evidence_id = _id("evidence", identity)
    if not any(item.id == evidence_id for item in context.evidence):
        context.evidence.append(
            EvidenceRecord(
                id=evidence_id,
                fact_type=fact_type,
                path=path,
                line_start=line_start,
                line_end=line_end,
                extractor=extractor,
                confidence=confidence,
                resolution_status=resolution_status,
                description=description,
            )
        )
    return evidence_id


def _subsystem_groups(files: list[Any]) -> dict[str, set[str]]:
    groups: dict[str, set[str]] = {}
    source_paths = [item.path for item in files if item.category == "source"]
    for source_path in source_paths:
        parts = Path(source_path).parts
        if not parts:
            continue
        first = parts[0].casefold()
        root = (
            parts[0]
            if first in _APP_ROOTS
            else "/".join(parts[:2])
            if first in {"src", "lib"} and len(parts) > 1
            else parts[0]
            if len(parts) > 1
            else "."
        )
        if root != ".":
            groups.setdefault(root, set()).add(source_path)
        for index, part in enumerate(parts[:-1]):
            marker_kind = _SUBSYSTEM_MARKERS.get(part.casefold())
            if marker_kind:
                marker_root = "/".join(parts[: index + 1])
                groups.setdefault(marker_root, set()).add(source_path)

    for file in files:
        if Path(file.path).name.casefold() not in _MANIFEST_NAMES:
            continue
        manifest_root = Path(file.path).parent.as_posix()
        if manifest_root not in {"", "."}:
            members = {
                source_path
                for source_path in source_paths
                if source_path == manifest_root or source_path.startswith(f"{manifest_root}/")
            }
            if members:
                groups.setdefault(manifest_root, set()).update(members)
    return groups


def _manifest_name(root: Path, manifest_path: str | None) -> str | None:
    if not manifest_path or Path(manifest_path).name.casefold() != "package.json":
        return None
    try:
        payload = json.loads((root / manifest_path).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    name = payload.get("name") if isinstance(payload, dict) else None
    return name if isinstance(name, str) and name.strip() else None


def _build_subsystems(
    root: Path,
    files: list[Any],
    context: RepositoryContext,
) -> list[Subsystem]:
    source_paths = {item.path for item in files if item.category == "source"}
    manifests = [
        item.path for item in files if Path(item.path).name.casefold() in _MANIFEST_NAMES
    ]
    result: list[Subsystem] = []
    for subsystem_root, members in sorted(
        _subsystem_groups(files).items(), key=lambda pair: (pair[0].count("/"), pair[0])
    ):
        member_paths = sorted(members & source_paths)
        if not member_paths:
            continue
        manifest = next(
            (
                path
                for path in manifests
                if Path(path).parent.as_posix() == subsystem_root
                or Path(path).parent.as_posix().startswith(f"{subsystem_root}/")
            ),
            None,
        )
        kind = _kind_for_root(subsystem_root)
        confidence = 0.88 if manifest else 0.58
        status = "resolved" if manifest else "inferred"
        display_name = _manifest_name(root, manifest) or Path(subsystem_root).name
        evidence_id = _evidence(
            context,
            fact_type="architecture",
            path=manifest or member_paths[0],
            line_start=None,
            line_end=None,
            extractor="manifest-and-directory-boundary",
            confidence=confidence,
            resolution_status=status,
            description=(
                f"{kind} subsystem rooted at {subsystem_root}"
                + (f"; package manifest {manifest}" if manifest else "; inferred from directory paths")
            ),
            identity=f"subsystem|{subsystem_root}|{manifest or 'path'}",
        )
        result.append(
            Subsystem(
                id=_id("subsystem", subsystem_root),
                name=display_name,
                kind=kind,
                root_path=subsystem_root,
                files=member_paths,
                package_manifest=manifest,
                evidence_ids=[evidence_id],
                confidence=confidence,
                resolution_status=status,
            )
        )
        context.architecture_evidence.append(
            ArchitectureEvidence(
                role=kind,
                path=manifest or member_paths[0],
                evidence=f"Subsystem boundary rooted at {subsystem_root}.",
                confidence=confidence,
                evidence_id=evidence_id,
            )
        )

    for subsystem in result:
        parents = [
            item
            for item in result
            if item.id != subsystem.id
            and subsystem.root_path.startswith(f"{item.root_path}/")
        ]
        if parents:
            parent = max(parents, key=lambda item: len(item.root_path))
            subsystem.parent_id = parent.id
    return result


def _database_models(
    root: Path,
    files: list[Any],
    context: RepositoryContext,
) -> list[DatabaseModelEvidence]:
    models: list[DatabaseModelEvidence] = []
    for analysis in context.source_analysis:
        try:
            text = (root / analysis.path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        imported_modules = {item.name.casefold() for item in analysis.imports}
        sqlalchemy = any("sqlalchemy" in name for name in imported_modules)
        sqlmodel = any("sqlmodel" in name for name in imported_modules)
        django = any("django.db" in name for name in imported_modules)
        if sqlalchemy or sqlmodel or django:
            classes = [item for item in analysis.symbols if item.kind == "class"]
            class_by_name = {item.name: item for item in classes}
            source_lines = text.splitlines()

            def class_header(symbol: Any) -> str:
                snippet = "\n".join(
                    source_lines[max(0, symbol.line - 1) : min(len(source_lines), symbol.line + 12)]
                )
                match = re.search(
                    rf"class\s+{re.escape(symbol.name)}\s*\((.*?)\)\s*:",
                    snippet,
                    re.DOTALL,
                )
                return match.group(1) if match else ""

            def inherits(symbol: Any, names: set[str], seen: set[str] | None = None) -> bool:
                visited = seen or set()
                if symbol.name in visited:
                    return False
                visited.add(symbol.name)
                for base in symbol.bases:
                    base_name = base.rsplit(".", 1)[-1]
                    if base_name in names:
                        return True
                    parent = class_by_name.get(base_name)
                    if parent and inherits(parent, names, visited):
                        return True
                return False

            sqlalchemy_roots = {
                symbol.name
                for symbol in classes
                if any(base.rsplit(".", 1)[-1] == "DeclarativeBase" for base in symbol.bases)
            }
            if "declarative_base" in text:
                sqlalchemy_roots.add("Base")

            for symbol in analysis.symbols:
                if symbol.kind != "class" or symbol.name.casefold() in {"base", "basemodel"}:
                    continue
                header = class_header(symbol)
                class_body = "\n".join(
                    source_lines[max(0, symbol.line - 1) : min(len(source_lines), symbol.line_end or symbol.line)]
                )
                if django:
                    is_model = inherits(symbol, {"Model"})
                    technology = "Django ORM"
                elif sqlmodel:
                    is_model = inherits(symbol, {"SQLModel"}) and bool(
                        re.search(r"\btable\s*=\s*True\b", header)
                    )
                    technology = "SQLModel"
                else:
                    has_table_declaration = bool(
                        re.search(
                            r"__tablename__|__table__|\bmapped_column\s*\(|\bColumn\s*\(",
                            class_body,
                        )
                    )
                    is_model = inherits(symbol, sqlalchemy_roots) and has_table_declaration
                    technology = "SQLAlchemy"
                if not is_model:
                    continue
                evidence_id = _evidence(
                    context,
                    fact_type="database_model",
                    path=analysis.path,
                    line_start=symbol.line,
                    line_end=symbol.line_end,
                    extractor="orm-import-and-base-analysis",
                    confidence=0.84,
                    resolution_status="resolved",
                    description=f"{technology} model class {symbol.qualified_name or symbol.name}",
                    identity=f"database-model|{analysis.path}|{symbol.symbol_id or symbol.name}",
                )
                models.append(
                    DatabaseModelEvidence(
                        id=_id(
                            "database_model",
                            f"{analysis.path}:{symbol.symbol_id or symbol.name}",
                        ),
                        name=symbol.name,
                        path=analysis.path,
                        line=symbol.line,
                        symbol_id=symbol.symbol_id,
                        technology=technology,
                        evidence_id=evidence_id,
                        confidence=0.84,
                    )
                )

        sqlite = any(name.startswith("sqlite3") for name in imported_modules)
        if sqlite and analysis.language == "Python":
            try:
                tree = ast.parse(text, filename=analysis.path)
            except SyntaxError:
                tree = None
            if tree is not None:
                for node in ast.walk(tree):
                    if not isinstance(node, ast.Constant) or not isinstance(node.value, str):
                        continue
                    for match in re.finditer(
                        r"(?is)\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`\"\[]?([A-Za-z_][\w]*)",
                        node.value,
                    ):
                        table_name = match.group(1)
                        if any(item.path == analysis.path and item.name.casefold() == table_name.casefold() for item in models):
                            continue
                        line = getattr(node, "lineno", 1)
                        evidence_id = _evidence(
                            context,
                            fact_type="database_model",
                            path=analysis.path,
                            line_start=line,
                            line_end=getattr(node, "end_lineno", line),
                            extractor="python-ast-inline-sqlite-ddl",
                            confidence=0.88,
                            resolution_status="resolved",
                            description=f"Inline SQLite DDL declares table {table_name}",
                            identity=f"database-model|{analysis.path}|sqlite|{line}|{table_name}",
                        )
                        models.append(
                            DatabaseModelEvidence(
                                id=_id("database_model", f"{analysis.path}:sqlite:{line}:{table_name}"),
                                name=table_name,
                                path=analysis.path,
                                line=line,
                                technology="SQLite table (inline SQL)",
                                evidence_id=evidence_id,
                                confidence=0.88,
                            )
                        )

    for file in files:
        suffix = Path(file.path).suffix.casefold()
        if suffix not in {".sql", ".prisma"}:
            continue
        try:
            text = (root / file.path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        pattern = (
            r"(?im)^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`\"]?([\w.]+)"
            if suffix == ".sql"
            else r"(?m)^\s*model\s+([A-Za-z_]\w*)\s*\{"
        )
        technology = "SQL schema" if suffix == ".sql" else "Prisma schema"
        for match in re.finditer(pattern, text):
            line = text.count("\n", 0, match.start()) + 1
            name = match.group(1).split(".")[-1]
            evidence_id = _evidence(
                context,
                fact_type="database_model",
                path=file.path,
                line_start=line,
                line_end=line,
                extractor="schema-declaration-pattern",
                confidence=0.92,
                resolution_status="resolved",
                description=f"{technology} declares {name}",
                identity=f"database-model|{file.path}|{line}|{name}",
            )
            models.append(
                DatabaseModelEvidence(
                    id=_id("database_model", f"{file.path}:{line}:{name}"),
                    name=name,
                    path=file.path,
                    line=line,
                    technology=technology,
                    evidence_id=evidence_id,
                    confidence=0.92,
                )
            )
    return models


def _compose_resources(
    path: str,
    text: str,
    context: RepositoryContext,
) -> tuple[list[DeploymentResourceEvidence], list[tuple[str, str, int, str]]]:
    lines = text.splitlines()
    services_indent: int | None = None
    current_service: dict[str, Any] | None = None
    services: list[dict[str, Any]] = []
    dependencies: list[tuple[str, str, int, str]] = []
    in_depends = False
    depends_indent: int | None = None

    for line_number, raw in enumerate(lines, start=1):
        stripped = raw.strip()
        indent = len(raw) - len(raw.lstrip())
        if stripped == "services:":
            services_indent = indent
            current_service = None
            in_depends = False
            depends_indent = None
            continue
        if services_indent is None:
            continue
        service_indent = services_indent + 2
        if indent == service_indent and re.match(r"^[A-Za-z0-9_.-]+:\s*$", stripped):
            name = stripped[:-1].strip()
            current_service = {"name": name, "line": line_number, "depends": [], "build": None}
            services.append(current_service)
            in_depends = False
            depends_indent = None
            continue
        if current_service is None:
            continue
        if indent <= services_indent:
            current_service = None
            in_depends = False
            continue
        build = re.match(r"^build:\s*(\S+)", stripped)
        if build:
            current_service["build"] = build.group(1).strip("'\"")
        depends = re.match(r"^depends_on:\s*(.*)$", stripped)
        if depends:
            in_depends = True
            depends_indent = indent
            inline = depends.group(1).strip()
            if inline.startswith("[") and inline.endswith("]"):
                for dependency in re.findall(r"[A-Za-z0-9_.-]+", inline[1:-1]):
                    current_service["depends"].append((dependency, line_number))
            elif inline:
                current_service["depends"].append((inline.strip("'\""), line_number))
            continue
        if in_depends and depends_indent is not None and indent <= depends_indent:
            in_depends = False
            depends_indent = None
        if in_depends and depends_indent is not None and indent > depends_indent:
            item = re.match(r"^-\s*([A-Za-z0-9_.-]+)\s*$", stripped)
            mapping = re.match(r"^([A-Za-z0-9_.-]+):\s*$", stripped)
            if item or mapping:
                current_service["depends"].append(((item or mapping).group(1), line_number))
                continue
    resources: list[DeploymentResourceEvidence] = []
    for service in services:
        evidence_id = _evidence(
            context,
            fact_type="deployment",
            path=path,
            line_start=service["line"],
            line_end=service["line"],
            extractor="docker-compose-service-block",
            confidence=1.0,
            resolution_status="resolved",
            description=f"Docker Compose declares service {service['name']}",
            identity=f"deployment-service|{path}|{service['name']}|{service['line']}",
        )
        resources.append(
            DeploymentResourceEvidence(
                id=_id("deployment_resource", f"{path}:{service['name']}"),
                name=service["name"],
                kind="container_service",
                config_path=path,
                line_start=service["line"],
                line_end=service["line"],
                depends_on=[name for name, _ in service["depends"]],
                evidence_ids=[evidence_id],
            )
        )
        for dependency_name, dependency_line in service["depends"]:
            dependency_evidence = _evidence(
                context,
                fact_type="deployment",
                path=path,
                line_start=dependency_line,
                line_end=dependency_line,
                extractor="docker-compose-depends-on",
                confidence=1.0,
                resolution_status="resolved" if dependency_name in {item["name"] for item in services} else "unresolved",
                description=f"Compose service {service['name']} depends on {dependency_name}",
                identity=f"deployment-dependency|{path}|{service['name']}|{dependency_name}|{dependency_line}",
            )
            service_resource = next(
                item for item in resources if item.name == service["name"]
            )
            service_resource.dependency_evidence_ids[dependency_name] = dependency_evidence
            service_resource.evidence_ids.append(dependency_evidence)
            dependencies.append((service["name"], dependency_name, dependency_line, dependency_evidence))
    return resources, dependencies


def _deployment_resources(
    root: Path,
    files: list[Any],
    context: RepositoryContext,
) -> tuple[list[DeploymentResourceEvidence], list[tuple[str, str, int, str]]]:
    resources: list[DeploymentResourceEvidence] = []
    dependencies: list[tuple[str, str, int, str]] = []
    for file in files:
        name = Path(file.path).name.casefold()
        try:
            text = (root / file.path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        if "compose" in name and name.endswith((".yml", ".yaml")):
            compose_resources, compose_dependencies = _compose_resources(file.path, text, context)
            resources.extend(compose_resources)
            dependencies.extend(compose_dependencies)
            continue
        if name == "dockerfile":
            match = re.search(r"(?im)^\s*FROM\s+([^\s]+)", text)
            if not match:
                continue
            line = text.count("\n", 0, match.start()) + 1
            image = match.group(1)
            evidence_id = _evidence(
                context,
                fact_type="deployment",
                path=file.path,
                line_start=line,
                line_end=line,
                extractor="dockerfile-from-directive",
                confidence=1.0,
                resolution_status="resolved",
                description=f"Dockerfile builds from image {image}",
                identity=f"dockerfile-image|{file.path}|{line}|{image}",
            )
            resources.append(
                DeploymentResourceEvidence(
                    id=_id("deployment_resource", f"{file.path}:{image}"),
                    name=image,
                    kind="container_image",
                    config_path=file.path,
                    line_start=line,
                    line_end=line,
                    evidence_ids=[evidence_id],
                )
            )
        elif file.path.casefold().endswith(".tf"):
            for match in re.finditer(r'(?m)^\s*resource\s+"([\w-]+)"\s+"([\w-]+)"\s*\{', text):
                line = text.count("\n", 0, match.start()) + 1
                resource_type, name_value = match.groups()
                evidence_id = _evidence(
                    context,
                    fact_type="deployment",
                    path=file.path,
                    line_start=line,
                    line_end=line,
                    extractor="terraform-resource-block",
                    confidence=0.92,
                    resolution_status="resolved",
                    description=f"Terraform declares {resource_type}.{name_value}",
                    identity=f"terraform-resource|{file.path}|{line}|{resource_type}|{name_value}",
                )
                resources.append(
                    DeploymentResourceEvidence(
                        id=_id("deployment_resource", f"{file.path}:{resource_type}.{name_value}"),
                        name=f"{resource_type}.{name_value}",
                        kind=f"terraform:{resource_type}",
                        config_path=file.path,
                        line_start=line,
                        line_end=line,
                        evidence_ids=[evidence_id],
                    )
                )
        elif ".github/workflows/" in file.path.casefold() and name.endswith((".yml", ".yaml")):
            first_line = next((index for index, line in enumerate(text.splitlines(), start=1) if line.strip()), 1)
            evidence_id = _evidence(
                context,
                fact_type="deployment",
                path=file.path,
                line_start=first_line,
                line_end=first_line,
                extractor="github-workflow-file",
                confidence=0.85,
                resolution_status="resolved",
                description="GitHub Actions workflow file",
                identity=f"github-workflow|{file.path}|{first_line}",
            )
            resources.append(
                DeploymentResourceEvidence(
                    id=_id("deployment_resource", file.path),
                    name=Path(file.path).stem,
                    kind="ci_workflow",
                    config_path=file.path,
                    line_start=first_line,
                    line_end=first_line,
                    evidence_ids=[evidence_id],
                )
            )
    return resources, dependencies


def enrich_architecture(
    root: Path,
    files: list[Any],
    context: RepositoryContext,
) -> None:
    """Add evidence-backed subsystem, database-model, and deployment inventory."""
    context.project_understanding.subsystems = _build_subsystems(root, files, context)
    context.project_understanding.database_models = _database_models(root, files, context)
    resources, _ = _deployment_resources(root, files, context)
    context.project_understanding.deployment_resources = resources
