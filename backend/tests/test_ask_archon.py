import json
from types import SimpleNamespace

import pytest

from app.config import Settings
from app.services.ask_archon import AskGenerationError, answer_question, extract_source_snapshot
from app.services.repository_analyzer import analyze_repository
from app.services.github_service import GitHubRepository
from tests.test_repository_integration import make_intelligence_archive


class FakeModels:
    def __init__(self, payload: dict):
        self.payload = payload

    def generate_content(self, *, model: str, contents: str) -> SimpleNamespace:
        assert "VERIFIED EVIDENCE" in contents
        return SimpleNamespace(text=json.dumps(self.payload))


class FakeClient:
    def __init__(self, payload: dict):
        self.models = FakeModels(payload)


def metadata():
    repository = GitHubRepository(
        url="https://github.com/owner/repo",
        full_name="owner/repo",
        name="repo",
        owner="owner",
        description="Example",
        default_branch="main",
        is_private=False,
        stars=1,
        forks=2,
        languages_url="https://api.github.com/repos/owner/repo/languages",
        archive_url="https://codeload.github.com/owner/repo/zip/refs/heads/main",
    )
    return analyze_repository(repository, make_intelligence_archive(), {"Python": 100})


def test_ask_validates_source_citations():
    value = metadata()
    result = answer_question(
        value,
        value.intelligence,
        "How does run work?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "The function is defined in the service module.",
            "citations": [{"path": "app.py", "line_start": 3, "line_end": 4}],
            "evidence_sufficient": True,
            "confidence": 0.9,
        }),
    )
    assert result.citations[0].path == "app.py"
    assert result.citations[0].evidence_status == "evidence_backed"
    assert result.citations[0].evidence_ids
    assert result.citations[0].excerpt
    assert "app.py" in result.context_files


def test_ask_rejects_unverified_citations():
    value = metadata()
    with pytest.raises(AskGenerationError, match="outside the verified evidence"):
        answer_question(
            value,
            value.intelligence,
            "Where is auth?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Unknown.",
                "citations": [{"path": "missing.py", "line_start": 1, "line_end": 1}],
                "evidence_sufficient": False,
                "confidence": 0.1,
            }),
        )


def test_ask_downgrades_citation_without_overlapping_extracted_fact():
    value = metadata()
    result = answer_question(
        value,
        value.intelligence,
        "What is on the blank line?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "No behavior is established by this blank line.",
            "citations": [{"path": "app.py", "line_start": 3, "line_end": 3}],
            "evidence_sufficient": True,
            "confidence": 0.9,
        }),
    )

    assert result.citations[0].evidence_status == "source_location_only"
    assert result.citations[0].evidence_ids == []
    assert result.evidence_sufficient is False


def test_ask_route_uses_persisted_snapshot_without_network(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient

    import app.routes.repository as repository_routes
    from app.main import app
    from app.schemas.documentation import AskArchonResponse
    from app.services.ask_archon import extract_source_snapshot
    from app.services.documentation_store import DocumentationStore

    value = metadata()
    store = DocumentationStore(f"sqlite:///{tmp_path / 'ask-snapshot.db'}")
    files = extract_source_snapshot(make_intelligence_archive())
    store.save_analysis(value.full_name, value.model_dump(mode="json"))
    store.save_repository_snapshot(
        value.full_name, "fixture-fingerprint", value.model_dump(mode="json"), files
    )
    monkeypatch.delitem(repository_routes._analyses, value.full_name, raising=False)
    monkeypatch.setattr(repository_routes, "_analysis_store", store)

    class NoNetwork:
        def fetch_repository(self, *_args, **_kwargs):
            raise AssertionError("Q&A must not fetch the repository again")

        def download_archive(self, *_args, **_kwargs):
            raise AssertionError("Q&A must use the analyzed snapshot")

    received = {}

    def fake_answer(metadata, context, question, source_files, settings):
        received["question"] = question
        received["source_files"] = source_files
        return AskArchonResponse(
            answer="The source snapshot is available.",
            citations=[],
            evidence_sufficient=False,
            confidence=0.2,
            context_files=list(source_files),
        )

    monkeypatch.setattr(repository_routes, "_github", NoNetwork())
    monkeypatch.setattr(repository_routes, "answer_question", fake_answer)
    response = TestClient(app).post(
        "/api/repository/owner/repo/ask",
        json={"question": "Where is run defined?"},
    )

    assert response.status_code == 200
    assert received["question"] == "Where is run defined?"
    assert received["source_files"] == files
    assert "main.py" in received["source_files"]


def test_source_excerpt_endpoint_reads_bounded_snapshot(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient

    import app.routes.repository as repository_routes
    from app.main import app
    from app.services.documentation_store import DocumentationStore

    store = DocumentationStore(f"sqlite:///{tmp_path / 'source-excerpt.db'}")
    store.save_repository_snapshot(
        "owner/repo", "fixture", {"full_name": "owner/repo"},
        {"src/main.py": "first\nsecond\nthird\n"},
    )
    monkeypatch.setattr(repository_routes, "_analysis_store", store)

    response = TestClient(app).get(
        "/api/repository/owner/repo/source",
        params={"path": "src/main.py", "line_start": 2, "line_end": 2},
    )
    traversal = TestClient(app).get(
        "/api/repository/owner/repo/source",
        params={"path": "../main.py"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "path": "src/main.py",
        "line_start": 2,
        "line_end": 2,
        "total_lines": 3,
        "content": "second",
    }
    assert traversal.status_code == 400


def test_source_snapshot_redacts_secret_values_without_changing_line_count():
    import io
    import zipfile

    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr(
            "secret-fixture/config.py",
            "API_KEY = 'private-token-value'\n"
            "password: plaintext-password\n"
            "Authorization = 'Bearer ghp_abcdefghijklmnopqrstuvwxyz1234567890'\n"
            "print('normal source')\n",
        )

    snapshot = extract_source_snapshot(stream.getvalue())
    content = snapshot["config.py"]

    assert "private-token-value" not in content
    assert "plaintext-password" not in content
    assert "ghp_abcdefghijklmnopqrstuvwxyz1234567890" not in content
    assert "normal source" in content
    assert len(content.splitlines()) == 4


def test_ask_valid_citation_to_existing_evidence_id():
    value = metadata()
    run_ev = [e for e in value.intelligence.evidence if e.path == "app.py" and "function run" in e.description][0]
    result = answer_question(
        value,
        value.intelligence,
        "How does run work?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "The run function returns its input.",
            "citations": [
                {
                    "evidence_id": run_ev.id,
                    "path": "app.py",
                    "line_start": 4,
                    "line_end": 5,
                }
            ],
            "evidence_sufficient": True,
            "confidence": 0.95,
        }),
    )
    assert len(result.citations) == 1
    assert result.citations[0].path == "app.py"
    assert result.citations[0].evidence_status == "evidence_backed"
    assert run_ev.id in result.citations[0].evidence_ids
    assert result.evidence_sufficient is True


def test_ask_rejects_unknown_evidence_id():
    value = metadata()
    with pytest.raises(AskGenerationError, match="unknown or fabricated evidence ID"):
        answer_question(
            value,
            value.intelligence,
            "How does run work?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Fabricated citation.",
                "citations": [
                    {
                        "evidence_id": "evidence:fake_hallucinated_id",
                        "path": "app.py",
                        "line_start": 4,
                        "line_end": 5,
                    }
                ],
                "evidence_sufficient": True,
                "confidence": 0.95,
            }),
        )


def test_ask_rejects_mismatched_evidence_id_path():
    value = metadata()
    run_ev = [e for e in value.intelligence.evidence if e.path == "app.py" and "function run" in e.description][0]
    with pytest.raises(AskGenerationError, match="unknown or fabricated evidence ID"):
        answer_question(
            value,
            value.intelligence,
            "How does run work?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Mismatched path citation.",
                "citations": [
                    {
                        "evidence_id": run_ev.id,
                        "path": "main.py",
                        "line_start": 4,
                        "line_end": 5,
                    }
                ],
                "evidence_sufficient": True,
                "confidence": 0.95,
            }),
        )


def test_ask_rejects_invalid_line_range_inverted():
    value = metadata()
    with pytest.raises(AskGenerationError, match="invalid line numbers"):
        answer_question(
            value,
            value.intelligence,
            "How does run work?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Inverted lines.",
                "citations": [
                    {
                        "path": "app.py",
                        "line_start": 5,
                        "line_end": 3,
                    }
                ],
                "evidence_sufficient": True,
                "confidence": 0.95,
            }),
        )


def test_ask_rejects_off_by_one_line_number_out_of_bounds():
    value = metadata()
    with pytest.raises(AskGenerationError, match="invalid line numbers"):
        answer_question(
            value,
            value.intelligence,
            "How does run work?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Out of bounds.",
                "citations": [
                    {
                        "path": "app.py",
                        "line_start": 5,
                        "line_end": 6,
                    }
                ],
                "evidence_sufficient": True,
                "confidence": 0.95,
            }),
        )


def test_ask_deduplicates_duplicate_citations():
    value = metadata()
    result = answer_question(
        value,
        value.intelligence,
        "How does run work?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "Deduplicated citations.",
            "citations": [
                {"path": "app.py", "line_start": 4, "line_end": 5},
                {"path": "app.py", "line_start": 4, "line_end": 5},
            ],
            "evidence_sufficient": True,
            "confidence": 0.9,
        }),
    )
    assert len(result.citations) == 1
    assert result.citations[0].path == "app.py"
    assert result.citations[0].line_start == 4
    assert result.citations[0].line_end == 5


def test_ask_supports_multiple_source_files():
    value = metadata()
    result = answer_question(
        value,
        value.intelligence,
        "How do run and start interact?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "start in main.py calls run in app.py.",
            "citations": [
                {"path": "app.py", "line_start": 4, "line_end": 5},
                {"path": "main.py", "line_start": 7, "line_end": 8},
            ],
            "evidence_sufficient": True,
            "confidence": 0.95,
        }),
    )
    assert len(result.citations) == 2
    paths = {c.path for c in result.citations}
    assert paths == {"app.py", "main.py"}
    assert all(c.evidence_status == "evidence_backed" for c in result.citations)
    assert result.evidence_sufficient is True


def test_ask_handles_no_citations_gracefully():
    value = metadata()
    result = answer_question(
        value,
        value.intelligence,
        "What is the celestial orbit?",
        make_intelligence_archive(),
        Settings(gemini_api_key="test-key"),
        FakeClient({
            "answer": "The repository does not contain information about celestial orbits.",
            "citations": [],
            "evidence_sufficient": False,
            "confidence": 0.05,
        }),
    )
    assert result.citations == []
    assert result.evidence_sufficient is False
    assert "celestial" in result.answer


def test_ask_rejects_malformed_citation_structure():
    value = metadata()
    with pytest.raises(AskGenerationError, match="invalid Ask ARCHON response"):
        answer_question(
            value,
            value.intelligence,
            "Where is run?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Malformed citations.",
                "citations": "not-a-list",
                "evidence_sufficient": True,
                "confidence": 0.9,
            }),
        )


def test_ask_handles_evidence_truncation_within_budget():
    from app.services.ask_archon import build_ask_prompt
    value = metadata()
    files = extract_source_snapshot(make_intelligence_archive())
    res = build_ask_prompt(value, value.intelligence, "How does run work?", files, max_chars=4000)
    prompt = res[0]
    assert "VERIFIED EVIDENCE" in prompt
    # The prompt includes the instructions template plus bounded evidence serialized under max_chars
    evidence_part = prompt.split("VERIFIED EVIDENCE:\n", 1)[1]
    assert len(evidence_part) <= 4000


def test_ask_repository_specific_context_isolation():
    value = metadata()
    with pytest.raises(AskGenerationError, match="outside the verified evidence"):
        answer_question(
            value,
            value.intelligence,
            "What about other repo files?",
            make_intelligence_archive(),
            Settings(gemini_api_key="test-key"),
            FakeClient({
                "answer": "Cross-repo attempt.",
                "citations": [
                    {"path": "secret_other_repo/internal.py", "line_start": 1, "line_end": 1}
                ],
                "evidence_sufficient": False,
                "confidence": 0.1,
            }),
        )
