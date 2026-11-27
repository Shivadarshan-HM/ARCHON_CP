# ARCHON

ARCHON will analyze public GitHub repositories and generate technical
documentation with AI. This repository currently contains only the initial
frontend and backend setup; analysis, cloning, authentication, and document
generation are intentionally not implemented.

## Stack

- Frontend: React, Vite, TypeScript, Tailwind CSS, React Router, Axios, Lucide React
- Backend: FastAPI, Uvicorn, Pydantic, GitPython, Python-dotenv
- AI (planned): Google Gemini API via the official Google Gen AI Python SDK
- Database (planned): SQLite

## Structure

```text
frontend/   React + Vite application
backend/    FastAPI application and tests
docs/       Project documentation
```

## Setup on Windows PowerShell

### Frontend

```powershell
Set-Location .\frontend
Copy-Item .env.example .env
npm install
npm run dev
```

The frontend runs at `http://localhost:5173`.

### Backend

```powershell
Set-Location .\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
Copy-Item .env.example .env
python -m pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API runs at `http://localhost:8000`. Verify it with:

```powershell
Invoke-WebRequest http://localhost:8000/api/health
```

Run backend tests with `python -m pytest`. No API key is required for the
initial health endpoint.

## Repository integration (Phase 2)

The backend accepts public HTTPS GitHub repository URLs:

```powershell
$body = @{ url = "https://github.com/psf/requests" } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/api/repository/analyze `
  -Method Post -ContentType "application/json" -Body $body
```

Available endpoints are `POST /api/repository/analyze`,
`GET /api/repository/{id}`, and `GET /api/repository/{id}/structure`.
Archives are inspected in a temporary directory, with binary, sensitive,
oversized, and unsafe archive entries excluded or rejected. Repository code is
never executed.

Phase 3 adds repository intelligence endpoints:

- `GET /api/repository/{owner}/{repository}/source-analysis`
- `GET /api/repository/{owner}/{repository}/dependencies`
- `GET /api/repository/{owner}/{repository}/graph`
- `GET /api/repository/{owner}/{repository}/context`

These endpoints expose statically extracted symbols, imports, internal and
external dependency edges, likely entry points, evidence-based layers, and
React Flow-compatible graph nodes and edges. Source parsing is conservative:
unsupported files and unparseable source are not treated as evidence, and no
repository code is imported or executed.

## Documentation generation (Phase 4)

Set the Gemini key only in a local, ignored `backend/.env` file:

```powershell
Set-Location .\backend
Copy-Item .env.example .env
notepad .env
```

Set `GEMINI_API_KEY` in that file. `GEMINI_MODEL`,
`GEMINI_TIMEOUT_SECONDS`, and `DOCUMENTATION_CONTEXT_MAX_CHARS` are also
configurable there. Never put the key in frontend files or commit it.

After starting the backend, generate documentation for a public repository:

```powershell
$body = @{ repository_url = "https://github.com/psf/requests" } | ConvertTo-Json
$result = Invoke-RestMethod http://localhost:8000/api/documentation/generate `
  -Method Post -ContentType "application/json" -Body $body
$result.id
Invoke-WebRequest "http://localhost:8000/api/documentation/$($result.id)/download" `
  -OutFile .\archon-docs.zip
```

Generated documents and repository analysis metadata are stored in SQLite.
Automated tests mock Gemini and do not consume API quota. A real generation
requires a valid key and is not claimed by this setup documentation.
