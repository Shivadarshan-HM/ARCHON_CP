"""Compare inert, hand-authored fixture facts with ARCHON's legacy analyzer.

Run from the project root with backend/.venv/Scripts/python.exe -I -B tests/phase0/check_legacy.py
"""
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def facts_for(root, traverse, analyze):
    files, _, _ = traverse(root)
    context = analyze(root, files)
    project = context.project_understanding
    facts = {f"file {f.path}" for f in files}
    facts.update(f"language {f.language}" for f in files if f.language)
    facts.update(f"tech {tech}" for tech in context.technology_stack)
    for item in context.source_analysis:
        for symbol in item.symbols:
            facts.add(f"symbol {item.path}:{symbol.line} {symbol.name}")
    for edge in context.dependencies:
        if edge.kind == "internal" and edge.relation == "imports":
            facts.add(f"imports {edge.source} {edge.target}")
    for cycle in project.circular_dependencies:
        facts.add("cycle " + " ".join(sorted(set(cycle))))
    for kind, entities in (("route", project.api_routes), ("request", project.api_calls)):
        for entity in entities:
            facts.add(f"{kind} {entity.method} {entity.path} {entity.source_path}:{entity.line}")
    facts.update(f"model {model.name}" for model in project.database_models)
    # The legacy schema has no variable reference collection. Do not manufacture
    # a match by reading a variable name directly from the fixture.
    if "PHASE0_EXCLUDED" in context.model_dump_json():
        facts.add("leak PHASE0_EXCLUDED")
    return facts


def main():
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    results = {}
    with TemporaryDirectory(prefix="archon-phase0-") as temp:
        # Keep dotenv discovery and imports away from the working checkout.
        base = Path(temp)
        app = base / "backend" / "app"
        shutil.copytree(ROOT / "backend" / "app", app,
                        ignore=shutil.ignore_patterns("__pycache__", ".env*", "*.db"))
        sys.path.insert(0, str(app.parent))
        from app.services.repository_analyzer import traverse_repository
        from app.services.repository_intelligence import analyze_source_tree

        for name, case in cases.items():
            repo = base / "fixtures" / name
            if not name.isascii() or not name.replace("-", "").isalnum():
                raise ValueError("Invalid fixture name")
            for path, source in case["files"].items():
                file = (repo / path).resolve()
                if repo.resolve() not in file.parents:
                    raise ValueError("Invalid fixture path")
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(source, encoding="utf-8")
            facts = facts_for(repo, traverse_repository, analyze_source_tree)
            required = set(case["expected"])
            missing = sorted(required - facts)
            violations = sorted(set(case["forbidden"]) & facts)
            print(name, len(required) - len(missing), "/", len(required),
                  "missing", missing, "violations", violations)
            results[name] = sorted(facts)
            if violations:
                raise SystemExit("Forbidden finding in " + name)

    if sys.argv[1:] == ["--show"]:
        print(json.dumps(results, indent=2))
        return
    baseline = json.loads((HERE / "legacy.json").read_text(encoding="utf-8"))
    if results != baseline:
        for name in sorted(set(results) | set(baseline)):
            old, new = set(baseline.get(name, [])), set(results.get(name, []))
            if old != new:
                print(name, "added", sorted(new - old), "removed", sorted(old - new))
        raise SystemExit("Legacy output changed. Review differences before updating any baseline.")
    print(f"{len(results)} legacy projections match. Missing expectations remain migration targets.")


if __name__ == "__main__":
    main()
