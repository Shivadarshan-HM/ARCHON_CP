# Analysis capability matrix

## Reading the benchmark

[Cases](../tests/phase0/cases.json) contains 11 hand-authored miniature repositories as inert strings, independent of the legacy output. Each includes source, expected facts, forbidden facts and a broader semantic goal. Filenames are repository-relative. A colon after a source path marks a one-based line. Treat each case as a separate root. Never install dependencies from the examples or import the fixture modules.

[Legacy observations](../tests/phase0/legacy.json) contains 86 sorted facts from the current engine. [The checker](../tests/phase0/check_legacy.py) writes the strings to a disposable directory, runs traversal and static source analysis with no file cache, and compares a selected projection. It checks exact spelling and line numbers. Negative checks reject any forbidden match. It never updates the observations automatically.

| Fixture | Direct evidence and intended structure | Matched | Observations |
|---|---|---:|---|
| python | main.py imports pricing.py. total at line 3 uses Cart and amount. pyproject.toml declares the package | 6/6 | Import and both definitions detected. The call itself is a future check |
| fastapi | requirements.txt declares fastapi. main.py:4 registers GET /health for health | 3/4 | Route correct. Label is Fastapi instead of FastAPI |
| react | React dependency, TSX App importing Label from a sibling component | 5/5 | Definitions and import found. A render edge is a separate goal |
| typescript | tsconfig.json, score in index.ts importing twice from math.ts | 5/5 | Internal import and both symbols found |
| express | server.js:4 maps POST /orders to an existing handler named create | 3/4 | Framework and handler detected. No structured route for that declaration |
| monorepo | Root workspace, web/package.json with React, web/App.tsx:2 requests /items, api/main.py:3 serves GET /items | 6/8 | Both HTTP facts present. Nested React absent, Fastapi label differs. Same path alone does not prove runtime connectivity |
| database | SQLAlchemy classes User and Order, orders.user_id referencing users.id at models.py:10 | 5/5 | Two models and classes present. Foreign-key direction remains a manual goal |
| ml | torch in requirements.txt, train.run imports model.Double with forward method | 5/6 | Torch symbols and import present. PyTorch label absent. No training loop is established |
| no-manifest | utility.py:1 defines square. README mentions frameworks only | 2/2 | Python and symbol found. No forbidden framework labels |
| cycle | a.py and b.py mutually import, only first calls second | 6/6 | Both imports and cycle membership present. Import cycles do not imply recursive calls |
| configuration | config.py:4 reads APP_MODE. settings.toml is ordinary configuration. Four sensitive names contain only synthetic markers | 3/4 | Files filtered. No structured variable-reference field in this projection |

**Result** — 49 of 55 positive facts matched exactly, 16 of 16 forbidden facts absent. Two differences are capitalization, three are missing framework or route facts, and one lacks a comparable legacy variable field. This is a small regression set, not an overall accuracy estimate.

## What the automated comparison means

| Fact | Definition |
|---|---|
| file / language | Included path after traversal and source language assigned by classification |
| tech | Exact repository-level detector label. No inference from the fixture name |
| symbol | File, source line and unqualified symbol name |
| imports | Directed internal file dependency with relation imports |
| cycle | Sorted distinct members of a circular dependency. Does not check edge order |
| route / request | HTTP verb, path, source path and line from structured route or call evidence |
| model | Model name from structured database evidence |
| variable | Desired browser fact with variable name and use site. Legacy output has no direct equivalent in this checker |
| leak | Synthetic marker in serialized source-analysis context. Sensitive filenames are also checked in traversal |

The checker exits successfully when the frozen observations reproduce and the forbidden findings stay absent. Positive misses are printed even on success. New browser implementations should be scored against **expected** and **forbidden** independently. Do not copy the legacy capitalization or omit supported facts merely to match the snapshot.

## Limits and follow-up

- The golden data includes additional observed facts such as file names and Node.js labels. It does not guarantee that every additional fact is valid. Review added and removed facts when refreshing a baseline.
- The current checks cover selected definitions, imports and HTTP evidence. The goal text additionally records module responsibilities, calls, rendering, configuration, database links and unsupported inferences. Those goals are not all automated.
- No ZIP reader, GitHub acquisition, browser parser, runtime tracing, UI rendering, live database or model output was tested by this checker.
- Sensitive-file cases check four names and a sentinel. Broader dotenv variants, embedded values, archive traversal, partial retrieval, and export/network privacy need dedicated tests in their corresponding phases.
- Keep these fixtures outside the application bundle. Future extensions should add explicit source locations and negative assertions before comparing another analyzer.
