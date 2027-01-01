from __future__ import annotations

import io
import json
import os
import tempfile
import threading
import zipfile
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator
from app.services.github_service import (
    GitHubRepository,
    GitHubService,
    RepositoryTooLargeError,
)
from app.schemas.repository import (
    RepositoryFile,
    RepositoryMetadata,
    RepositoryStructure,
)
from app.services.repository_intelligence import analyze_source_tree

MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_FILES = 10_000
ARCHIVE_BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp",
    ".mp3", ".mp4", ".mov", ".avi", ".mkv", ".woff", ".woff2", ".ttf",
    ".otf", ".zip", ".gz", ".pdf",
}
SENSITIVE_NAMES = {
    ".env", ".env.local", ".env.production", ".npmrc", ".pypirc",
    "id_rsa", "id_dsa", "credentials.json", "service-account.json",
}
SENSITIVE_SUFFIXES = (
    ".pem", ".key", ".p12", ".pfx", ".crt", ".cer", ".der", ".token", ".secret",
)
SOURCE_LANGUAGES = {
    ".py": "Python", ".js": "JavaScript", ".jsx": "JavaScript",
    ".ts": "TypeScript", ".tsx": "TypeScript", ".java": "Java",
    ".go": "Go", ".rs": "Rust", ".rb": "Ruby", ".php": "PHP",
    ".c": "C", ".h": "C", ".cpp": "C++", ".cs": "C#",
    ".swift": "Swift", ".kt": "Kotlin", ".sql": "SQL",
    ".html": "HTML", ".css": "CSS", ".scss": "SCSS", ".vue": "Vue",
    ".sh": "Shell", ".bash": "Shell",
}
CONFIGURATION_FILES = {
    "package.json", "tsconfig.json", "pyproject.toml", "requirements.txt",
    "pom.xml", "build.gradle", "dockerfile", ".env.example",
}
DOCUMENTATION_FILES = {"readme", "license", "contributing", "changelog"}


def is_sensitive(path: Path) -> bool:
    name = path.name.lower()
    return (
        name in SENSITIVE_NAMES
        or name.endswith(SENSITIVE_SUFFIXES)
        or "secret" in name
        or "credential" in name
    )


def is_binary(path: Path, sample_size: int = 8192) -> bool:
    try:
        return b"\0" in path.read_bytes()[:sample_size]
    except OSError:
        return True


def classify_file(path: Path) -> tuple[str, str | None]:
    name = path.name.lower()
    suffix = path.suffix.lower()
    if suffix in SOURCE_LANGUAGES:
        return "source", SOURCE_LANGUAGES[suffix]
    if name in CONFIGURATION_FILES or name.startswith("."):
        return "configuration", None
    if any(name.startswith(document) for document in DOCUMENTATION_FILES):
        return "documentation", None
    return "other", None


_CONCURRENCY_LOCK = threading.Lock()
_CONCURRENCY_SEMAPHORE: threading.BoundedSemaphore | None = None
_CONCURRENCY_LIMIT: int = 0


@contextmanager
def bounded_analysis_slot(max_concurrent: int = 4) -> Iterator[None]:
    """Bounds concurrent archive extraction/parsing to prevent memory exhaustion."""
    global _CONCURRENCY_SEMAPHORE, _CONCURRENCY_LIMIT
    limit = max(1, max_concurrent)
    with _CONCURRENCY_LOCK:
        if _CONCURRENCY_SEMAPHORE is None or _CONCURRENCY_LIMIT != limit:
            _CONCURRENCY_SEMAPHORE = threading.BoundedSemaphore(limit)
            _CONCURRENCY_LIMIT = limit
        sem = _CONCURRENCY_SEMAPHORE
    sem.acquire()
    try:
        yield
    finally:
        sem.release()


def safe_extract(archive: bytes | Path, destination: Path) -> None:
    zip_source: Any = archive if isinstance(archive, Path) else io.BytesIO(archive)
    with zipfile.ZipFile(zip_source) as zip_file:
        entries = []
        for entry in zip_file.infolist():
            if entry.is_dir():
                continue
            relative = Path(entry.filename)
            if relative.suffix.lower() in ARCHIVE_BINARY_SUFFIXES:
                continue
            entries.append(entry)
        total_size = sum(entry.file_size for entry in entries)
        if len(entries) > MAX_FILES or total_size > MAX_TOTAL_UNCOMPRESSED_BYTES:
            raise RepositoryTooLargeError("The repository contains too many or too many large files.")
        for entry in entries:
            relative = Path(entry.filename)
            if relative.is_absolute() or ".." in relative.parts:
                raise RepositoryTooLargeError("The repository archive contains an unsafe path.")
            if entry.file_size > MAX_FILE_BYTES:
                continue
            mode = (entry.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                continue
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with zip_file.open(entry) as source, target.open("wb") as output:
                output.write(source.read(MAX_FILE_BYTES + 1))


def traverse_repository(root: Path) -> tuple[list[RepositoryFile], list[str], int]:
    files: list[RepositoryFile] = []
    directories: set[str] = set()
    total_size = 0
    for current_root, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [name for name in dirnames if not is_sensitive(Path(name))]
        current = Path(current_root)
        for filename in filenames:
            path = current / filename
            relative = path.relative_to(root)
            if is_sensitive(path) or not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
                continue
            if is_binary(path):
                continue
            category, language = classify_file(path)
            size = path.stat().st_size
            files.append(RepositoryFile(path=relative.as_posix(), category=category, language=language, size_bytes=size))
            total_size += size
            parent = relative.parent
            while str(parent) != ".":
                directories.add(parent.as_posix())
                parent = parent.parent
    files.sort(key=lambda item: item.path)
    return files, sorted(directories), total_size


def analyze_repository(
    repository: GitHubRepository,
    archive: bytes | Path,
    languages: dict[str, int],
    file_cache: Any | None = None,
    user_id: Any = None,
    max_concurrent: int | None = None,
) -> RepositoryMetadata:
    from datetime import datetime, timezone
    from app.config import get_settings

    limit = max_concurrent if max_concurrent is not None else get_settings().analysis_max_concurrency
    with bounded_analysis_slot(limit):
        with tempfile.TemporaryDirectory(prefix="archon-repository-") as directory:
            root = Path(directory)
            safe_extract(archive, root)
            extracted_roots = [path for path in root.iterdir() if path.is_dir()]
            scan_root = extracted_roots[0] if len(extracted_roots) == 1 else root
            files, directories, total_size = traverse_repository(scan_root)
            intelligence = analyze_source_tree(
                scan_root, files, repository.full_name, file_cache=file_cache, user_id=user_id
            )
    important = [
        item.path for item in files
        if Path(item.path).name.lower() in CONFIGURATION_FILES
        or item.category == "documentation"
    ]
    return RepositoryMetadata(
        id=repository.full_name,
        url=repository.url,
        full_name=repository.full_name,
        name=repository.name,
        owner=repository.owner,
        description=repository.description,
        default_branch=repository.default_branch,
        is_private=repository.is_private,
        stars=repository.stars,
        forks=repository.forks,
        languages=languages,
        detected_languages=sorted({item.language for item in files if item.language}),
        important_files=sorted(set(important)),
        configuration_files=sorted({
            item.path for item in files if item.category == "configuration"
        }),
        source_file_count=sum(item.category == "source" for item in files),
        total_file_count=len(files),
        total_size_bytes=total_size,
        structure=RepositoryStructure(directories=directories, files=files),
        intelligence=intelligence,
        analyzed_at=datetime.now(timezone.utc),
    )


def metadata_json(metadata: RepositoryMetadata) -> str:
    return json.dumps(metadata.model_dump(mode="json"), indent=2)
