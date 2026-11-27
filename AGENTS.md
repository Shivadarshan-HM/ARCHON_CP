## AI-Based GitHub Repository Documentation Generator

## 1. Project Overview

You are developing **ARCHON**, a BTech college-level software project.

ARCHON is an AI-powered GitHub Repository Documentation Generator that automatically analyzes a GitHub repository and generates meaningful technical documentation.

The system should help developers understand unfamiliar codebases without manually reading every file.

### Core Workflow

1. User enters a public GitHub repository URL.
2. Backend validates the URL and fetches the repository.
3. System analyzes its directory structure and source code.
4. System identifies programming languages, frameworks, dependencies and important files.
5. AI generates documentation using the extracted repository information.
6. User views, copies and downloads the generated documentation.

**Primary objective:** Build a functional, reliable and professionally presented college project.

---

## 2. Project Scope

Implement the following core features.

### Feature 1: GitHub Repository Integration
- Accept public GitHub repository URLs.
- Validate repository URLs.
- Fetch repository metadata.
- Clone or download repository contents.
- Handle invalid URLs, unavailable repositories and network errors.
- Never execute downloaded repository code.

### Feature 2: Repository Structure Analysis
Analyze the repository to identify:
- Root directory structure.
- Important folders and files.
- Programming languages.
- Frameworks and libraries.
- Dependency files.
- Configuration files.
- Entry-point files.
- Existing README and documentation.

Generate a structured representation of the repository.

### Feature 3: Technology Stack Detection

Automatically detect technologies using repository evidence.

Examples:
- Python: requirements.txt, pyproject.toml
- JavaScript: package.json
- TypeScript: tsconfig.json
- Java: pom.xml, build.gradle
- React: package.json dependencies
- Next.js: package.json dependencies and configuration
- FastAPI: Python dependencies and imports

Do not claim a framework is used without sufficient evidence.

### Feature 4: AI Documentation Generation

Use the Gemini API to generate the following documents:

1. README.md
2. PROJECT_OVERVIEW.md
3. ARCHITECTURE.md
4. INSTALLATION.md
5. API_DOCUMENTATION.md (when applicable)
6. CODE_EXPLANATION.md

Requirements:
- Generate content from actual repository evidence.
- Do not invent API endpoints, features, dependencies or configurations.
- Clearly mention when information is unavailable.
- Include relevant file paths.
- Produce properly formatted Markdown.
- Keep documentation understandable for beginner developers.

### Feature 5: Code Explanation

Allow users to select important source files and generate explanations.

Each explanation should cover:
- Purpose of the file.
- Important functions and classes.
- Inputs and outputs, where identifiable.
- Dependencies and imports.
- Relationship with other files.
- Important implementation logic.

Use Python AST for Python source analysis where appropriate. Use language-aware parsing or conservative text-based analysis for other languages.

### Feature 6: Documentation Viewer and Export

Users should be able to:
- Preview generated Markdown.
- Switch between generated documents.
- Copy documentation.
- Download individual Markdown files.
- Download all generated documents as a ZIP archive.

---

## 3. Technology Stack

Use the following stack unless an existing project implementation requires a justified change.

### Frontend
- React
- Vite
- TypeScript
- Tailwind CSS
- Lucide Icons
- React Router
- Markdown rendering library

### Backend
- Python
- FastAPI
- GitPython
- Pydantic
- Python AST

### AI
- Google Gemini API
- Official Google Gen AI SDK for Python

### Storage
- Local filesystem for temporary repository processing.
- SQLite for optional repository analysis history.

Do not introduce unnecessary databases or infrastructure.

---

## 4. Application Architecture

Use a modular monolithic architecture.

Suggested backend structure:

```text
backend/
├── app/
│   ├── main.py
│   ├── config.py
│   ├── routes/
│   │   ├── repository.py
│   │   ├── analysis.py
│   │   └── documentation.py
│   ├── services/
│   │   ├── github_service.py
│   │   ├── repository_analyzer.py
│   │   ├── tech_detector.py
│   │   ├── code_analyzer.py
│   │   └── documentation_generator.py
│   ├── models/
│   ├── schemas/
│   └── utils/
├── tests/
├── requirements.txt
└── .env.example
```

Suggested frontend structure:

```text
frontend/
├── src/
│   ├── components/
│   ├── pages/
│   ├── layouts/
│   ├── services/
│   ├── hooks/
│   ├── types/
│   ├── utils/
│   └── App.tsx
├── public/
└── package.json
```

Adapt this structure to the existing repository rather than duplicating or replacing working code unnecessarily.

---

## 5. Backend API Requirements

Implement the following API endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /api/repository/analyze | Start repository analysis |
| GET | /api/repository/{id} | Get analysis details |
| GET | /api/repository/{id}/structure | Get repository structure |
| POST | /api/documentation/generate | Generate documentation |
| GET | /api/documentation/{id} | Retrieve generated documents |
| GET | /api/documentation/{id}/download | Download documentation ZIP |
| POST | /api/code/explain | Explain selected source file |

Use proper request validation, response schemas and HTTP status codes.

Keep processing logic outside route handlers.

---

## 6. Frontend Design Requirements

The interface must look like a real developer tool, not a generic AI-generated dashboard.

### Design Direction

- Premium developer-tool aesthetic.
- Minimal and modern.
- Clean typography.
- Strong visual hierarchy.
- Professional spacing.
- Dark theme as the primary direction.
- Subtle animations only when useful.
- Responsive desktop and mobile layouts.

### Required Pages

**1. Landing Page**
- ARCHON branding.
- Clear product description.
- GitHub repository URL input.
- Analyze Repository CTA.
- Feature overview.
- How It Works section.

**2. Analysis Dashboard**
- Repository name and metadata.
- Language distribution.
- Detected technology stack.
- Repository structure.
- Analysis progress and status.

**3. Documentation Workspace**
- Sidebar containing generated documents.
- Markdown preview.
- Copy button.
- Download button.
- Code explanation section.

### UX Requirements

- Show meaningful loading states.
- Provide clear error messages.
- Prevent duplicate submissions.
- Show analysis progress where possible.
- Never display fake analysis results.
- Ensure all buttons and interactions work.

---

## 7. Security and Reliability

Security is mandatory, even for a college project.

- Validate GitHub URLs and restrict fetching to approved GitHub repository hosts.
- Prevent SSRF and arbitrary URL fetching.
- Never execute repository scripts or binaries.
- Reject excessively large repositories and files.
- Set processing timeouts.
- Ignore binary files and sensitive files.
- Never expose API keys in frontend code.
- Store credentials in environment variables.
- Exclude .env files and secrets from AI prompts.
- Sanitize repository content before rendering Markdown.
- Clean temporary cloned repositories after processing.
- Handle Gemini API failures and rate limits gracefully.

---

## 8. AI Generation Guidelines

The AI must work with actual extracted repository information.

Use this pipeline:

```text
GitHub Repository
       |
       v
Repository Fetcher
       |
       v
File Structure Analyzer
       |
       v
Technology Detector
       |
       v
Source Code Analyzer
       |
       v
Structured Repository Context
       |
       v
Gemini API
       |
       v
Documentation Generator
       |
       v
Markdown Preview and Export
```

Important:
- Do not send an entire large repository blindly to the LLM.
- Filter relevant files.
- Limit file sizes and context.
- Use structured prompts for each document.
- Preserve source file references.
- Clearly distinguish detected facts from AI-generated interpretations.
- Never fabricate implementation details.

---

## 9. Development Workflow

Follow this implementation sequence.

### Phase 1 — Project Inspection
- Inspect the existing repository.
- Understand its current frontend and backend.
- Identify existing functionality.
- Identify missing dependencies.
- Prepare an implementation plan.
- Do not overwrite existing working code.

### Phase 2 — Backend Foundation
- Configure FastAPI.
- Create API routes and schemas.
- Implement GitHub repository fetching.
- Add repository validation.
- Test basic repository fetching.

### Phase 3 — Repository Intelligence
- Implement directory traversal.
- Implement language detection.
- Implement technology detection.
- Extract dependency information.
- Identify important source files.
- Generate structured repository context.

### Phase 4 — AI Integration
- Configure Gemini API.
- Implement documentation generation.
- Implement code explanation.
- Add error handling and context limits.
- Validate AI output.

### Phase 5 — Frontend Development
- Build the landing page.
- Build the analysis dashboard.
- Build the documentation workspace.
- Connect frontend to backend.
- Implement loading, error and success states.

### Phase 6 — Testing and Integration
- Test public GitHub repositories.
- Test invalid repository URLs.
- Test repositories with different programming languages.
- Test missing dependency files.
- Test AI API failures.
- Test documentation exports.
- Test responsive layouts.

### Phase 7 — Finalization
- Fix integration issues.
- Remove unused code.
- Prepare README.md.
- Prepare installation instructions.
- Add screenshots.
- Prepare a working project demonstration.

---

## 10. Coding Standards

- Write clean, modular and maintainable code.
- Use TypeScript types.
- Use Pydantic schemas.
- Follow proper Python conventions.
- Keep business logic separate from API routes.
- Avoid unnecessary abstractions.
- Avoid duplicated code.
- Add comments only where useful.
- Handle exceptions explicitly.
- Use environment variables for configuration.
- Write tests for important functionality.

---

## 11. Strict Restrictions

DO NOT:

- Turn ARCHON into a complex enterprise SaaS platform.
- Introduce microservices.
- Add Kubernetes or Docker orchestration unless genuinely necessary.
- Build unnecessary authentication systems.
- Add paid infrastructure dependencies.
- Implement complicated RAG pipelines for the initial version.
- Generate fake repository metrics.
- Generate documentation without analyzing source evidence.
- Use placeholder buttons or mock API responses in the final implementation.
- Rewrite the complete codebase without first inspecting it.

Keep the project achievable, understandable and demonstrable by a BTech student.

---

## 12. Definition of Done

ARCHON is considered complete when:

- [ ] User can enter a valid public GitHub URL.
- [ ] Backend successfully retrieves repository information.
- [ ] Repository structure is analyzed.
- [ ] Programming languages and technologies are detected.
- [ ] AI generates documentation based on actual repository contents.
- [ ] User can view generated Markdown.
- [ ] User can explain selected source files.
- [ ] User can download individual documents.
- [ ] User can download all documents as ZIP.
- [ ] Errors are handled correctly.
- [ ] Frontend and backend work together.
- [ ] No critical security issues remain.
- [ ] Project can be installed and demonstrated using documented instructions.

---

## 13. Instructions to the Coding Agent

You are acting as a senior full-stack developer responsible for implementing ARCHON.

Before writing code:

1. Inspect the complete existing project.
2. Understand its current architecture.
3. Identify what is already implemented.
4. Identify missing functionality.
5. Prepare a clear phased implementation plan.

During development:

- Implement features incrementally.
- Run tests after every major implementation.
- Verify frontend and backend integration.
- Do not assume an implementation works without testing.
- Report blockers instead of silently skipping functionality.
- Do not introduce features outside the defined project scope without approval.

After each phase, provide:

1. What was implemented.
2. Files created or modified.
3. Dependencies added.
4. Tests executed and their results.
5. Remaining tasks.

**Final instruction:** Prioritize correctness, functional completeness, maintainability and presentation quality. Build a working ARCHON college project, not an unnecessarily complicated commercial platform.