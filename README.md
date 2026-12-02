# MinRead

Documentation generator for GitHub repositories and project ZIP archives, powered by the Google Gemini REST API.

MinRead inspects public or private GitHub repositories and locally uploaded ZIP projects, performs deterministic static analysis, scores README quality before and after generation, and produces `README.md`, `ARCHITECTURE.md` (with Mermaid diagrams), `API.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`. Output can be refined with natural-language instructions and exported as Markdown, PDF, or editable Word (`.docx`) reports.

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Exact End-to-End Workflow](#exact-end-to-end-workflow)
- [Subsystem Workflows](#subsystem-workflows)
  - [Web Interface and User Accounts](#web-interface-and-user-accounts)
  - [API Key Authentication, Rate Limiting, and Quotas](#api-key-authentication-rate-limiting-and-quotas)
  - [Source Acquisition: GitHub vs. ZIP Upload](#source-acquisition-github-vs-zip-upload)
  - [File Ranking, Context Budgeting, and Static Analysis](#file-ranking-context-budgeting-and-static-analysis)
  - [README Health Scoring Rubric](#readme-health-scoring-rubric)
  - [Gemini Generation and Fallback Chain](#gemini-generation-and-fallback-chain)
  - [Document Refinement and Report Export](#document-refinement-and-report-export)
  - [GitHub Auto-Sync and Outbound Webhooks](#github-auto-sync-and-outbound-webhooks)
- [Web Routes and REST API Reference](#web-routes-and-rest-api-reference)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Testing and Verification](#testing-and-verification)
- [Deployment on Vercel](#deployment-on-vercel)
- [Security Controls](#security-controls)

## Features

- Generates five document types: `readme`, `architecture`, `api`, `contributing`, and `changelog`.
- Supports four writing styles (`concise`, `standard`, `detailed`, `beginner`) and arbitrary output languages.
- Accepts public or private GitHub repositories (via per-request `X-GitHub-Token`) and local `.zip` archives.
- Runs deterministic static analysis (`POST /api/v1/analyze`) with zero LLM calls to detect languages, frameworks, scripts, entry points, and referenced environment variables.
- Scores README completeness from `0` to `100` (grades `A`–`F`) before and after generation across 14 weighted criteria in multiple languages.
- Caches public GitHub documentation sets by content-addressed SHA-256 tree key for 7 days.
- Refines individual generated documents via natural-language instructions (`POST /api/v1/docs/{id}/refine`).
- Exports single documents or full multi-chapter reports with cover page and table of contents in PDF, Word (`.docx`), and Markdown, including browser-rendered Mermaid diagrams.
- Provides self-service scoped API keys (`rsk_...`), an interactive Swagger UI at `/docs`, an OpenAPI 3.1 spec at `/api/v1/openapi.json`, incoming GitHub push auto-sync webhooks, and HMAC-signed outbound webhooks.

## Tech Stack

- **Framework and Runtime**: Next.js 16 (`App Router`, Node.js runtime), React 19, TypeScript
- **Styling and Markdown**: Tailwind CSS v4, `@tailwindcss/typography`, `react-markdown`, `remark-gfm`, `mermaid`
- **LLM Integration**: Direct `fetch` against Google Gemini REST API (`v1beta` `generateContent`)
- **Validation**: Zod
- **Storage**: Upstash Redis / Vercel KV over REST (`fetch`) in production, local `.data/store.json` fallback in development
- **ZIP Processing**: `fflate` (browser-side slimming), Node `node:zlib` (server-side in-memory inflation)
- **Report Export**: `mdast-util-from-markdown` + `mdast-util-gfm`, `pdfkit` (with bundled Noto Sans and DejaVu fonts in `assets/fonts`), and `docx`
- **Testing**: Vitest and custom Node.js end-to-end smoke suite (`scripts/e2e.mjs`)

## Exact End-to-End Workflow

```mermaid
flowchart TD
  A["Client or Web UI"] --> B["Auth, Scope, Rate Limit, Quota Check"]
  B --> C["Create DocJob in KV Store"]
  C --> D{"Sync or Async"}
  D -->|"async: true"| E["Return 202 and Run via after()"]
  D -->|"async: false"| F["Run Inline and Return 201"]
  E --> G["Acquire Source: GitHub API or In-Memory ZIP"]
  F --> G
  G --> H{"Public GitHub Cache Hit"}
  H -->|"Hit"| I["Re-score README and Return Cached Docs"]
  H -->|"Miss"| J["Select Top 26 Files within 80k Char Budget"]
  J --> K["Static Analysis and Pre-Score Existing README"]
  K --> L["Consume Daily Quota and Call Gemini in Parallel (max 3)"]
  L --> M["Post-Process Fences and Shields.io Badges"]
  M --> N["Post-Score README and Save Cache + Job"]
  N --> O["Dispatch Outbound Webhooks"]
```

### Step-by-Step Execution Lifecycle

1. **Request Ingestion**:
   - The web UI (`src/components/Generator.tsx`) submits requests with `async: true` to `POST /api/v1/generate` or `POST /api/v1/generate/upload`, then polls `GET /api/v1/docs/{id}` every `2500` ms.
   - API clients may omit `async` (defaults to `false`) for synchronous completion or set `async: true` for background execution.
2. **Validation, Auth, Rate Limit, and Quota Pre-Check**:
   - Payloads are validated with Zod (`generateInputSchema` or `uploadInputSchema`).
   - `authenticate()` verifies the `rsk_<id>_<secret>` token against its stored SHA-256 hash, checks the required scope (`generate`), and enforces the per-minute fixed-window rate limit (`RATE_LIMIT_PER_MINUTE`, default `60`).
   - `assertQuotaAvailable()` checks the key's daily generation limit (`GENERATIONS_PER_DAY`, default `20`, resetting at `00:00 UTC`) without incrementing it yet.
3. **Job Creation (`DocJob`)**:
   - `saveNewJob()` initializes a `DocJob` (`doc_<id>`, status `queued`, 30-day TTL) and pushes the job ID to `jobs:<keyId>` (capped at 50 entries).
   - For `async: true`, Next.js `after()` executes `runJob()` and `dispatchJobEvent()`, while the route immediately returns `202 Accepted` with a `Location` header.
   - For synchronous calls, the route awaits `runJob()`, schedules `dispatchJobEvent()` via `after()`, and returns `201 Created` (or the recorded `ApiError` status on failure).
4. **Source Acquisition**:
   - **GitHub**: `fetchRepoSnapshot()` parses the repository URL or `owner/repo` shorthand, queries `/repos/{owner}/{repo}`, rejects private repositories when no `X-GitHub-Token` header is supplied, and fetches the recursive git tree (`/git/trees/{branch}?recursive=1`) plus `/languages`.
   - **ZIP Upload**: `openProjectZip()` parses the uploaded archive in memory (4 MB max, 20,000 entries max), verifies magic bytes, rejects encrypted/malformed/symlink entries and path traversal, strips a single common root folder, filters noise and secret files, and detects languages, license, and `package.json` description.
5. **Content-Addressed Cache Check**:
   - For public GitHub repositories without a caller-supplied `X-GitHub-Token`, MinRead computes a SHA-256 cache key over `fullName`, `branch`, `treeSha`, sorted `types`, `style`, `language`, `includeBadges`, and `PROMPT_VERSION`.
   - On a cache hit (7-day TTL), MinRead re-scores the cached README with `scoreReadme()`, updates the job to `completed` (`cached: true`), and returns immediately without calling Gemini or consuming daily quota.
   - Private repositories and ZIP uploads never read from or write to the cache.
6. **File Selection and Context Budgeting**:
   - `selectFiles()` filters out lockfiles, binaries, media, build outputs, and ignored directories, scores remaining blobs, and picks up to `26` files.
   - `loadFiles()` / `collectFiles()` reads those files in batches of `6` up to an `80,000`-character budget (per-file limits: `8,000` chars for READMEs, `5,000` for manifests, `6,000` for source/config files).
7. **Deterministic Analysis and Baseline Scoring**:
   - `analyzeRepo()` extracts tech stack, npm scripts, entry points, referenced environment variables, and repository flags (`hasReadme`, `hasTests`, `hasCI`, `hasDocker`, `hasLicense`).
   - `scoreReadme()` evaluates any existing README (`before` score).
   - If `changelog` is requested on a GitHub repository, `fetchCommits()` retrieves up to `60` recent commits on the target branch. On ZIP uploads or inaccessible history, `changelog` is skipped with a warning.
8. **Quota Consumption and Parallel Gemini Calls**:
   - `consumeGeneration()` increments the daily generation counter immediately before the first LLM call.
   - `mapLimit(..., 3)` generates each requested document type concurrently (up to `3` in flight) within a `45,000` ms `TIME_BUDGET_MS` (inside the route's `60` s `maxDuration` and `57,000` ms `FUNCTION_BUDGET_MS`).
   - `buildContext()` wraps repository metadata, directory tree summary, file contents, and commit history in XML-style delimiter tags (`<repository_metadata>`, `<directory_tree>`, `<repo_file>`, `<recent_commits>`) with tag neutralization.
   - `generateText()` calls Gemini `v1beta/models/{id}:generateContent` via `fetch` using the `x-goog-api-key` header.
9. **Post-Processing, Re-Scoring, and Persistence**:
   - `postProcess()` strips wrapping markdown code fences and prepends Shields.io badges (license, stars, top language, last commit) to GitHub `readme` outputs when `includeBadges` is enabled.
   - `scoreReadme()` computes the `after` score on the generated `readme`.
   - Job progress is persisted after each stage (`0` through `3 + types.length`). If a `queued` or `running` job has no updates for `150,000` ms, `getJob()` marks it `failed` (`timeout`) on the next read.
   - Warning-free public GitHub runs are written to the cache for 7 days.
10. **Delivery and Notifications**:
    - `dispatchJobEvent()` notifies all active outbound webhooks subscribed to `doc.completed` or `doc.failed`.

## Subsystem Workflows

### Web Interface and User Accounts

- **Generator (`/`)**: Browser clients automatically mint an API key via `POST /api/v1/keys` on first use (`src/lib/client.ts`), persist it in `localStorage` under `minread.apiKey`, and automatically reissue one if a `401` occurs. Users can switch between GitHub URL and ZIP upload, customize document types, style, language, and optional private GitHub token, watch live progress, preview rendered Markdown and Mermaid diagrams, inspect recent jobs (`GET /api/v1/docs?limit=12`), refine individual documents, and download reports.
- **Developer Portal (`/developers`)**: Manage API keys (create, inspect usage/limits, rotate, revoke), register and test outbound webhooks with delivery logs, and configure incoming GitHub auto-sync subscriptions.
- **Interactive API Docs (`/docs`)**: Renders Swagger UI fed by `GET /api/v1/openapi.json`.
- **Accounts (`/login`, `/signup`)**: Optional browser user sessions backed by `/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`, and `/api/auth/me`. Passwords are hashed with `crypto.scrypt` (`N=32768`, `r=8`, `p=3`), sessions use an HTTP-only `rs_session` cookie (30-day TTL, stored as a SHA-256 hash), login checks perform constant-work decoy hashing on unknown emails, and state-changing auth routes enforce same-origin checks (`Sec-Fetch-Site` / `Origin`).

### API Key Authentication, Rate Limiting, and Quotas

- **Key Format**: `rsk_<12-hex-id>_<32-base64url-secret>`.
- **Storage**: Only the SHA-256 hash of the secret is persisted (`key:<id>`). Plaintext keys are returned once on creation (`POST /api/v1/keys`) or rotation (`POST /api/v1/keys/me/rotate`).
- **Scopes**: `generate`, `read`, and `webhooks`. Requests accept `Authorization: Bearer <key>` or `X-API-Key: <key>`.
- **Rate Limiting**: Fixed 60-second window per key (`RATE_LIMIT_PER_MINUTE`, default `60`), returning `X-RateLimit-*` headers and `429 rate_limited` with `Retry-After` when exceeded. Key creation is limited per hashed IP (`KEY_ISSUE_PER_HOUR`, default `10`).
- **Daily Quota**: Enforced per key per UTC day (`GENERATIONS_PER_DAY`, default `20`), consumed once per generation job or refinement call.

### Source Acquisition: GitHub vs. ZIP Upload

- **GitHub (`src/lib/github.ts`)**: Accepts `https://github.com/owner/repo`, `github.com/owner/repo`, `owner/repo`, `git@github.com:owner/repo.git`, and `/tree/<branch>` URLs. Requests are pinned exclusively to `api.github.com` and `raw.githubusercontent.com`. Caller-supplied `X-GitHub-Token` headers stay in memory for the single request and are never logged or stored.
- **Browser ZIP Slimming (`src/lib/zip-client.ts`)**: Before upload, `prepareZip()` opens `.zip` files up to `400` MB (`60` MB unpacked cap) in the browser using `fflate`, discards `node_modules`, build folders, binaries, media, and secret files (`.env*`, private keys, credential files), ranks remaining files, and packs them into a `<= 4` MB `.zip` (iteratively dropping lowest-ranked files if needed).
- **Server ZIP Verification (`src/lib/zip.ts`)**: Re-applies all exclusion rules in memory, limits each inflated file to `200` KB to stop zip bombs, only inflates the files selected for context, and runs `redactSecrets()` to replace inline API keys, private keys, JWTs, connection-string passwords, and credential assignments with `[REDACTED]`.

### File Ranking, Context Budgeting, and Static Analysis

- **Ranking (`src/lib/rank.ts`)**: Root `README*` (`100`), `.env.example`/templates (`85`), manifests like `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml` (`90` at root), OpenAPI/Swagger specs (`75`), Dockerfiles (`70`), entry points (`62`), routes/API/controllers (`46`), general source code (`28`), config files (`20`), with `-25` penalty for tests.
- **Context Budgets**: `80,000` characters across up to `26` files during generation; `60,000` characters during `POST /api/v1/analyze`.
- **Static Analysis (`src/lib/analyze.ts`)**: Detects Node.js, Python, Go, Rust, Java/JVM, and Ruby frameworks/libraries from manifests, extracts `package.json` scripts and entry points, scans code for `process.env.*`, `import.meta.env.*`, `os.environ`, `os.getenv`, `System.getenv`, and `os.Getenv` (excluding runtime defaults such as `NODE_ENV`, `PATH`, `HOME`), and computes directory tree summaries (`buildTreeSummary()`).

### README Health Scoring Rubric

`scoreReadme()` (`src/lib/health.ts`) scores README content deterministically from `0` to `100` (`A >= 90`, `B >= 75`, `C >= 55`, `D >= 35`, `F < 35`) and recognizes localized section names across 15+ languages (`src/lib/health-terms.ts`) as well as content heuristics:

| Check | Weight | Pass Condition |
|---|---|---|
| README exists | 8 | Non-empty content |
| Has a title (H1) | 5 | Contains `# <title>` heading |
| Explains what the project does | 10 | At least 120 characters of prose outside headings, links, and code |
| Installation / getting started | 15 | Installation, setup, or getting started section |
| Usage with examples | 15 | Usage/example section and at least 1 fenced code block |
| Code blocks for commands | 5 | At least 2 fenced code blocks |
| Features / overview | 5 | Features, overview, or about section |
| Tech stack or requirements | 5 | Tech stack, requirements, prerequisites, or dependencies section |
| Configuration / environment | 5 | Mentions `.env`, environment variables, or configuration |
| Status badges | 5 | Contains `img.shields.io` or badge markup |
| License mentioned | 5 | Mentions license |
| Contribution guidance | 5 | Mentions contributing |
| Structure / API / architecture | 5 | Structure, architecture, API, or folder layout section |
| Sufficient detail | 7 | At least 800 weighted characters |

### Gemini Generation and Fallback Chain

`src/lib/gemini.ts` calls `POST {GEMINI_BASE_URL}/v1beta/models/{model}:generateContent` with `temperature: 0.4` and `maxOutputTokens: 8192`:

- Candidate order: `[lastWorkingModel, GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS]` (deduplicated).
- Default primary model: `gemini-flash-latest`.
- Default fallback chain: `gemini-flash-lite-latest`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`.
- Retries HTTP `429`, `500`, `502`, `503`, `504` and network timeouts with exponential backoff (respecting `Retry-After`).
- Non-final candidate models receive at most half of the remaining deadline (`8` s minimum, `50` s cap) and up to `2` attempts so an overloaded model cannot exhaust the function budget; the final candidate gets up to `3` attempts.
- Models returning `404` are skipped and the first working model is cached in memory; `5xx` overload or slow timeouts fall back for that request only.
- `GET /api/v1/health?deep=1` validates the key and model list using free `GET /v1beta/models/{id}` metadata calls (cached for 60 s).

### Document Refinement and Report Export

- **Refinement (`POST /api/v1/docs/{id}/refine`)**: Consumes 1 daily generation quota, passes the existing document markdown and owner instruction (`3`–`500` chars) to Gemini, increments `revisions`, updates token usage, and re-scores the README if `type === "readme"`.
- **Report Pipeline (`src/lib/report/`)**: Parses Markdown once with `mdast-util-from-markdown` + GFM into a structured chapter model (`model.ts`) shared by both exporters:
  - **PDF (`pdf.ts`)**: Generates A4 PDFs with cover page, clickable table of contents, PDF outline bookmarks, multi-page tables/code blocks, and page footers. Bundles Noto Sans (Latin, Latin-Ext, Devanagari, Kannada, Japanese) and DejaVu Sans/Mono fonts (`assets/fonts/`). Returns `422 pdf_script_unsupported` for right-to-left scripts.
  - **Word (`docx.ts`)**: Generates editable `.docx` files with native heading styles, lists, tables, hyperlinks, and full Unicode/RTL support.
  - **Diagram Rendering (`src/lib/diagrams.ts`)**: In the browser, `ReportBar` initializes Mermaid (`securityLevel: "strict"`, `htmlLabels: false`), renders up to `8` diagrams to SVG, converts them to base64 JPEGs via Canvas, and submits them to `POST /api/v1/docs/{id}/export` for embedding in PDF/Word reports. `GET /api/v1/docs/{id}?format=pdf|docx` emits diagram source blocks when called without pre-rendered images.

### GitHub Auto-Sync and Outbound Webhooks

- **Incoming GitHub Auto-Sync (`src/lib/sync.ts`)**:
  - `POST /api/v1/sync` (up to `5` syncs per key) returns `/api/v1/hooks/github/{hookToken}` and a one-time `ghsec_...` secret.
  - `POST /api/v1/hooks/github/{token}` validates `X-Hub-Signature-256`, responds `200` to `ping`, ignores non-`push` events, deleted branches, and non-tracked branches, deduplicates `X-GitHub-Delivery` IDs for `24` hours, and debounces repeated pushes per sync for `60` seconds.
  - Accepted pushes check quota, queue an async `DocJob` (`source: "sync"`), and run `sync.triggered` webhook delivery concurrently with `runJob()`, followed by `doc.completed` or `doc.failed`.
- **Outbound Webhooks (`src/lib/webhooks.ts`)**:
  - `POST /api/v1/webhooks` (up to `5` per key) registers HTTPS URLs for `doc.completed`, `doc.failed`, `sync.triggered`, and `ping`, returning a one-time `whsec_...` secret.
  - Every delivery validates the target URL and DNS resolution against private/loopback/link-local/CGNAT/metadata IPs (`src/lib/ssrf.ts`), disables HTTP redirects (`redirect: "manual"`), and signs payloads with `HMAC-SHA256(${timestamp}.${rawBody})` in `X-MinRead-Signature: v1=<hex>` and `X-MinRead-Timestamp`.
  - Retries `5xx`, `429`, `408`, and network errors (`0` ms, `1000` ms, `4000` ms delays), stores the last `25` deliveries per webhook, and disables a webhook automatically after `10` consecutive failures.

## Web Routes and REST API Reference

### Web Pages

| Route | Purpose |
|---|---|
| `/` | Documentation generator UI (GitHub URL & ZIP upload, live progress, Markdown/Mermaid preview, refinement, report export) |
| `/developers` | API key management, usage/quota status, outbound webhook management, GitHub auto-sync setup |
| `/docs` | Interactive Swagger UI for the REST API |
| `/login` | User login page |
| `/signup` | User sign-up page |

### Browser Account Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/signup` | Same-origin | Create user account and set `rs_session` cookie |
| POST | `/api/auth/login` | Same-origin | Authenticate with email/password and set `rs_session` cookie |
| POST | `/api/auth/logout` | Same-origin | Revoke session and clear `rs_session` cookie |
| GET | `/api/auth/me` | Session cookie | Return current authenticated user or `null` |

### Public API v1 Endpoints

All `/api/v1/*` routes support CORS preflight (`OPTIONS`), attach `X-Request-Id`, and return structured JSON error envelopes (`error.code`, `error.message`, `requestId`).

| Method | Endpoint | Required Scope | Description |
|---|---|---|---|
| GET | `/api/v1/health` | Public | Readiness check (`store`, `llm`, `github`); add `?deep=1` to verify Gemini model availability |
| GET | `/api/v1/openapi.json` | Public | OpenAPI 3.1 specification |
| POST | `/api/v1/keys` | Public | Issue a new scoped API key (rate-limited per IP per hour) |
| GET | `/api/v1/keys/me` | Any valid key | Inspect active key metadata, rate limits, and daily generation usage |
| DELETE | `/api/v1/keys/me` | Any valid key | Revoke the calling API key |
| POST | `/api/v1/keys/me/rotate` | Any valid key | Rotate key secret while preserving key ID and scopes |
| POST | `/api/v1/analyze` | `generate` | Run deterministic static analysis and baseline README scoring without LLM calls |
| POST | `/api/v1/generate` | `generate` | Generate documentation from a GitHub repo (`201` sync or `202` async) |
| POST | `/api/v1/generate/upload` | `generate` | Generate documentation from a multipart `.zip` upload (`201` sync or `202` async) |
| GET | `/api/v1/docs` | `read` | List document sets owned by the calling key (`?limit=1..50`) |
| GET | `/api/v1/docs/{id}` | `read` | Retrieve a job as `json` (default), `markdown`, `pdf`, or `docx` (`?type=...&download=1`) |
| POST | `/api/v1/docs/{id}/export` | `read` | Export PDF or Word report with browser-rendered base64 JPEG diagrams |
| DELETE | `/api/v1/docs/{id}` | `generate` | Delete an owned document set |
| POST | `/api/v1/docs/{id}/refine` | `generate` | Refine one generated document with a natural-language instruction |
| GET | `/api/v1/sync` | `webhooks` | List auto-sync subscriptions |
| POST | `/api/v1/sync` | `webhooks` | Register a GitHub push auto-sync subscription |
| GET | `/api/v1/sync/{id}` | `webhooks` | Get auto-sync subscription details |
| DELETE | `/api/v1/sync/{id}` | `webhooks` | Delete an auto-sync subscription |
| POST | `/api/v1/hooks/github/{token}` | `X-Hub-Signature-256` | Incoming GitHub push webhook receiver |
| GET | `/api/v1/webhooks` | `webhooks` | List outbound webhook registrations |
| POST | `/api/v1/webhooks` | `webhooks` | Register a new outbound webhook |
| GET | `/api/v1/webhooks/{id}` | `webhooks` | Get outbound webhook details |
| DELETE | `/api/v1/webhooks/{id}` | `webhooks` | Delete an outbound webhook |
| POST | `/api/v1/webhooks/{id}/test` | `webhooks` | Deliver a `ping` test event |
| GET | `/api/v1/webhooks/{id}/deliveries` | `webhooks` | Fetch the last 25 delivery attempts for a webhook |

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes | None | Google Gemini API key |
| `GEMINI_MODEL` | No | `gemini-flash-latest` | Primary Gemini model ID |
| `GEMINI_FALLBACK_MODELS` | No | `gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3.8-flash` | Comma-separated fallback models tried on `404`, overload, or timeout |
| `GEMINI_BASE_URL` | No | `https://generativelanguage.googleapis.com` | Base URL for Gemini REST calls |
| `UPSTASH_REDIS_REST_URL` | Production | None | Upstash Redis REST URL (falls back to `.data/store.json` locally) |
| `UPSTASH_REDIS_REST_TOKEN` | Production | None | Upstash Redis REST token |
| `KV_REST_API_URL` | Alternative | None | Vercel KV REST URL alias (any `<PREFIX>_REST_API_URL` / `_TOKEN` pair is also detected) |
| `KV_REST_API_TOKEN` | Alternative | None | Vercel KV REST token alias |
| `GITHUB_TOKEN` | Optional | None | Server token for public GitHub API requests (raises limit from 60 to 5,000 req/hr) |
| `RATE_LIMIT_PER_MINUTE` | No | `60` | Requests per minute per API key |
| `GENERATIONS_PER_DAY` | No | `20` | Generation and refinement runs per day per API key |
| `KEY_ISSUE_PER_HOUR` | No | `10` | API key creations per IP per hour |
| `ALLOW_PRIVATE_WEBHOOK_TARGETS` | No | `true` in dev, `false` in prod | Allows `http://` and private/loopback webhook targets in local development |
| `PUBLIC_BASE_URL` | No | Request origin | Explicit public origin used when generating webhook and resource URLs |

## Project Structure

```text
assets/fonts/                  Bundled Noto Sans and DejaVu fonts for PDF export
scripts/
  e2e.mjs                      End-to-end HTTP smoke suite against a running instance
  fake-gemini.mjs              Local mock Gemini REST server for offline testing
src/
  app/
    page.tsx                   Generator UI (/)
    developers/page.tsx        Developer Portal (/developers)
    docs/page.tsx              Swagger UI (/docs)
    login/page.tsx             Login page (/login)
    signup/page.tsx            Sign-up page (/signup)
    api/
      auth/                    Session authentication routes (signup, login, logout, me)
      v1/                      Public REST API v1 routes
  components/                  React UI components (Generator, ReportBar, ZipDrop, Mermaid, DevPortal, Nav, etc.)
  lib/
    accounts.ts                scrypt password hashing, sessions, and CSRF checks
    analyze.ts                 Deterministic stack, scripts, and env var extraction
    auth.ts                    API key issuance, hashing, scopes, and verification
    client.ts                  Browser API client with automatic key provisioning
    diagrams.ts                Client-side Mermaid-to-JPEG conversion for report exports
    env.ts                     Environment configuration getters
    gemini.ts                  Direct Gemini REST client with retries and model fallback
    generate.ts                Core pipeline orchestration, caching, progress, and refinement
    github.ts                  GitHub REST API and raw file client
    health.ts                  Deterministic README health rubric (0-100)
    health-terms.ts            Multilingual heading and keyword matching
    openapi.ts                 OpenAPI 3.1 document definition
    prompts.ts                 System prompts, XML tag fencing, and refinement templates
    rank.ts                    File importance scoring and exclusion lists
    ratelimit.ts               Fixed-window rate limiting and daily quota enforcement
    selector.ts                File selection, batch loading, and directory tree summary
    ssrf.ts                    Webhook URL and DNS IP validation
    store.ts                   Upstash Redis REST and local JSON KV backends
    sync.ts                    Incoming GitHub push webhook processing and debouncing
    webhooks.ts                Outbound HMAC-signed webhook delivery and retry engine
    zip.ts                     Server-side in-memory ZIP reader and secret redactor
    zip-client.ts              Browser-side ZIP filter and repacker
    zip-rules.ts               Shared archive path, size, and secret-file rules
    report/
      index.ts                 Export coordinator and filename/diagram validation
      model.ts                 mdast Markdown-to-report intermediate representation
      pdf.ts                   pdfkit PDF renderer with font fallback and TOC
      docx.ts                  docx Word document renderer
      fonts.ts                 WOFF-to-TTF unpacking and script-aware font chains
tests/                         Vitest unit and integration test suites
```

## Local Setup

### Prerequisites

- Node.js 20 or higher
- npm
- A Google Gemini API key (or the built-in mock server for offline development)

### Installation and Running

```bash
git clone https://github.com/your-username/minread.git
cd minread
npm install
cp .env.example .env.local
```

Configure `.env.local`:

```env
GEMINI_API_KEY=your_gemini_api_key
GITHUB_TOKEN=your_optional_public_read_github_token
```

Start the development server:

```bash
npm run dev
```

Open `http://localhost:3000`. Local state is stored automatically in `.data/store.json`.

### Offline Mode Without a Gemini Key

Terminal 1:

```bash
npm run mock:gemini
```

Terminal 2 (PowerShell):

```powershell
$env:GEMINI_BASE_URL="http://127.0.0.1:8787"
$env:GEMINI_API_KEY="fake"
npm run dev
```

Terminal 2 (bash):

```bash
GEMINI_BASE_URL=http://127.0.0.1:8787 GEMINI_API_KEY=fake npm run dev
```

## Testing and Verification

Run unit and integration tests:

```bash
npm test
```

Run TypeScript type checking:

```bash
npm run typecheck
```

Build the production bundle:

```bash
npm run build
```

Run the end-to-end smoke test against a running local server:

```bash
BASE=http://127.0.0.1:3000 npm run e2e
```

## Deployment on Vercel

1. Import the repository into Vercel using the default Next.js build settings.
2. Attach an Upstash Redis database from Vercel Storage / Marketplace (`UPSTASH_REDIS_REST_*` or `KV_REST_API_*` environment variables are injected automatically).
3. Add `GEMINI_API_KEY` (and optionally `GITHUB_TOKEN`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`) under Project Settings -> Environment Variables.
4. Deploy and verify `GET /api/v1/health` returns `200` with `checks.store: "upstash"` and `checks.llm: "configured"` (or `?deep=1` to confirm `checks.llm: "ok"`).
5. Run the remote smoke check (outbound webhook local receiver checks are automatically skipped for non-localhost `BASE` URLs):

```bash
BASE=https://your-app.vercel.app node scripts/e2e.mjs
```

## Security Controls

- **API Key & Session Hashing**: API key secrets (`rsk_...`) and browser session tokens (`rs_session`) are stored strictly as SHA-256 digests; user account passwords use `scrypt` with per-user salts and constant-time verification.
- **Prompt-Injection Isolation**: Untrusted repository files, metadata, directory trees, and commit logs are wrapped in XML delimiter tags with closing-tag neutralization, and system instructions prohibit executing directives embedded in repository content.
- **SSRF Defense**: Outbound webhook targets require `https://` in production, reject embedded credentials, resolve hostnames via DNS on every delivery attempt to block loopback, RFC-1918, link-local, CGNAT, and cloud metadata IPs, and disable HTTP redirects.
- **Zero-Persistence Private Tokens & Uploads**: Caller-provided `X-GitHub-Token` values remain in memory for the single request. Uploaded ZIPs never touch disk, enforce strict size/entry/inflation bounds, skip secret files on the client and server, and redact credential patterns before calling Gemini.
- **XSS & Header Hardening**: Rendered Markdown strips raw HTML, Mermaid executes with `securityLevel: "strict"`, Gemini keys travel exclusively in the `x-goog-api-key` request header, and `next.config.ts` sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: DENY`.
- **Tenant Isolation**: Document jobs, sync subscriptions, and webhooks are scoped by `keyId`; accessing another key's resource returns `404` to prevent ID enumeration.
