from __future__ import annotations

import io
from pathlib import Path
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx


class RepositoryIntegrationError(Exception):
    """Base error for safe repository retrieval and analysis."""


class InvalidRepositoryUrlError(RepositoryIntegrationError):
    pass


class RepositoryNotFoundError(RepositoryIntegrationError):
    pass


class RepositoryNetworkError(RepositoryIntegrationError):
    pass


class RepositoryTooLargeError(RepositoryIntegrationError):
    pass


@dataclass(frozen=True)
class GitHubRepository:
    url: str
    full_name: str
    name: str
    owner: str
    description: str | None
    default_branch: str
    is_private: bool
    stars: int
    forks: int
    languages_url: str
    archive_url: str
    metadata_limited: bool = False


_SEGMENT_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+$")
_ALLOWED_HOSTS = {"github.com", "www.github.com"}


def parse_github_url(value: str) -> tuple[str, str]:
    try:
        parsed = urlsplit(value.strip())
    except ValueError as exc:
        raise InvalidRepositoryUrlError("Invalid GitHub repository URL.") from exc

    if (
        parsed.scheme != "https"
        or parsed.hostname not in _ALLOWED_HOSTS
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise InvalidRepositoryUrlError(
            "Only HTTPS public GitHub repository URLs are supported."
        )

    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) != 2 or not all(_SEGMENT_PATTERN.fullmatch(part) for part in parts):
        raise InvalidRepositoryUrlError(
            "Use a repository URL in the form https://github.com/{owner}/{repository}."
        )
    owner, repository = parts
    if repository.endswith(".git"):
        repository = repository[:-4]
    if not repository:
        raise InvalidRepositoryUrlError("Repository name is required.")
    return owner, repository


class GitHubService:
    def __init__(
        self,
        *,
        timeout_seconds: float = 20,
        max_archive_bytes: int | None = None,
        github_token: str = "",
    ) -> None:
        from app.config import get_settings

        self.timeout = httpx.Timeout(timeout_seconds)
        self.max_archive_bytes = (
            int(max_archive_bytes)
            if max_archive_bytes is not None
            else int(get_settings().max_archive_bytes)
        )
        self.github_token = github_token

    def _too_large_error(self) -> RepositoryTooLargeError:
        limit_mb = max(1, round(self.max_archive_bytes / (1024 * 1024)))
        return RepositoryTooLargeError(
            f"This repository archive exceeds the {limit_mb} MB beta size limit. Please try a smaller repository."
        )

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "ARCHON"}
        if self.github_token:
            headers["Authorization"] = f"Bearer {self.github_token}"
        return headers

    def _archive_headers(self) -> dict[str, str]:
        headers = {"User-Agent": "ARCHON"}
        if self.github_token:
            headers["Authorization"] = f"Bearer {self.github_token}"
        return headers

    def fetch_repository(self, url: str) -> GitHubRepository:
        owner, repository = parse_github_url(url)
        endpoint = f"https://api.github.com/repos/{owner}/{repository}"
        try:
            response = httpx.get(endpoint, headers=self._headers(), timeout=self.timeout)
        except httpx.HTTPError as exc:
            raise RepositoryNetworkError("Unable to reach the GitHub API.") from exc

        if response.status_code in {404, 451}:
            raise RepositoryNotFoundError("The public repository was not found.")
        if response.status_code == 403 and response.headers.get("x-ratelimit-remaining") == "0":
            return GitHubRepository(
                url=f"https://github.com/{owner}/{repository}",
                full_name=f"{owner}/{repository}",
                name=repository,
                owner=owner,
                description=None,
                default_branch="main",
                is_private=False,
                stars=0,
                forks=0,
                languages_url="",
                archive_url=f"https://codeload.github.com/{owner}/{repository}/zip/refs/heads/main",
                metadata_limited=True,
            )
        if response.status_code >= 400:
            raise RepositoryNetworkError(
                f"GitHub API request failed with status {response.status_code}."
            )

        try:
            try:
                payload = response.json()
            except ValueError as exc:
                raise RepositoryNetworkError("GitHub returned invalid repository data.") from exc
            return GitHubRepository(
                url=f"https://github.com/{owner}/{repository}",
                full_name=payload["full_name"],
                name=payload["name"],
                owner=payload["owner"]["login"],
                description=payload.get("description"),
                default_branch=payload["default_branch"],
                is_private=payload["private"],
                stars=payload["stargazers_count"],
                forks=payload["forks_count"],
                languages_url=payload["languages_url"],
                archive_url=f"https://codeload.github.com/{owner}/{repository}/zip/refs/heads/{payload['default_branch']}",
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise RepositoryNetworkError("GitHub returned an invalid repository response.") from exc

    def fetch_languages(self, repository: GitHubRepository) -> dict[str, int]:
        if repository.metadata_limited:
            return {}
        try:
            response = httpx.get(
                repository.languages_url,
                headers=self._headers(),
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise RepositoryNetworkError("Unable to fetch GitHub language data.") from exc
        if (
            response.status_code == 403
            and response.headers.get("x-ratelimit-remaining") == "0"
        ):
            # The archive still contains enough evidence for file-based language
            # detection, so an exhausted unauthenticated metadata quota should
            # not prevent repository analysis.
            return {}
        if response.status_code >= 400:
            raise RepositoryNetworkError("GitHub language data could not be retrieved.")
        try:
            payload = response.json()
        except ValueError as exc:
            raise RepositoryNetworkError("GitHub returned invalid language data.") from exc
        if not isinstance(payload, dict) or not all(
            isinstance(key, str) and isinstance(value, int)
            for key, value in payload.items()
        ):
            raise RepositoryNetworkError("GitHub returned invalid language data.")
        return payload

    def download_archive_to_file(
        self, repository: GitHubRepository, destination: Path
    ) -> Path:
        """Stream repository archive directly to disk while enforcing size limits during download."""
        archive_urls = [repository.archive_url]
        if repository.metadata_limited:
            archive_urls.append(
                f"https://codeload.github.com/{repository.owner}/{repository.name}/zip/refs/heads/master"
            )
        destination.parent.mkdir(parents=True, exist_ok=True)
        found = False
        for archive_url in archive_urls:
            try:
                with httpx.stream(
                    "GET",
                    archive_url,
                    headers=self._archive_headers(),
                    timeout=self.timeout,
                    follow_redirects=False,
                ) as response:
                    if response.status_code == 404:
                        continue
                    if response.status_code >= 400:
                        raise RepositoryNetworkError(
                            f"Repository archive download failed with status {response.status_code}."
                        )
                    content_length = response.headers.get("content-length")
                    if content_length:
                        try:
                            declared_size = int(content_length)
                        except ValueError as exc:
                            raise RepositoryNetworkError("GitHub returned an invalid archive size.") from exc
                        if declared_size > self.max_archive_bytes:
                            raise self._too_large_error()

                    received = 0
                    with destination.open("wb") as handle:
                        for chunk in response.iter_bytes(chunk_size=65_536):
                            if not chunk:
                                continue
                            received += len(chunk)
                            if received > self.max_archive_bytes:
                                raise self._too_large_error()
                            handle.write(chunk)
                    found = True
                    break
            except httpx.HTTPError as exc:
                destination.unlink(missing_ok=True)
                raise RepositoryNetworkError("Unable to download the GitHub repository.") from exc
            except BaseException:
                destination.unlink(missing_ok=True)
                raise

        if not found:
            destination.unlink(missing_ok=True)
            raise RepositoryNotFoundError("The repository archive was not found.")
        return destination

    def download_archive(self, repository: GitHubRepository) -> bytes:
        archive_urls = [repository.archive_url]
        if repository.metadata_limited:
            archive_urls.append(
                f"https://codeload.github.com/{repository.owner}/{repository.name}/zip/refs/heads/master"
            )
        for archive_url in archive_urls:
            try:
                with httpx.stream(
                    "GET",
                    archive_url,
                    headers=self._archive_headers(),
                    timeout=self.timeout,
                    follow_redirects=False,
                ) as response:
                    if response.status_code == 404:
                        continue
                    if response.status_code >= 400:
                        raise RepositoryNetworkError(
                            f"Repository archive download failed with status {response.status_code}."
                        )
                    content_length = response.headers.get("content-length")
                    if content_length:
                        try:
                            declared_size = int(content_length)
                        except ValueError as exc:
                            raise RepositoryNetworkError("GitHub returned an invalid archive size.") from exc
                        if declared_size > self.max_archive_bytes:
                            raise self._too_large_error()
                    buffer = io.BytesIO()
                    received = 0
                    for chunk in response.iter_bytes(chunk_size=65_536):
                        if not chunk:
                            continue
                        received += len(chunk)
                        if received > self.max_archive_bytes:
                            raise self._too_large_error()
                        buffer.write(chunk)
                    return buffer.getvalue()
            except httpx.HTTPError as exc:
                raise RepositoryNetworkError("Unable to download the GitHub repository.") from exc
        raise RepositoryNotFoundError("The repository archive was not found.")
