# AI Resume Builder

Upload a resume PDF and get a live, styled personal site — with a split-panel editor to
refine the extracted data before publishing.

A port of [iaasacademy/ai-resume-builder-aws](https://github.com/iaasacademy/ai-resume-builder-aws)
from AWS to Google Cloud Platform.

---

## What it does

1. **Upload** — drop a PDF resume; the browser PUTs it directly to Google Cloud Storage via a signed URL
2. **Extract** — a processor service downloads the PDF and sends it to Gemini with a strict JSON response schema; Zod validates the result
3. **Edit** — a split-panel editor shows the structured data on the left and a live-rendered preview on the right; changes debounce into the iframe in real time
4. **Publish** — one click renders the resume to a self-contained HTML page and serves it at a public URL

---

## Architecture

```
Browser (Preact + Vite)
  │  Google sign-in (Firebase Auth)
  │  Upload PDF → GCS signed URL
  │  Firestore onSnapshot for real-time status
  │  Split-panel editor with live iframe preview
  │
  ├─► API (Hono on Cloud Run :8080)
  │     POST /jobs          create job doc + V4 signed upload URL
  │     POST /jobs/:id/trigger   dev-only: kick processor without Eventarc
  │     POST /jobs/:id/reextract  re-run extraction preserving user edits
  │     POST /jobs/:id/publish   render HTML + write to Firestore
  │     GET  /s/:id         serve published resume (public, noindex)
  │
  └─► Processor (Hono on Cloud Run :8081)
        triggered by Eventarc on GCS object.finalized
        downloads PDF → Gemini structured output → Zod → Firestore
```

### Extraction pipeline

The model does exactly one thing: convert messy resume text into clean structured JSON.
Everything after that — rendering, editing, publishing — is deterministic code.

```
PDF bytes (base64)
  └─► Gemini (gemini-2.5-flash-lite)           stage 1
        │  JSON parse + Zod validate
        │  FAIL ──► Gemini (gemini-2.5-flash)  stage 2
        │             │  FAIL ──► Gemini Flash  stage 3
        │                         + thinking budget 8000
        │                           │  FAIL ──► "Try harder" button
        │                                        (user-triggered, same model)
        └─► Resume JSON stored in Firestore
```

Stages escalate automatically. If all three fail the job is marked `failed`; the user can
trigger a fourth pass manually from the editor.

### Schema design highlights

- **All keys always present** — absence is `null`, never a missing key. Simplifies the renderer and the editor form.
- **Key order is meaningful** — Vertex AI generates properties in schema order; identifying fields (`company`, `role`) come before bullets so the model commits to *which* job before writing details.
- **Dates are raw + normalised** — `raw` is the verbatim display value (`"Spring '19"`); `year`/`month` exist only for sorting.
- **`toVertexSchema`** converts Zod to the subset of JSON Schema Vertex AI actually supports (no `$ref`, no `const`, no `pattern`, `nullable` in OpenAPI 3.0 style). A test asserts nothing unsupported survives.
- **Provenance map** — every field is tagged `"model"` or `"user"`. Re-extraction merges by identity (company+role, institution+degree, …) rather than array index, so an extra job found by a stronger model does not silently shift user-edited bullets.

### Three resume themes

| Theme | Character |
| :--- | :--- |
| **Classic** | Georgia serif, black ink, traditional US resume |
| **Modern** | Dark navy gradient header, indigo accents, white card on slate background |
| **Minimal** | Two-column grid — section titles in a 115 px left column, entries in the right; no colour |

Themes are inlined CSS strings; the published page is a single self-contained HTML blob with no external dependencies.

---

## Tech stack

| Layer | Choice |
| :--- | :--- |
| Frontend | Preact 10, Vite, TypeScript 7 |
| Backend | Hono 4, Node 22, tsx |
| AI | Gemini 2.5 Flash / Flash-Lite via `@google/genai` (Vertex AI) |
| Schema | Zod 4 |
| SSR | `preact-render-to-string` |
| Auth | Firebase Auth (Google sign-in) |
| Database | Firestore |
| Storage | Google Cloud Storage |
| Event bus | Eventarc (GCS `object.finalized`) |
| Hosting | Firebase Hosting → Cloud Run rewrite for `/s/**` |
| Tests | vitest 4 |

---

## Repo layout

```
packages/schema/      Zod schema, Vertex schema converter, provenance tracking
packages/renderer/    Preact SSR — renderResume(resume, theme) → HTML string
apps/api/             Hono API: job creation, publish, re-extract
apps/processor/       Hono processor: PDF → Gemini → Zod → Firestore
apps/web/             Preact SPA: upload, processing, editor, publish
scripts/extract.ts    CLI smoke-test: tsx scripts/extract.ts fixtures/alice-whitfield.pdf
fixtures/             Synthetic resume PDFs for local testing
infra/                Terraform for Cloud Run + Eventarc (not required for local dev)
```

---

## Running locally

### Prerequisites

- Node 22+, pnpm 11
- A GCP project with Vertex AI, Firestore, and Cloud Storage enabled
- Firebase added to the GCP project ("Add Firebase to existing GCP project")
- `gcloud auth application-default login` (ADC — no API keys stored)

### Setup

```bash
pnpm install

# Each app reads from its own .env.development (gitignored).
# Copy the examples and fill in your project values:
cp apps/api/.env.example       apps/api/.env.development
cp apps/processor/.env.example apps/processor/.env.development
cp apps/web/.env.example       apps/web/.env.development
# Then add your Firebase web config values to apps/web/.env.development
```

### Start all three services

```bash
# Terminal 1
pnpm --filter @resume/api dev         # API on :8080

# Terminal 2
pnpm --filter @resume/processor dev   # Processor on :8081

# Terminal 3
pnpm --filter @resume/web dev         # Vite on :5173
```

Open [http://localhost:5173](http://localhost:5173), sign in with a Google account that is
on the allowlist in Firestore (`allowlist/{email}`), and upload a PDF.

The API triggers the processor automatically after each upload (`PROCESSOR_URL` in
`.env.development`) — no manual curling required.

### Tests

```bash
pnpm -r test        # all packages
pnpm -r typecheck
```

---

## Security notes

- All cloud services authenticate via Application Default Credentials — no API keys in the repo.
- Firebase web config (in `apps/web/.env.development`) contains only public-facing identifiers; security is enforced by Firebase Auth, Firestore rules, and the allowlist.
- Published resume pages are served with `X-Robots-Tag: noindex, nofollow` by default.
- `javascript:` and `data:` URLs are rejected in the schema's `normalizeUrl` function before any resume data is stored.
- The allowlist (`allowlist/{email}` in Firestore, admin-only write) controls who can create jobs.
