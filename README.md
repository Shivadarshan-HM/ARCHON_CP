# ARCHON

Explore a public GitHub repository, ZIP or project folder in your browser. Follow internal imports, inspect definitions and check source evidence in a temporary session. GitHub mode contacts GitHub directly. Local projects stay on the device.

## Browser quickstart

The local home page opens the ARCHON introduction. Choose **Analyze a repo** to enter the workspace, or go straight to `/index.html` for the local-only launcher. The standalone [landing page](frontend/browser/landing.html) uses the supplied remote CloudFront video and poster and the Sora font from Google. The analyzer loads none of these assets.

Use Node.js 20.20.2 or a compatible newer release and npm. Run these commands from the repository root in a fresh checkout.

```powershell
npm run setup:browser
npm run dev
```

Open http://127.0.0.1:5173/. The setup command installs the two locked dependency trees in phase1 and frontend. It replaces existing node_modules in those directories, so skip it when the dependencies are already installed. Development rebuilds browser source changes. Refresh the page to load a new build.

For a production-style preview, run `npm run build` and `npm run preview`, then open http://127.0.0.1:4180/. Serve only **frontend/browser/dist** from the site root. The launcher and local analysis need no login, database, API key, queue or application server. A static HTTP origin is required for workers and WebAssembly. The build does not provide an offline service worker.

Try [the example ZIP](phase1/example.zip). Reload or clear to discard the current project. Old workspace links offer to reopen the input. Saved backend snapshots are not imported. [Browser guide](frontend/browser/README.md) · [Phase 7 verification](docs/PHASE7_STATIC_RUNTIME.md)

## Final verification and privacy

Run `npm run test:final` with the browser dependencies installed and Chrome available. This builds the static app, runs the browser unit tests, checks privacy with synthetic input and verifies a clean build without service settings. Use `npm run test:privacy` to check an existing build. See the [Phase 32 report](docs/PHASE32_FINAL_REPORT.md) for the extended test matrix and limitations.

Use a local ZIP or folder to keep the analysis on your device. Public GitHub mode sends repository requests to GitHub when you submit a URL. ARCHON keeps the current analysis in memory. Clear session or reload to discard it. Copies and downloaded reports you choose to save remain under your control. Review them before sharing. Optional local AI may require a browser-managed model download.

## Contributor walkthrough

Open the [parcel demo ZIP](docs/parcel-demo.zip) with **Choose ZIP**. Follow the [illustrated walkthrough](docs/CONTRIBUTOR_DEMO.md) to trace a delivery estimate from its API route to the affected test and export your findings. Use **Jump to** and **Go** to move between workspace sections.

## Legacy reference

The previous application is still available from frontend using `npm run dev:legacy`, `npm run build:legacy` and `npm run preview:legacy`. It has separate service and environment requirements. Its build output stays in frontend/dist. The historical instructions below belong to that implementation. Use the explicit legacy scripts in place of its old frontend commands.

<details>
<summary>Original project notes and backend setup</summary>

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

</details>
