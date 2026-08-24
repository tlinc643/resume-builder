# resume-builder

AI resume builder on Google Cloud. Upload a resume PDF, get a live styled personal site
at your own URL, edit before publishing. A port of
[iaasacademy/ai-resume-builder-aws](https://github.com/iaasacademy/ai-resume-builder-aws)
from AWS to GCP.

**Read `HANDOFF.md` first.** It is the architecture and build plan, and it is self-contained:
service mapping, data model, escalation ladder, Terraform gotchas, risks. This file covers
only what happened *after* it was written — the step 2 build and the decisions made during it.

GCP project: `resume-builder-504515`. Region `us-central1` throughout.
Firebase project: linked to the same GCP project (NOT a standalone Firebase project — use
"Add Firebase to a Google Cloud project" in the Firebase Console, not "Create a project").

## Where we are

Build order is `HANDOFF.md` §9. **Steps 0–1 (Terraform) are deliberately deferred**.

| Step | State |
| :--- | :--- |
| 2 — `packages/schema` | **Done.** 48 tests passing, clean build, types exporting. |
| 3 — `scripts/extract.ts` | **Done.** PDF → Gemini → Zod. Verified on Alice and Bob. |
| 4 — `packages/renderer` | **Done.** Preact SSR, three themes, test suite passing. |
| 5 — `apps/web` + Firebase Auth | **Done.** Sign-in, allowlist check, upload UI, processing, preview wired. |
| 6 — `apps/api` signed upload URL | **Done.** POST /jobs → Firestore + signed URL. IAM + CORS verified. |
| 7 — `apps/processor` + Eventarc | **Done.** Escalation ladder (3 stages), idempotent claim, verified on alice-whitfield.pdf. |
| 8 — Firestore status + realtime UI | **Done** (built as part of step 5). Processing.tsx already has onSnapshot. |
| 9 — Editor + live preview | **Done.** Split-panel form + debounced iframe preview. Save writes provenance. |
| 10 — Publish → GCS → Firebase Hosting | **Done.** POST /jobs/:jobId/publish renders + stores HTML. GET /s/:jobId serves it. |
| 11 — Escalation ladder + attempt history | **Done.** "Try harder" button → POST /jobs/:id/reextract, merges via provenance. |
| 12 — Hardening | Not started. |

### Step 9 — Editor

**Done.** `apps/web/src/pages/Editor.tsx` — split panel: form (40%) + live iframe preview (60%).
Sections: Basics, Experience, Education, Skills, Projects, Certs, Publications, Awards,
Languages, Volunteer. Each section is a collapsible accordion; array items are expandable
cards with remove buttons. String arrays (highlights, technologies) use textareas with one
item per line. Preview debounces 400 ms after last edit. Save records provenance via
`recordEdits` and writes `resumeJson + provenance` back to Firestore. Publish is wired but
the backend endpoint is step 10.

**Firestore rules updated** (`firestore.rules`) — `allow update` added for jobs so the
browser can save edits. Re-apply in the Firebase Console → Firestore → Rules tab.

**Processor updated** to write `initialProvenance(resume)` alongside `resumeJson` on first
successful extraction.

### Step 10 — Publish

**Done.** Two new endpoints on the API:

- `POST /jobs/:jobId/publish` — verifies auth + ownership, renders `renderResume(resumeJson, theme)`
  into a full HTML page, stores it as `publishedHtml` in the job Firestore doc, sets
  `published: { url, at, noindex: true }`, returns `{ url }`. Freezes the resume at publish
  time — saving edits in the editor does not change the live page until Publish is clicked again.

- `GET /s/:jobId` — public (no auth). Reads `publishedHtml` from Firestore via Admin SDK,
  returns it with `X-Robots-Tag: noindex, nofollow`. 404 if job doesn't exist or hasn't been
  published yet.

`firebase.json` created at repo root: Hosting serves `apps/web/dist`, rewrites `/s/**` to
the `resume-api` Cloud Run service (region `us-central1`). For production the `SITE_URL` env
var on Cloud Run must be set to the Firebase Hosting origin (e.g. `https://resume-builder-504515.web.app`).

Locally: `SITE_URL=http://localhost:8080` in `apps/api/.env.development`, so the returned URL
points to the running API server.

### Fixture PDFs

`fixtures/` holds `alice-whitfield.pdf` (AI architect, 3pp) and `bob-castellano.pdf`
(executive chef, 4pp) — both clean single-column with intact text layers. Two categories
still missing:

- **Category 2** (two-column) — tests column-ordering resilience
- **Category 3** (scanned/image-only) — proves OCR path; Document AI was not dropped until
  this runs clean (see `HANDOFF.md` §4)

## Commands

```sh
pnpm install                             # hydrate from the committed lockfile
pnpm -r test                             # all packages
pnpm -r typecheck
pnpm -r build

pnpm --filter @resume/schema test        # vitest, 48 tests
pnpm --filter @resume/schema typecheck   # tsconfig.test.json, includes test files
pnpm --filter @resume/schema build       # dist/ + .d.ts

pnpm --filter @resume/renderer test      # render tests
pnpm --filter @resume/renderer build

pnpm --filter @resume/api dev            # Hono on :8080, tsx watch, loads .env.development
pnpm --filter @resume/api typecheck

pnpm --filter @resume/processor dev     # Hono on :8081, tsx watch, loads .env.development
pnpm --filter @resume/processor typecheck

pnpm --filter @resume/web dev            # Vite on :5173, loads .env.development
pnpm --filter @resume/web typecheck

# Step 3 extraction script (not a workspace member; run from repo root)
pnpm --filter @resume/schema build       # must be built first
tsx scripts/extract.ts fixtures/alice-whitfield.pdf
tsx scripts/extract.ts fixtures/bob-castellano.pdf
```

Node 22+, pnpm 11, TypeScript 7, Zod 4, vitest 4. pnpm workspaces: `packages/*`, `apps/*`.

`tsconfig.base.json` is strict with `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, and
`nodenext` resolution — relative imports need the `.js` extension even in TypeScript source.
**Exception**: `apps/web` uses `moduleResolution: "bundler"` so `.js` extensions are not
needed in web app imports.

## Step 2 decisions

These are load-bearing and were reasoned through once. Please don't quietly reverse them.

### Nullable, not optional

Every key in the resume schema is always present; absence is `null`, never a missing key.
Vertex's own guidance is to reduce the number of optional properties, and a fixed key set
means the renderer, the editor form and the provenance path map never have to distinguish
"missing" from "empty". Arrays are required and may be empty — an empty array is a positive
statement that a section is absent, which is easier to validate than a missing key.

### Key order is meaningful

Vertex generates properties in schema order, emitted as `propertyOrdering` by
`toVertexSchema`. Identifying fields are declared first (`company`, `role`, then `location`,
`dates`) so the model commits to *which* job it is describing before it has to produce dates
and bullets for it. Reordering fields in `resume.ts` changes generation behaviour.

### Dates are raw plus normalized

`raw` is the display value, verbatim from the page — `"Spring '19"` renders as `"Spring '19"`.
`year` and `month` are best-effort and exist only for sorting and sanity checks. Normalizing
for display would invent precision the source never had. Fixture #4 in `HANDOFF.md` §1 exists
specifically to keep this honest.

### Vertex silently ignores unsupported schema fields

This is the trap worth remembering. Vertex AI's `responseSchema` accepts a small subset of
JSON Schema and **ignores everything else without erroring**. Emit `maxLength` and the decoder
is not constrained by it, and nothing tells you.

Verified against current docs (August 2026). Supported: `anyOf`, `description`,
`enum` (string only), `format` (`date`/`date-time`/`duration`/`time` only), `items`,
`maximum`, `maxItems`, `minimum`, `minItems`, `nullable`, `properties`, `propertyOrdering`,
`required`.

Stripped by `toVertexSchema` because Vertex would ignore them: `$ref`/`$defs`,
`additionalProperties`, `allOf`, `oneOf`, `const`, `default`, `exclusiveMinimum`/`Maximum`,
`maxLength`, `minLength`, `pattern`, `title`.

`$ref` matters most: `ResumeDate` is reused a dozen times and Zod would emit it once into
`$defs`. Vertex would ignore the refs and see a dozen empty objects, so `toVertexSchema` passes
`reused: "inline"` and inlines everything. `findUnsupportedKeys` asserts in the test suite that
nothing unsupported survives — that test is the guard, keep it green.

Also note `nullable: true` is OpenAPI 3.0 style. Zod emits `.nullable()` as
`type: ["string", "null"]`; the converter translates. And `io: "input"` is deliberate — we want
the shape the *model* produces, which is the pre-transform side (`urlField` transforms a raw
string into a normalized URL, and the model cannot produce the post-transform shape).

Emitted schema is ~14.7KB, roughly 3.7k tokens, depth 6. Budget that on top of the ~10k-token
PDF estimate in `HANDOFF.md` §6.

### Zod enforces what Vertex cannot

Length caps, non-empty required fields, control-character rejection and URL safety are all
validated *after* generation. This is intentional: a trip is a machine-detectable hard failure
that feeds the escalation ladder (`HANDOFF.md` §7 stage 2) rather than publishing a broken site.

`javascript:` and `data:` URLs are the one place JSX's escape-by-default guarantee does not
hold, because the value becomes an `href` rather than text. `normalizeUrl` in `primitives.ts`
is where that is stopped. It also normalizes scheme-less values (`github.com/alice` →
`https://github.com/alice`) so stored JSON is always canonical.

### Provenance lives beside the resume, not inside it

`HANDOFF.md` §8 requires per-field provenance so re-extraction preserves user corrections.
The map is a sibling of `resumeJson` in Firestore, keyed by JSON path:

```ts
{ "basics.email": "user", "experience.1.role": "user" }
```

Embedding it would turn every leaf into `{ value, source }` — doubling the responseSchema,
making the renderer read `.value` everywhere, and asking the model to fill in bookkeeping it
knows nothing about.

`mergeReextraction` re-aligns arrays by **identity fields** (company + role, institution +
degree, title, …) rather than by index. Without that, a re-extraction that finds one extra job
shifts every index by one and silently reapplies an edited job title to the wrong employer —
worse than losing the edit. Edits with nowhere to land are returned in `dropped` rather than
swallowed, so the UI can say what was lost.

`recordEdits` diffs before/after rather than trusting the editor to report which field changed.
The editor will grow new widgets; a widget that forgets to report is a silent data-loss bug.

### `Resume` vs `StoredResume`

`Resume` is what the model produces. `StoredResume` adds `schemaVersion` and is what Firestore
holds. Split deliberately: the model must never be asked to emit our bookkeeping, and a missing
version must never be mistaken for a bad extraction.

## Layout

```
HANDOFF.md              architecture and build plan — the source of truth
scripts/extract.ts      step 3: PDF → Gemini → Zod (not a workspace member)
fixtures/               input PDFs; README.md says what each covers
  alice-whitfield.pdf   3pp, AI architect, clean single column
  bob-castellano.pdf    4pp, executive chef, clean single column
packages/schema/        step 2, done
  src/primitives.ts     length caps, URL normalization and safety
  src/resume.ts         the Zod schema and inferred types
  src/vertex.ts         Zod -> Vertex responseSchema, plus the compatibility assertion
  src/provenance.ts     path map, edit recording, re-extraction merge
  fixtures/*.json       hand-written resume JSON for tests (not PDFs)
  README.md             package-level detail
packages/renderer/      step 4, done
  src/render.tsx        renderResume(resume, theme) → HTML string (Preact SSR)
  src/themes.ts         ThemeName union + per-theme CSS
  src/helpers.ts        date formatting, URL display helpers
apps/api/               step 6, done
  src/index.ts          Hono app: CORS, health, /me, /jobs router
  src/middleware/       auth.ts (verifyIdToken), allowlist.ts (Firestore check)
  src/routes/jobs.ts    POST /jobs → Firestore doc + V4 signed upload URL
  src/types.ts          Env type for Hono context
  .env.development      PROJECT, GCS_UPLOADS_BUCKET, SIGNING_SA (gitignored)
apps/web/               steps 5+8, done
  src/app.tsx           root component + state machine (boot→unauthed→home→…)
  src/pages/            SignIn, Upload, Processing, Preview, AccessDenied
  src/api.ts            getMe, createJob, publishJob; AccessDeniedError, ApiError
  src/firebase.ts       auth + db singletons
  src/firebase-config.ts  Firebase web app config (contains API key — gitignored)
  src/types.ts          AppState union, JobDoc, re-exports from schema
  src/style.css         CSS variables, dark mode, shared component classes
  .env.development      VITE_API_URL=http://localhost:8080
apps/processor/         step 7, done
  src/index.ts          Hono on :8081; parses CloudEvent body; routes to processJob
  src/handler.ts        processJob: idempotent Firestore claim → runExtraction
                        runExtraction: GCS download → Gemini (3-stage escalation) → Zod → Firestore
  .env.development      GOOGLE_CLOUD_PROJECT, GCS_UPLOADS_BUCKET, GOOGLE_CLOUD_LOCATION
infra/                  steps 0-1, not started
```

## Step 3 decisions

`@google/genai` 2.x — using `ai.models.generateContent` with `config.responseMimeType` and
`config.responseSchema` (not the Interactions API). The `GoogleGenAI` client is initialized
with `vertexai: true`, `project`, and `location` — no API key, ADC only. Default model is
`gemini-2.5-flash-lite` with `--model` override flag.

Both model SDKs authenticate via Application Default Credentials — no API key, no secret in
the repo. Verify ADC with `gcloud auth application-default print-access-token` before
debugging anything else.

Keep the AI's job narrow. Per `HANDOFF.md` §2 the model does exactly one thing — messy resume
text to clean structured JSON. Everything after that is deterministic code rendering a template.
No prompt is ever asked to "build a website." That constraint is what makes the pipeline
testable, cheap and debuggable, and it is the first thing that will erode if left unwatched.

## Step 4 decisions

`renderResume(resume: Resume, theme: ThemeName): string` — Preact SSR via
`preact-render-to-string`. Returns a full self-contained HTML page (includes `<html>`, `<head>`,
inlined CSS). Theme CSS is inlined in `<style>` so the output is a single blob safe to store
as a Firestore field or serve from Cloud Run with no external deps.

`noindex` meta tag is included on all rendered pages by default — user privacy; sites should
not be indexed unless the user explicitly opts in.

No model branding shown to users in any rendered output — do not add "extracted by Gemini" or
similar copy.

## Step 5/6 decisions

### Firebase project must be linked, not created

The GCP project `resume-builder-504515` already exists with Vertex AI and other services
configured. Firebase was added to it using "Add Firebase to a Google Cloud project" in the
Firebase Console (not "Create a project"). This shares billing, Firestore, and IAM with the
existing GCP project. If you ever need to add Firebase to another environment, use the same
import flow.

### `initializeApp({ projectId })` is mandatory for ADC token verification

`initializeApp()` with no arguments silently picks no project, and `verifyIdToken` will fail
with 401 even for valid tokens. Always pass `{ projectId: PROJECT }` explicitly.

### V4 signed URLs require a signing-capable credential

User Application Default Credentials have no private key and cannot sign blobs directly.
Locally, the API impersonates `resume-api@resume-builder-504515.iam.gserviceaccount.com` via
`google-auth-library`'s `Impersonated` class passed as `authClient` to the `Storage`
constructor. On Cloud Run, the runtime SA signs its own blobs without impersonation — `SIGNING_SA`
env var absent means `new Storage({ projectId })` with default credentials.

IAM grants required (already done for this project):
- `tlinc643@gmail.com` → `roles/iam.serviceAccountTokenCreator` on the SA (not project-wide)
- `resume-api` SA → `roles/storage.objectCreator` on the uploads bucket

API that must be enabled: `iamcredentials.googleapis.com` (enabled; if you get "API not
enabled" errors run `gcloud services enable iamcredentials.googleapis.com --project=resume-builder-504515`).

### GCS bucket CORS (not yet configured)

The browser PUTs directly to the signed URL from `localhost:5173`. Without CORS the browser
blocks the request. Create `/tmp/cors.json`:

```json
[{
  "origin": ["http://localhost:5173"],
  "method": ["PUT"],
  "responseHeader": ["Content-Type"],
  "maxAgeSeconds": 3600
}]
```

Then:
```sh
gcloud storage buckets update gs://resume-builder-504515-uploads \
  --cors-file=/tmp/cors.json
```

Before deploying to production, add the production origin to this list.

### tsx as Node.js loader, not tsx CLI

Dev script: `node --env-file=.env.development --import tsx --watch src/index.ts`

`tsx watch src/index.ts` treats `watch` as the entry file. `--experimental-strip-types`
strips types but does not rewrite `.js` → `.ts` imports. Only `--import tsx` (tsx as a
loader) handles both stripping and import rewriting correctly.

### pnpm strict isolation

Transitive dependencies must be declared as direct dependencies to be importable. If you add
a new import and get `Cannot find module`, check whether it needs to be added to
`dependencies` in the package's `package.json`.

`allowBuilds` in `pnpm-workspace.yaml` lists packages that run install scripts — add new
ones there if pnpm reports `ERR_PNPM_IGNORED_BUILDS`.

## Step 7 decisions

### Processor is a separate Hono app on :8081

Same pattern as the API (`:8080`). Hono + `@hono/node-server`, same `--import tsx` dev
script. Receives Eventarc's GCS `object.finalized` CloudEvent as HTTP POST to `/`.

### CloudEvent body format

Eventarc sends CloudEvents in binary content mode: the request body is the raw
`StorageObjectData` JSON (`{ name, bucket, … }`). `name` is the GCS object path
(`uploads/{uid}/{jobId}.pdf`). Some test harnesses wrap it in `{ data: { name, … } }` —
the handler supports both by checking `body["data"]`.

### Idempotency via Firestore transaction

`runTransaction` atomically checks `status === "pending"` and sets it to `"processing"`.
Returns false if already claimed → returns HTTP 200 without processing (Eventarc sees 200 =
success, won't retry). Returns HTTP 500 on transient errors (GCS download, network) → job
reset to `"pending"` → Eventarc retries.

### Escalation ladder

Three stages, inline in `handler.ts`:

| Stage | Model | thinking |
| --- | --- | --- |
| 1 | `gemini-2.5-flash-lite` | none |
| 2 | `gemini-2.5-flash` | none |
| 3 | `gemini-2.5-flash` | `thinkingBudget: 8000` |

Stage 4 (Claude Sonnet, user-triggered) is step 11.

### resumeJson stored as a Firestore map, not a JSON string

`jobRef.update({ resumeJson: parseResult.data, ... })` — Firestore stores the `Resume`
object directly as a nested map. `snap.data().resumeJson` in the browser client is already
a plain object; no `JSON.parse` needed.

### Local testing without Eventarc

Eventarc requires a deployed Cloud Run service. For local dev, manually curl the processor:

```sh
curl -X POST http://localhost:8081 \
  -H "Content-Type: application/json" \
  -d '{"name":"uploads/{uid}/{jobId}.pdf"}'
```

The jobId and uid are visible on the Processing page and in Firestore.
