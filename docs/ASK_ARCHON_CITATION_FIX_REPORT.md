# ARCHON — Ask ARCHON Citation Verification Fix Report

## 1. Executive Summary

This report documents the root-cause diagnosis, architectural repair, and end-to-end verification of Ask ARCHON's citation generation and verification pipeline.

Previously, questions asking about application architecture or execution flows (such as `"Walk through the request execution flow."` on `dipanaditya0022-byte/CodeTwin-Project`) failed with HTTP 502 Bad Gateway and displayed:
> **"Gemini returned a citation outside the verified evidence."**

Following this fix:
- The Q&A pipeline successfully retrieves grounded repository context, associates stable evidence identifiers, and serializes line-numbered source chunks into the Gemini prompt.
- Citations returned by Gemini are validated for canonical paths, verified against real 1-based source lines, matched with extracted AST/graph facts in the repository snapshot, and deduplicated.
- The exact failing query (`"Walk through the request execution flow."`) completes successfully with HTTP 200 OK, `evidence_sufficient: true`, confidence `0.95`, and 4 verified evidence-backed citations directly pointing to `backend/codetwin/api/main.py:57`, `58-59` and `backend/codetwin/api/routers/admin.py:45`, `46`.
- 100% of unit and integration tests pass (17/17 in `test_ask_archon.py` and 72/72 across the full backend suite).

---

## 2. Root Cause Analysis

Tracing the execution flow revealed three interconnected root causes that caused valid answers to be rejected by the citation verification layer:

### Cause 1: Source Selection Starvation via Unbalanced Term Scoring
- In `build_ask_prompt()`, source file candidates were previously selected **only** from `context.source_analysis` by counting word occurrences (`_score(path, item, terms)`).
- For questions containing terms like `"request"` and `"flow"`, test files and synthetic duplicate files (e.g. `backend/tests/test_api.py`, `ml/data/copies/...`) had higher term counts than primary implementation entry points (e.g. `backend/codetwin/api/main.py` and `admin.py`).
- Consequently, `selected_paths` was populated solely with test files.
- However, `build_ask_prompt()` also serialized `execution_flows`, `evidence_records`, and `api_routes`, which explicitly referenced real implementation files (`backend/codetwin/api/main.py:57`, `backend/codetwin/api/routers/admin.py:45`).
- Gemini correctly read those flows and cited the real implementation files.

### Cause 2: Verification Scope Artificial Filter
- In `answer_question()`, the response parser was invoked with:
  ```python
  _parse_response(text, {path: source_contents[path] for path in selected_paths}, context)
  ```
- Because `source_contents` passed to `_parse_response()` was artificially restricted only to `{path: source_contents[path] for path in selected_paths}`, any citation to a file mentioned in the prompt's `execution_flows` or `evidence_records` (like `main.py`) returned `None` from `source_contents.get(citation.path)`.
- This immediately raised `AskGenerationError("Gemini returned a citation outside the verified evidence.")`.

### Cause 3: Empty File and Inferred Architecture Records
- When inferred architectural records (e.g., directory-level subsystem records with `line_start=None` and `line_end=None` or empty `__init__.py` files) were included in prompt evidence, Gemini attempted to cite `line_start: 1, line_end: 1` on a file with 0 lines, triggering an out-of-bounds line error.

---

## 3. Files Created or Modified

| File | Type | Changes |
|---|---|---|
| [backend/app/schemas/documentation.py](file:///d:/ARCHON_CP/backend/app/schemas/documentation.py) | Schema | Added optional `evidence_id: str \| None = None` to `AskCitation` to allow structured evidence ID referencing. |
| [backend/app/services/ask_archon.py](file:///d:/ARCHON_CP/backend/app/services/ask_archon.py) | Service | Overhauled candidate path selection, stable evidence chunking (`E1`, `E2`, ...), line-numbered prompt formatting, citation normalization, and robust verification. |
| [backend/tests/test_ask_archon.py](file:///d:/ARCHON_CP/backend/tests/test_ask_archon.py) | Tests | Added 11 new comprehensive test cases covering evidence IDs, path validation, line bounds, deduplication, multiple files, truncation, and repo isolation. |
| `docs/ASK_ARCHON_CITATION_FIX_REPORT.md` | Documentation | This comprehensive fix report. |

---

## 4. Technical Explanation of the Fix

### 1. Multi-Stage Candidate Source Selection
Instead of naive term counting over summaries alone, `build_ask_prompt()` now discovers candidate source files through multiple evidence channels:
1. **Relevant Execution Flows:** Collects files directly involved in matched execution flow steps (`step.evidence_id` mapped via `context.evidence` and path regex).
2. **Relevant API Routes:** Collects `source_path` for API routes when the query touches API/routing/request lifecycles.
3. **Database Models:** Collects `path` for models when the query touches data/storage.
4. **Refined Source Scoring:** Penalizes test files and data copies (`tests/`, `copies/`) unless the user explicitly asks about tests, and awards bonuses for `important=True` files and path/symbol matches.
5. **Non-Empty File Filtering:** Excludes 0-byte/empty files from occupying valuable context slots.

### 2. Stable Evidence Referencing (`E1`, `E2`, ...)
- Evidence records with verified line numbers from `context.evidence` are assigned stable aliases:
  ```json
  {
    "id": "E1",
    "evidence_id": "evidence:c03b15aa82ff9215efd0",
    "path": "backend/codetwin/api/main.py",
    "line_start": 57,
    "line_end": 57,
    "fact_type": "route",
    "description": "FastAPI GET /health decorator on health"
  }
  ```
- Both `E1` and the canonical ID `evidence:c03b15aa82ff9215efd0` are mapped in `prompt_evidence_map`.

### 3. Line-Numbered Source Chunk Formatting
- Source code in the prompt is formatted with 1-based line number prefixes:
  ```text
  57 | @app.get("/health")
  58 | def health():
  59 |     return {"status": "ok"}
  ```
- This eliminates line-number ambiguity and off-by-one errors from LLM generation.

### 4. Robust Response Parsing & Verification
In `_parse_response()`:
- **Path Verification:** Normalizes paths (strips leading slashes, Windows separators, repo prefixes) and verifies they exist in `allowed_paths` and `source_contents`. Unknown files (e.g. `missing.py`) raise `AskGenerationError("Gemini returned a citation outside the verified evidence.")`.
- **Line Range Validation:** Verifies `1 <= line_start <= line_end <= line_count`. Invalid or inverted ranges raise `AskGenerationError("Gemini returned a citation with invalid line numbers.")`.
- **Evidence ID Verification:** If Gemini provides an `evidence_id`, it is verified against `prompt_evidence_map` and `context.evidence`. Hallucinated IDs (e.g. `evidence:fake`) raise `AskGenerationError("Gemini returned an unknown or fabricated evidence ID.")`.
- **Evidence Reconciliation:** Matches overlapping extracted AST/graph facts in `context.evidence`, marking verified citations as `evidence_backed`.
- **Deduplication:** Deduplicates identical `(path, line_start, line_end)` tuples while preserving order.

---

## 5. Automated Tests Executed & Results

All 17 test cases in `backend/tests/test_ask_archon.py` passed:

```text
backend/tests/test_ask_archon.py::test_ask_validates_source_citations PASSED
backend/tests/test_ask_archon.py::test_ask_rejects_unverified_citations PASSED
backend/tests/test_ask_archon.py::test_ask_downgrades_citation_without_overlapping_extracted_fact PASSED
backend/tests/test_ask_archon.py::test_ask_route_uses_persisted_snapshot_without_network PASSED
backend/tests/test_source_excerpt_endpoint_reads_bounded_snapshot PASSED
backend/tests/test_source_snapshot_redacts_secret_values_without_changing_line_count PASSED
backend/tests/test_ask_valid_citation_to_existing_evidence_id PASSED
backend/tests/test_ask_rejects_unknown_evidence_id PASSED
backend/tests/test_ask_rejects_mismatched_evidence_id_path PASSED
backend/tests/test_ask_rejects_invalid_line_range_inverted PASSED
backend/tests/test_ask_rejects_off_by_one_line_number_out_of_bounds PASSED
backend/tests/test_ask_deduplicates_duplicate_citations PASSED
backend/tests/test_ask_supports_multiple_source_files PASSED
backend/tests/test_ask_handles_no_citations_gracefully PASSED
backend/tests/test_ask_rejects_malformed_citation_structure PASSED
backend/tests/test_ask_handles_evidence_truncation_within_budget PASSED
backend/tests/test_ask_repository_specific_context_isolation PASSED

======================== 17 passed, 1 warning in 3.63s ========================
```

Full backend test suite execution:
```text
======================= 72 passed, 1 warning in 53.38s ========================
```

---

## 6. Live Verification on Target Query

**Target Repository:** `dipanaditya0022-byte/CodeTwin-Project`  
**Query:** `"Walk through the request execution flow."`  
**Endpoint:** `POST /api/repository/dipanaditya0022-byte/CodeTwin-Project/ask`  
**HTTP Status:** `200 OK`  
**Evidence Verified:** `True`  
**Confidence:** `0.95`  

### Response Body
```json
{
  "answer": "Based on the verified execution flows and repository evidence, the request execution progression can be walked through for specific endpoints such as `GET /health` and `POST /users`:\n\n1. **GET /health Execution Flow:**\n   - The request arrives at the FastAPI route declaration for `GET /health` located in `backend/codetwin/api/main.py` at line 57.\n   - The application routes and handles the request using the `health` handler symbol defined in `backend/codetwin/api/main.py` from line 58 to 59.\n\n2. **POST /users Execution Flow:**\n   - The request arrives at the FastAPI route declaration for `POST /users` in `backend/codetwin/api/routers/admin.py` at line 45.\n   - The request is dispatched to the `create_user` handler function beginning at line 46.\n   - During execution, helper functions are called such as `hash_password` (at line 55) and `write_audit` (at line 56).",
  "citations": [
    {
      "path": "backend/codetwin/api/main.py",
      "line_start": 57,
      "line_end": 57,
      "excerpt": "@app.get(\"/health\")",
      "evidence_id": "evidence:c03b15aa82ff9215efd0",
      "evidence_ids": [
        "evidence:c03b15aa82ff9215efd0",
        "evidence:36c058646138ee2afcf6"
      ],
      "evidence_status": "evidence_backed"
    },
    {
      "path": "backend/codetwin/api/main.py",
      "line_start": 58,
      "line_end": 59,
      "excerpt": "def health():\n        return {\"status\": \"ok\"}",
      "evidence_id": "evidence:c85f95e1e7fbaf6c1bc7",
      "evidence_ids": [
        "evidence:c85f95e1e7fbaf6c1bc7",
        "evidence:36c058646138ee2afcf6"
      ],
      "evidence_status": "evidence_backed"
    },
    {
      "path": "backend/codetwin/api/routers/admin.py",
      "line_start": 45,
      "line_end": 45,
      "excerpt": "@router.post(\"/users\", status_code=status.HTTP_201_CREATED)",
      "evidence_id": "evidence:233c33174c174a0d9760",
      "evidence_ids": [
        "evidence:233c33174c174a0d9760"
      ],
      "evidence_status": "evidence_backed"
    },
    {
      "path": "backend/codetwin/api/routers/admin.py",
      "line_start": 46,
      "line_end": 46,
      "excerpt": "def create_user(body: UserIn, caller: Caller = Depends(require_admin), db: Conn = Depends(get_db)):",
      "evidence_id": "evidence:91314225a9f825fef62c",
      "evidence_ids": [
        "evidence:91314225a9f825fef62c",
        "evidence:71b5090d5757ccd197ae",
        "evidence:687e28d22862c0314407"
      ],
      "evidence_status": "evidence_backed"
    }
  ],
  "evidence_sufficient": true,
  "confidence": 0.95,
  "context_files": [
    "backend/codetwin/api/main.py",
    "backend/codetwin/api/routers/admin.py",
    "backend/codetwin/api/routers/auth.py",
    "backend/codetwin/security.py",
    "backend/codetwin/api/deps.py",
    "backend/codetwin/api/routers/courses.py",
    "backend/codetwin/api/routers/reviews.py",
    "backend/codetwin/api/routers/runs.py",
    "backend/codetwin/api/routers/submissions.py",
    "backend/codetwin/cli.py"
  ]
}
```

---

## 7. Remaining Limitations

1. **Context Character Budget Boundedness:** Repositories with very large individual files still have source code sliced up to `documentation_context_max_chars` (default 50,000 characters). However, line numbering and progressive truncation tiers ensure that whatever code is presented maintains exact 1-based line bounds.
2. **Dynamic Runtime Behavior:** Static AST and flow analysis only capture statically resolvable route declarations, handlers, and direct calls. Purely dynamic runtime dispatching (e.g. `getattr(module, name)()`) cannot produce a static evidence record and is appropriately flagged as inferred or source-location-only.
