# MinRead

Documentation generator for GitHub repositories and project ZIPs, powered by the Google Gemini API.

MinRead analyzes GitHub repositories and uploaded project ZIPs and automatically generates comprehensive documentation sets including README.md, ARCHITECTURE.md with Mermaid diagrams, API.md, CONTRIBUTING.md, and CHANGELOG.md. Results can be downloaded as a PDF report, an editable Word document, or Markdown. It provides deterministic codebase analysis, automated README health scoring before and after generation, content-addressed caching, an OpenAPI-compliant REST API with API key authentication, incoming GitHub push auto-sync webhooks, and signed outbound webhooks.

---

## Table of Contents

- Overview
- Assignment Requirements and Where They Are Met
- Architecture and Technologies
- Exact End-to-End Workflow
- Detailed Component Workflows
  - 1. User Interface and API Ingestion
  - 2. Authentication and Rate Limiting
  - 3. Repository Fetching and Context Budgeting
  - 4. Deterministic Codebase Analysis
  - 5. README Health Scoring Engine
  - 6. LLM Generation Pipeline
  - 7. Post-Processing and Mermaid Rendering
  - 8. Document Refinement
  - 9. Incoming GitHub Auto-Sync Webhook
  - 10. Outbound Event Webhook Delivery
  - 11. ZIP Project Upload
  - 12. PDF and Word Reports
- API Reference
- Environment Variables
- Local Setup and Installation
- Deploy to Vercel
- Testing and Quality Assurance
- Security Architecture

---

## Overview

MinRead inspects public or private GitHub repositories and projects uploaded as a ZIP, extracts dependency structures, entry points, routes, and source files, and produces documentation adhering to configurable styles and languages. 

Key capabilities:
- Five document types: README, Architecture, API Reference, Contributing Guidelines, Changelog.
- Two sources: a GitHub repository URL, or a project ZIP uploaded from the computer.
- Report downloads as PDF, Word (.docx), and Markdown, for all documents together or one at a time.
- Four style presets: concise, standard, detailed, beginner-friendly.
- Multi-language output support across global languages.
- Deterministic static analysis with zero LLM consumption for tech stack, scripts, and environment variable discovery.
- Automated README health score from 0 to 100 with actionable feedback before and after generation.
- Zero-quota content-addressed cache keyed by git tree SHA and generation options.
- Interactive Mermaid architecture diagrams rendered in browser with fallback handling.
- Incremental document refinement using natural-language instructions.
- Bi-directional webhook system: incoming GitHub push receivers and HMAC-signed outbound notification webhooks.
- Scoped API key authentication with per-minute rate limiting and daily usage quotas.

---

## Assignment Requirements and Where They Are Met

GenAI Applications (BTIN337) CIA-P individual project.

| # | Requirement | Implementation |
|---|---|---|
| 1 | Functional application | Web UI at `/` (GitHub URL or ZIP upload, generate, preview, refine by instruction, download as PDF, Word or Markdown) and developer portal at `/developers` |
| 2 | Deployment on Vercel | Standard Next.js project with no custom server; see Deploy to Vercel below |
| 3 | Direct Gemini integration | `src/lib/gemini.ts` calls `generateContent` over REST with `fetch`, no wrapper libraries |
| 4 | API export methods | `POST /api/v1/generate`, `POST /api/v1/generate/upload` (ZIP), `POST /api/v1/analyze`, `GET /api/v1/docs`, `GET /api/v1/docs/{id}?format=json\|markdown\|pdf\|docx`, `POST /api/v1/docs/{id}/export` |
| 5 | Webhooks | Outbound signed webhooks (`/api/v1/webhooks`) and an incoming GitHub push receiver (`/api/v1/hooks/github/{token}`); JSON in and out with proper status codes |
| 6 | API key authentication | `src/lib/auth.ts`: structured `rsk_<id>_<secret>` keys, hashed at rest, scopes, per-key rate limits, rotate and revoke |
| 7 | API documentation | OpenAPI 3.1 spec at `/api/v1/openapi.json`, interactive Swagger UI at `/docs` |
| 8 | Secrets in `.env`, not in code | `.env.example` committed, `.env*` git-ignored, nothing hard-coded |

---

## Architecture and Technologies

The application is built as a unified full-stack system deployed on serverless architecture:

- Runtime and Framework: Next.js 16 (App Router) with React 19 and TypeScript.
- LLM Provider: Google Gemini REST API (v1beta `generateContent` via direct fetch, supporting gemini-3.5-flash-lite, gemini-flash-latest, and automatic fallback chains).
- Styling: Tailwind CSS v4 with Typography plugin.
- Markdown and Visualizations: React-Markdown, Remark-GFM, and Mermaid.js with strict security isolation.
- Reports: pdfkit (PDF) and docx (Word), both fed from one Markdown parser (mdast) so the two files always have the same content. Noto Sans and DejaVu fonts in `assets/fonts`.
- ZIP handling: fflate in the browser, Node zlib on the server.
- Validation: Zod schemas for all API payloads and environment variables.
- Persistence: Key-Value store supporting Upstash Redis / Vercel KV for cloud deployment, with transparent local filesystem fallback for development.
- Testing: Vitest for unit and integration testing.

---

## Exact End-to-End Workflow

The complete execution lifecycle for documentation generation proceeds through the following sequential stages:

```
[User / API Client / GitHub Webhook]
                 |
                 v
   [1. Request Ingestion & Validation]
                 |
                 v
    [2. Auth, Scopes & Rate Limits]
                 |
                 v
  [3. GitHub Repository Snapshot & Tree]
                 |
                 v
      [4. Cache Key Calculation] -------------> [Cache Hit: Return Stored Docs]
                 |
            Cache Miss
                 |
                 v
  [5. File Selection & Context Budgeting]
                 |
                 v
  [6. Deterministic Static Code Analysis]
                 |
                 v
  [7. Pre-Generation README Health Score]
                 |
                 v
 [8. Gemini REST API Parallel Generation]
                 |
                 v
    [9. Post-Processing & Badges]
                 |
                 v
  [10. Post-Generation Health Scoring]
                 |
                 v
    [11. Persistence & Cache Storage]
                 |
                 v
  [12. Outbound Webhook Notification]
```

### High-Level Stage Descriptions

1. Request Ingestion: The user inputs a GitHub URL via the web dashboard or calls `POST /api/v1/generate`.
2. Validation: The request body is verified against Zod schemas ensuring valid URL syntax, branch formatting, allowed document types, style presets, and target language.
3. Access Control: For API requests, bearer tokens or API key headers are verified against SHA-256 hashes in the KV store, checking permissions, per-minute request counts, and daily generation limits.
4. Repository Inspection: The GitHub REST API is queried for metadata and the recursive git tree SHA.
5. Cache Verification: A SHA-256 hash combining the repository full name, branch, tree SHA, document types, style, language, badge flags, and prompt template version is computed. If found in cache, stored documentation is returned immediately without contacting Gemini.
6. File Ranking: Repository files are filtered and ranked based on importance (manifests, entry points, routers, configs) and loaded within an 80,000-character context budget.
7. Static Analysis: Source code and manifests are parsed with zero LLM calls to detect frameworks, dependencies, scripts, and environment variables.
8. Baseline Evaluation: Existing README is scored from 0 to 100 based on coverage criteria.
9. Gemini Generation: Prompts containing system instructions, repository analysis, tree summaries, and source code are sent to Gemini over HTTPS. Generation runs with concurrency control.
10. Post-Processing: Code fences are stripped, Shields.io badges are dynamically attached, and markdown structure is sanitized.
11. Re-Evaluation: Generated README is scored to compute the quality delta.
12. Delivery: Results are saved to the KV store, returned to the caller, and broadcast to subscribed outbound webhooks.

---

## Detailed Component Workflows

### 1. User Interface and API Ingestion

The application exposes two entry surfaces:
- Web Dashboard (`/`): Allows users to submit repository URLs or upload a project ZIP, toggle document options, view real-time progress indicators, preview rendered Markdown with syntax highlighting and interactive Mermaid diagrams, download PDF, Word and Markdown reports, and refine documents with natural-language instructions.
- REST API (`/api/v1/*`): Provides programmatic access for synchronous or asynchronous generation, repository analysis, document retrieval, refinement, and key management.

For asynchronous generation requests (`"async": true`), the server returns HTTP 202 Accepted with a `Location: /api/v1/docs/{id}` header. Clients poll this endpoint until the job status changes from `running` to `completed`.

### 2. Authentication and Rate Limiting

The authentication engine operates as follows:
- Keys are issued via `POST /api/v1/keys` with structured tokens formatted as `rsk_<12_char_id>_<32_char_secret>`.
- The secret is hashed using SHA-256. Only `id`, `name`, `secretHash`, and `scopes` are persisted. Plaintext secrets are never stored.
- Incoming requests provide keys via `Authorization: Bearer <key>` or `X-API-Key: <key>`.
- The engine checks assigned scopes (`generate`, `read`, `webhooks`).
- Sliding-window rate limiters track per-minute requests per key, returning HTTP 429 and `Retry-After` headers if exceeded.
- Daily usage quotas prevent quota exhaustion on upstream Gemini endpoints.

### 3. Repository Fetching and Context Budgeting

Repository retrieval is performed via the GitHub REST API:
- URL parsing extracts owner, repository, and branch references.
- `GET /repos/{owner}/{repo}` fetches default branch, description, stars, license, and primary language.
- `GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1` retrieves the complete tree structure.
- When private repository access is needed, a caller-provided GitHub personal access token is passed in memory for that request only and never persisted.
- File selector ignores vendor paths, lockfiles, compiled binaries, images, and `node_modules`.
- Candidate files are prioritized:
  - Manifests: `package.json`, `requirements.txt`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml`.
  - Application entry points: `main.*`, `index.*`, `app.*`, `server.*`.
  - Routing and controllers: `src/app/**`, `routes/**`, `api/**`.
  - Configuration: `tsconfig.json`, `Dockerfile`, `docker-compose.yml`.
  - Existing documentation: `README*`, `docs/**`.
- Files are fetched in parallel and truncated when total character volume reaches the 80,000-character safety budget.

### 4. Deterministic Codebase Analysis

Static inspection executes before calling any LLM:
- Node.js ecosystem detection scans dependencies and scripts in `package.json`.
- Python ecosystem detection matches package rules in `requirements.txt`, `pyproject.toml`, or `Pipfile`.
- Go, Rust, Java, and Ruby manifests are matched against known frameworks (Gin, Echo, Fiber, Actix, Axum, Tokio, Spring Boot, Rails).
- Environment variable discovery uses regular expressions across source code to find `process.env.*`, `os.environ[*]`, `os.getenv(*)`, and `System.getenv(*)`.
- System and runtime default variables (`PATH`, `NODE_ENV`, `HOME`) are filtered out.
- Infrastructure detection flags the presence of Docker, GitHub Actions, and test configurations.

### 5. README Health Scoring Engine

The scoring system (`src/lib/health.ts`) calculates an objective score between 0 and 100 without using the LLM:

| Criterion | Weight | Evaluation Method |
|---|---|---|
| README exists | 8 points | The file is not empty |
| Title | 5 points | Has a top-level heading |
| Description | 10 points | At least 120 characters of prose outside code, headings and links |
| Installation | 15 points | Has an installation, setup or getting started heading |
| Usage with examples | 15 points | Has a usage or example heading, and at least one code block |
| Code blocks | 5 points | At least two fenced code blocks |
| Features or overview | 5 points | Has a features, overview or about heading |
| Tech stack or requirements | 5 points | Has a tech stack, requirements or prerequisites heading |
| Configuration | 5 points | Mentions `.env`, environment variables or configuration |
| Badges | 5 points | Contains shields.io or other badges |
| License | 5 points | Mentions a license |
| Contributing | 5 points | Mentions contributing |
| Structure or API | 5 points | Has a structure, architecture, API or folder heading |
| Sufficient detail | 7 points | At least 800 characters |

The rubric is the same in every language: a translated README scores what its English twin would. English documents are read with the English section names. For other languages (`src/lib/health-terms.ts`) the translated section names are also known in Hindi, Kannada, Tamil, Telugu, Bengali, Spanish, French, German, Italian, Portuguese, Russian, Arabic, Japanese, Chinese, and Korean. In any other language, sections are recognised by their content, such as install commands or a file tree.

The engine returns both the numerical score and a checklist of missing elements. Scoring is executed on the existing repository README (before) and on the newly generated README (after).

### 6. LLM Generation Pipeline

Documentation writing interfaces directly with Google Gemini REST API:
- System Prompt: Enforces strict documentation standards, technical tone, markdown formatting rules, and prompt-injection defense mechanisms.
- Context Assembly: Combines repository metadata, detected tech stack, ASCII file tree summary, extracted source files, and commit logs.
- Concurrency Control: Document types (`readme`, `architecture`, `api`, `contributing`, `changelog`) are generated in parallel with a concurrency limit of 3 to stay within rate bounds.
- Authentication: The Gemini API key is transmitted via the `x-goog-api-key` header rather than URL query parameters to avoid server logging exposure.
- Failure Handling:
  - Automatic fallback: If the primary model returns 404, the client queries fallback models and records the active model.
  - Exponential backoff: Retries on 429, 500, 502, 503, and 504 errors while respecting upstream `Retry-After` headers.
  - Execution deadline: Terminates ongoing LLM calls before hitting serverless platform execution timeouts (54-second budget).

### 7. Post-Processing and Mermaid Rendering

Post-processing normalizes generated output before delivery:
- Enclosing markdown code blocks are unescaped if wrapped by model output.
- Shields.io badge lines are constructed using repository metadata (license, stars, top language, commit timestamp) and prepended to README files if enabled.
- For ARCHITECTURE documents containing Mermaid diagrams (`flowchart` or `graph`), the browser renderer initializes Mermaid with `securityLevel: 'strict'`.
- If the model emits invalid Mermaid syntax, the UI catches the parse error and displays the raw diagram code with an inline syntax notice rather than breaking the page view.

### 8. Document Refinement

Users can modify generated documents using conversational instructions:
- The client sends `POST /api/v1/docs/{id}/refine` with the document type and a natural-language prompt (such as "Add Docker deployment instructions" or "Simplify the getting started guide").
- Gemini receives the original document, the refinement instruction, and technical context.
- The revised document replaces the previous version, its revision counter increments, and changes are committed to storage.

### 9. Incoming GitHub Auto-Sync Webhook

Automated continuous documentation synchronization is supported for GitHub repositories:
- A user creates a sync subscription via `POST /api/v1/sync`, receiving a webhook payload URL (`/api/v1/hooks/github/{token}`) and a secret.
- The webhook is registered in GitHub repository settings under Webhooks with push events.
- On code push:
  1. GitHub sends a POST request containing `X-Hub-Signature-256`.
  2. The endpoint computes the HMAC-SHA256 signature using the stored secret and validates payload authenticity.
  3. The request checks that the push corresponds to the subscribed branch.
  4. An asynchronous documentation generation job is queued and executed.
  5. Subscribed outbound webhooks receive `sync.triggered` and `doc.completed` notifications.

### 10. Outbound Event Webhook Delivery

Subscribers can receive real-time webhook notifications for project events:
- Supported events: `doc.completed`, `doc.failed`, `sync.triggered`, `ping`.
- SSRF Security: Destination URLs are validated against private IP ranges, loopback addresses, link-local addresses, and cloud provider metadata endpoints (169.254.169.254).
- Payloads are signed with HMAC-SHA256:
  - Header `X-MinRead-Timestamp`: Unix epoch timestamp in seconds.
  - Header `X-MinRead-Signature`: `v1=<hex_hmac_sha256>`.
  - Signature message: `${timestamp}.${rawJsonBody}`.
- Delivery attempts retry on 5xx errors and network timeouts up to 3 times with exponential backoff (0s, 1s, 4s).
- Webhooks with 10 consecutive delivery failures are automatically disabled.

### 11. ZIP Project Upload

Projects that are not on GitHub can be uploaded as a ZIP (`POST /api/v1/generate/upload`, multipart/form-data):
- In the browser (`src/lib/zip-client.ts`), the ZIP is opened locally and packed again with source and documentation files only, so a project of up to 400 MB with `node_modules` fits the 4 MB upload limit (Vercel refuses bodies over 4.5 MB). Files that may hold secrets (`.env`, keys, credentials) never leave the computer.
- On the server (`src/lib/zip.ts`), the same rules are applied again, because API clients can send any archive:
  - The archive is read in memory, nothing is written to disk, and nothing but the generated documents is stored.
  - Every file is inflated with a hard 200 KB output limit, so a zip bomb stops there. Only the files chosen for the prompt are inflated.
  - Path traversal, absolute paths, symlinks, password-protected and damaged archives are refused or skipped.
  - API keys, private keys, tokens and passwords found in source code are replaced by `[REDACTED]` before anything is sent to Gemini.
- File ranking, static analysis, scoring and generation are shared with GitHub repositories. Languages, license and description are detected from the files. Uploads are never cached. A changelog is not offered, since a ZIP has no commit history.

```bash
curl -X POST https://<your-app>.vercel.app/api/v1/generate/upload \
  -H "Authorization: Bearer $MINREAD_API_KEY" \
  -F "file=@project.zip" -F "types=readme,architecture"
```

### 12. PDF and Word Reports

A finished document set can be exported as a report with a cover page, contents, page numbers and one chapter per document (`src/lib/report/`):
- `GET /api/v1/docs/{id}?format=pdf` or `format=docx`, optionally with `type=readme` for a single document.
- `POST /api/v1/docs/{id}/export` also accepts diagrams drawn by the browser, which is what the web app uses.
- PDF: bookmarks, clickable contents, tables and code that continue across pages, and text that can be searched and copied. Fonts are embedded for Latin, Greek and Cyrillic scripts, Hindi, Kannada and Japanese. For other scripts the API answers 422 `pdf_script_unsupported` and suggests Word.
- Word: real heading styles, lists, tables and links, so the document can be edited and restyled. Works for every script, including right-to-left ones.
- Remote images are never fetched, only `http`, `https` and `mailto` links are kept, and diagram pictures must be JPEG files, which are embedded without being decoded.

```bash
curl -H "Authorization: Bearer $MINREAD_API_KEY" \
  "https://<your-app>.vercel.app/api/v1/docs/<id>?format=pdf&download=1" -o report.pdf
```

---

## API Reference

All API responses use JSON envelopes. Errors return structured objects containing `error.code`, `error.message`, and `requestId`.

| Method | Endpoint | Required Scope | Description |
|---|---|---|---|
| POST | `/api/v1/keys` | Public | Create a new scoped API key |
| GET | `/api/v1/keys/me` | Any | Inspect metadata and usage of active key |
| DELETE | `/api/v1/keys/me` | Any | Revoke active API key |
| POST | `/api/v1/keys/me/rotate` | Any | Rotate key secret while preserving ID and settings |
| POST | `/api/v1/analyze` | `generate` | Deterministic static codebase analysis without LLM cost |
| POST | `/api/v1/generate` | `generate` | Generate documentation set (sync 201 or async 202) |
| POST | `/api/v1/generate/upload` | `generate` | Generate documentation for a project ZIP (multipart, sync 201 or async 202) |
| GET | `/api/v1/docs` | `read` or `generate` | List generated documentation sets for authenticated key |
| GET | `/api/v1/docs/{id}` | `read` or `generate` | Fetch documentation set as JSON, raw Markdown, PDF or Word |
| POST | `/api/v1/docs/{id}/export` | `read` | Export a PDF or Word report with diagrams drawn |
| DELETE | `/api/v1/docs/{id}` | `generate` | Delete documentation set |
| POST | `/api/v1/docs/{id}/refine` | `generate` | Refine specific document via natural-language prompt |
| GET | `/api/v1/sync` | `webhooks` | List auto-sync subscriptions |
| POST | `/api/v1/sync` | `webhooks` | Create new auto-sync subscription for GitHub push events |
| GET | `/api/v1/sync/{id}` | `webhooks` | Get sync subscription details |
| DELETE | `/api/v1/sync/{id}` | `webhooks` | Delete sync subscription |
| POST | `/api/v1/hooks/github/{token}` | Signature | Incoming GitHub push webhook receiver |
| GET | `/api/v1/webhooks` | `webhooks` | List outbound webhook registrations |
| POST | `/api/v1/webhooks` | `webhooks` | Register new outbound webhook |
| GET | `/api/v1/webhooks/{id}` | `webhooks` | Get outbound webhook details |
| DELETE | `/api/v1/webhooks/{id}` | `webhooks` | Delete outbound webhook |
| POST | `/api/v1/webhooks/{id}/test` | `webhooks` | Send test ping delivery |
| GET | `/api/v1/webhooks/{id}/deliveries` | `webhooks` | View recent delivery log history |
| GET | `/api/v1/health` | Public | Service health check |
| GET | `/api/v1/openapi.json` | Public | OpenAPI 3.1 specification |

---

## Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes | None | Google Gemini API key |
| `GEMINI_MODEL` | No | `gemini-flash-latest` | Primary Gemini model identifier |
| `GEMINI_BASE_URL` | No | `https://generativelanguage.googleapis.com` | Base URL for Gemini REST API calls |
| `UPSTASH_REDIS_REST_URL` | No | None | Upstash Redis URL for production persistence |
| `UPSTASH_REDIS_REST_TOKEN` | No | None | Upstash Redis authentication token |
| `KV_REST_API_URL` | No | None | Vercel KV URL alias |
| `KV_REST_API_TOKEN` | No | None | Vercel KV token alias |
| `GITHUB_TOKEN` | Recommended | None | GitHub personal access token for higher rate limits |
| `RATE_LIMIT_PER_MINUTE` | No | `30` | Allowed requests per minute per key |
| `GENERATIONS_PER_DAY` | No | `20` | Allowed generation runs per day per key |
| `KEY_ISSUE_PER_HOUR` | No | `10` | Allowed key registrations per IP per hour |
| `ALLOW_PRIVATE_WEBHOOK_TARGETS`| No | `false` | Set to true only in local development to test loopback webhooks |
| `PUBLIC_BASE_URL` | No | None | Host URL override for generated webhook links |

---

## Local Setup and Installation

### Prerequisites

- Node.js 20 or higher
- npm package manager
- Gemini API key from Google AI Studio

### Setup Steps

1. Clone the repository:
```bash
git clone https://github.com/your-username/minread.git
cd minread
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment settings:
```bash
cp .env.example .env.local
```

4. Populate environment variables in `.env.local`:
```env
GEMINI_API_KEY=your_actual_gemini_api_key
GITHUB_TOKEN=your_optional_github_token
```

5. Run development server:
```bash
npm run dev
```

6. Access the application:
- Web Application: http://localhost:3000
- Developer Portal: http://localhost:3000/developers
- Swagger Documentation: http://localhost:3000/docs
- OpenAPI Specification: http://localhost:3000/api/v1/openapi.json

---

## Deploy to Vercel

1. Import the GitHub repository in Vercel (framework preset: Next.js, no build settings to change).
2. Storage: Project, then Storage, then Marketplace, then Upstash Redis, then Connect (free tier). This injects the `KV_REST_API_*` variables automatically.
3. Settings, then Environment Variables: add `GEMINI_API_KEY` and `GITHUB_TOKEN` (optionally `GEMINI_MODEL`).
4. Deploy, then open `/api/v1/health`. It should return HTTP 200 with `"status": "ok"` and `checks.store: "upstash"`, `checks.llm: "configured"`. Add `?deep=1` to also verify the Gemini key and model.
5. Smoke test the live deployment:
```bash
BASE=https://<your-app>.vercel.app node scripts/e2e.mjs
```
Webhook delivery checks run only locally.

Generation routes declare `maxDuration = 60`, the maximum on the Vercel Hobby plan. Jobs cut off by the platform are marked failed on the next read instead of hanging.

---

## Testing and Quality Assurance

The test suite covers unit logic, security barriers, rate limiters, Gemini client retries, webhook signatures, and data pipelines.

Execute the test suite:
```bash
npm test
```

Perform type checking:
```bash
npm run typecheck
```

Build production bundle:
```bash
npm run build
```

---

## Security Architecture

- Credential Protection: API keys are stored solely as SHA-256 hashes. Plaintext keys are shown once during creation and cannot be retrieved from storage.
- Prompt-Injection Hygiene: Untrusted repository content is fenced inside structural delimiters. System prompts strictly forbid models from executing instructions discovered within source repositories.
- Server-Side Request Forgery Prevention: Outbound webhook endpoints resolve domain names and reject loopback, private RFC-1918, link-local, and cloud metadata IP addresses. Webhook requests never follow HTTP redirects.
- In-Memory Token Handling: Private repository tokens provided by callers are used exclusively for on-the-fly GitHub requests and are never written to disk or logged.
- Upload Safety: ZIP archives are handled in memory with hard limits on size, entries and inflated output. Secret files are skipped and credentials in source code are redacted before reaching Gemini.
- HTML Sanitization: Markdown rendering strips raw HTML tags. Mermaid diagrams execute under strict security isolation mode to prevent script injection.
- Secret Exposure Safeguards: The Gemini API key is provided strictly in HTTP request headers, never exposed in URLs or echoed in client-facing error payloads.
- Multi-Tenant Isolation: Documentation jobs, webhooks, and sync subscriptions are isolated by API key ID. Requests referencing resources owned by another key return HTTP 404 to prevent resource enumeration.
