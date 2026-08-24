# AI Resume Builder on GCP — Session Handoff

**Self-contained.** Everything decided in the planning session is in this file. Nothing else needs to come with you.

Project: port of [iaasacademy/ai-resume-builder-aws](https://github.com/iaasacademy/ai-resume-builder-aws) from AWS to Google Cloud.

---

## 0\. How to use this document

### Getting it onto the Mac

Download this file, then move it across by whichever is easiest — AirDrop, iCloud Drive, Google Drive, or emailing it to yourself.

### Starting the new session

1. Create the project folder on the Mac:  
     
   mkdir \-p \~/Documents/projects/resume-builder && cd \~/Documents/projects/resume-builder  
     
2. Put this file in it as `HANDOFF.md`.  
     
3. Open Cowork, **connect that folder**, and paste this as your first message:

>   
> I'm continuing a planning session from another machine. Read HANDOFF.md in this folder — it contains the full architecture and build plan we agreed on. My GCP project ID is `<PROJECT_ID>`. I've completed the setup in §1. Let's start at step 2 of the build order: the Zod schema.

That's all the context needed to pick up exactly where we stopped.

---

## 1\. Mac setup — do this first

\# Tooling

brew install node pnpm google-cloud-sdk

\# Google Cloud auth

gcloud auth login

gcloud config set project YOUR\_PROJECT\_ID

gcloud services enable aiplatform.googleapis.com

gcloud auth application-default login

The last command is the important one — it creates Application Default Credentials so local code reaches Vertex AI with no key file and no secret in your repo.

**Verify it worked:**

gcloud auth application-default print-access-token   \# prints a token

node \--version                                        \# v22 or higher

### Two things before any code

**Set a budget alert.** Billing → Budgets & alerts → cap at $10–20/month with email notification. Two minutes, and it's the guardrail you want in place before the first model call, not after.

**Collect fixture PDFs** into `fixtures/`. Aim for five, deliberately varied:

| # | Fixture | Status |
| :- | :------ | :----- |
| 1 | A clean one-page resume | **Done** — `alice-whitfield.pdf` (3pp), `bob-castellano.pdf` (4pp) |
| 2 | A two-column layout (breaks naive text extraction) | Missing |
| 3 | A scanned or image-only PDF | Missing |
| 4 | One with unusual date formats ("Spring '19 – present") | Missing |
| 5 | A long academic CV, 5+ pages | Missing |

The original repo's `resume-samples/` turned out to hold exactly two PDFs, and both are category 1
— single column, macOS Quartz, clean embedded text layer, unambiguous dates. They are a fine
smoke test and nothing more. See `fixtures/README.md` for what each one does and does not cover.

They are worth keeping for one reason the categories above miss: one is an AI architect and the
other an executive chef. The chef is the only thing in the corpus that catches a schema quietly
biased toward software resumes.

**Fixtures 2 and 3 are the load-bearing ones.** They are the only test of the two claims this
port rests on — that feeding the PDF directly beats Textract on multi-column layouts (§4), and
that Gemini's own OCR is good enough to drop a separate extraction service entirely. Until they
exist, a green step 3 means the pipeline works on the easy case, not that it works.

Your own resume plus a few awkward ones will still teach you more than anything downloaded.
Exporting from Google Docs in a two-column template covers #2; scanning a printout covers #3.
This set becomes your regression suite and later your eval set — it's worth twenty minutes.

---

## 2\. What this app does

User signs in, uploads a resume PDF, gets back a live styled personal website at their own URL, and can edit the result before publishing.

**The core design constraint, carried over from the original:** the AI does exactly one job — turn messy resume text into clean structured JSON. Everything after that is deterministic code rendering a template. No prompt is ever asked to "build a website." This is what makes the pipeline testable, cheap, and debuggable.

---

## 3\. Decisions made

| Question | Decision |
| :---- | :---- |
| Platform | Google Cloud (full) |
| PDF pipeline | Single AI call — no separate text extraction |
| Model | Gemini Flash-Lite default, escalating ladder (§7) |
| Access | Invite-only builder, publicly viewable output sites |
| Infra as code | Terraform |
| Post-generation editing | Yes — JSON is the stored source of truth |
| Language | TypeScript throughout |

---

## 4\. Service mapping from the original

| Stage | AWS (original) | Google Cloud (ours) |
| :---- | :---- | :---- |
| Sign-in | Cognito | Firebase Auth \+ email allowlist |
| API | API Gateway \+ Lambda | Cloud Run (Hono) |
| Upload auth | Presigned S3 URL | GCS V4 signed URL |
| Storage | S3 | Cloud Storage (`uploads` private, `sites` public) |
| Extraction | Textract (async) | *removed* |
| Notification | SNS | *removed* |
| Event trigger | S3 event → Lambda | Eventarc → Cloud Run |
| Understanding | Bedrock (Claude) | Vertex AI (Gemini) |
| Job state | *none* | Firestore |
| Rendering | Lambda \+ template | Cloud Run \+ Preact SSR |
| Delivery | CloudFront | Firebase Hosting |
| Ops | IAM \+ CloudWatch | IAM \+ Cloud Logging |

Region: `us-central1` throughout.

### Why extraction disappears

The original runs PDF → Textract (async, SNS callback) → text → Claude → JSON. That async hop exists because synchronous Textract blocks the Lambda while it waits.

Gemini reads PDFs natively — one call takes the bytes and returns structured JSON. That removes Document AI, Pub/Sub, the SNS role, and one of the two Lambdas: roughly 40% of the original's moving parts and most of its failure modes.

You still learn the async event-driven pattern — Eventarc → Cloud Run *is* that pattern, with one hop instead of two.

It's also **more accurate**. Textract flattens a two-column resume into linear text, after which the model has to guess which dates belong to which job. Feeding the PDF directly preserves visual structure.

---

## 5\. Architecture

Browser (Vite \+ Preact, Firebase Hosting)

  │

  ├─ Firebase Auth ─────────────► ID token

  │

  ├─ POST /jobs ────────────────► Cloud Run: api  (Hono)

  │                                 verify token → check allowlist

  │                                 create job doc → V4 signed PUT URL

  │

  ├─ PUT resume.pdf ────────────► GCS uploads/{uid}/{jobId}.pdf

  │                                      └─ object.finalized → Eventarc

  │                                                ▼

  │                                       Cloud Run: processor

  │                                         idempotency claim (Firestore txn)

  │                                         validate magic bytes \+ size

  │                                         extract(pdf, model) → Zod parse

  │                                         on hard failure: escalate, retry

  │                                         write resumeJson \+ attempt record

  │

  ├─ Firestore listener ────────► live status

  │

  ├─ PATCH /jobs/{id}/resume ───► validate → store    (no model call)

  ├─ POST  /jobs/{id}/publish ──► render → GCS sites/ (no model call)

  └─ POST  /jobs/{id}/reextract ► escalation, §7

### Access model

| Surface | Who | How |
| :---- | :---- | :---- |
| Builder app | You \+ invited friends | Firebase Auth \+ allowlist checked in API |
| Generated sites | Anyone with the link | Public GCS via Firebase Hosting, `X-Robots-Tag: noindex` |
| Showcase | Anyone | Your own site, opt-in to indexing |

Allowlist is a Firestore `allowlist/{email}` collection checked in the Cloud Run API. Every write goes through that service, so this is sufficient — no Identity Platform blocking functions or their pricing tier. Inviting a friend means writing one document.

**Keep noindex on by default even though it's invite-only.** Your friends' names, emails, and work history shouldn't enter Google's index because they tested something for you. Indexing is a per-site toggle, off by default, and delete removes both the object and the Firestore doc.

### Data model

allowlist/{email}                 invitedBy, createdAt

users/{uid}                       email, handle, createdAt

jobs/{jobId}

  uid, status, pdfPath, theme

  resumeJson          ← source of truth, edited in place

  attemptCount, lastModel

  published { url, at, noindex }

jobs/{jobId}/attempts/{n}

  model, rawJson, valid, zodErrors, tokensIn, tokensOut, latencyMs

Keeping every attempt costs almost nothing and buys three things: the user can revert a bad re-extraction, you can debug failures after the fact, and it accumulates into a real eval dataset on your own corpus.

### Stack

| Concern | Choice | Why |
| :---- | :---- | :---- |
| Runtime | Node 22 on Cloud Run | Same container runs locally under Docker |
| HTTP | Hono | Small, excellent TS inference, no Express boilerplate |
| Schema | Zod in `packages/schema` | Single source of truth, imported everywhere |
| Gemini | `@google/genai` | Accepts Zod schemas directly for structured output |
| Claude | `@anthropic-ai/vertex-sdk` | Uses ADC — no API key, no secret to manage |
| Render | `preact-render-to-string` | Escapes by default; components shared with editor preview |
| Frontend | Vite \+ Preact | Same component library as the renderer |
| Infra | Terraform | Reproducible, reliable teardown |

Monorepo via pnpm workspaces: `packages/schema`, `packages/renderer`, `apps/api`, `apps/processor`, `apps/web`, `infra/`.

Both model SDKs authenticate via ADC, so adding Claude introduces no new secret and no new attack surface.

### Why TypeScript, specifically because of editing

One Zod schema drives the Vertex `responseSchema`, server-side validation, the editor form, and the renderer's props. Beyond that, the editor's live preview and the published static HTML are **the same Preact component tree** — write the template once, use it for both.

Python would mean maintaining a Jinja2 template plus a separate preview UI and hand-syncing them forever.

Secondary benefit: JSX escapes interpolated values by default, so the stored-XSS risk (Jinja2's autoescape is *off* by default) largely evaporates. The safe path becomes the default rather than something you must remember to enable.

---

## 6\. Model choice and cost

Per resume, assuming \~10k input tokens (2-page PDF) and \~2k output:

| Model | Input / Output per 1M | Per resume |
| :---- | :---- | :---- |
| Gemini 2.5 Flash-Lite | $0.10 / $0.40 | \~$0.002 |
| Claude Haiku (Vertex) | $0.80 / $4 | \~$0.016 |
| Gemini 3.6 Flash | $1.50 / $7.50 | \~$0.03 |
| Claude Sonnet (Vertex) | $3 / $15 | \~$0.06 |

**Default: Gemini Flash-Lite.** Cost isn't the deciding factor at this scale — the real reasons are that Vertex's `responseSchema` constrains decoding so the model *cannot* emit off-schema JSON, and Cloud Run authenticates via its attached service account, so the app holds no secrets at all.

Everything else sits in free tiers: Cloud Run (2M req/mo), Firestore, Firebase Auth and Hosting. A thousand test runs costs about two dollars.

---

## 7\. The escalation ladder

| Stage | Trigger | Model | Visible to user? |
| :---- | :---- | :---- | :---- |
| 1 | Default | Gemini Flash-Lite | No |
| 2 | Zod parse fails, or required fields empty | Gemini Flash | No |
| 3 | Fails again | Gemini Flash, higher thinking budget | Only as "having trouble…" |
| 4 | **User says the output is wrong** | Claude Sonnet | Yes — one button |

Stages 1–3 are hard failures: machine-detectably broken, so escalate silently. Stage 4 is different in kind — the JSON is *valid but wrong*, which no validator can catch. That's the only case needing a human, and it's exactly where the user-facing option belongs.

Implementation is small — roughly 80 lines: an `extract(pdf, schema, modelId)` adapter with two backends, a `model` field on the job, one endpoint. It's small *because* the architecture already separates extraction from rendering.

### The important caveat

Valid-but-wrong splits in two, and only one is a model problem:

- **A few fields off** — garbled date, truncated title. The editor is strictly better: instant, free, deterministic, and the user already knows the right answer. A stronger model is a slow, expensive coin flip.  
- **Structurally wrong** — a whole role missed, two jobs merged, two-column layout misread. A comprehension failure, and a stronger model genuinely fixes it.

Put the editor first in the UI, escalation second, framed for the structural case: *"Missing whole sections? Re-extract with a more capable model."*

### Guardrails against scope creep

1. **One button, one alternative model.** Never a picker — the moment users choose from a menu, you own a model-selection product.  
2. **Never on first render.** Gated behind ≥2 attempts.  
3. **Re-extraction, not a mode.** Same schema, same renderer; only the model ID differs.  
4. **No comparison UI, no cost display, no model branding.** The user sees "more capable," not "Claude Sonnet."  
5. **Cap at 3 per user per day.** At $0.06 a call this is about discipline, but the discipline is the point.

Preserve user edits across re-extraction using per-field provenance (§8). Silently discarding someone's manual corrections because they clicked "try harder" is the kind of bug that makes people abandon a tool.

### The payoff

Storing every attempt means that after a few dozen resumes you can answer empirically: *did Sonnet actually beat Flash-Lite on the ones people escalated?* If not, delete the button and the app gets simpler. Most people guess at this forever — build the measurement in from the start.

---

## 8\. Editing

The editor is a form generated from the Zod schema, with the site template rendered live beside it from the same in-memory object. Save writes to Firestore; publish re-renders and uploads. Neither touches a model, so edits are instant and free.

Two things to build in from the start rather than retrofit:

**Per-field provenance.** Mark which fields came from the model and which the user edited, so re-extraction can preserve human corrections.

**Publish separate from save.** Editing shouldn't silently mutate a live public page.

---

## 9\. Build order

| Step | Build | Verify |
| :---- | :---- | :---- |
| **0** | Terraform bootstrap (state bucket, APIs), budget alert | `terraform plan` clean |
| **1** | Terraform: buckets, service accounts, IAM, Firestore, Eventarc | `apply` from scratch on empty project |
| **2** | `packages/schema` — Zod resume schema | ✅ **Done.** 48 tests, clean build, types export |
| **3** | **Local script:** PDF → Gemini → Zod-validated JSON | Correct output across all fixtures — but see §1: only category 1 exists so far |
| **4** | `packages/renderer` — Preact components \+ 3 themes | Renders from fixture JSON, no network |
| **5** | Firebase Auth \+ allowlist \+ app shell | Non-allowlisted account rejected |
| **6** | `apps/api` — signed upload URL | Valid token → URL; bad token → 401 |
| **7** | `apps/processor` \+ Eventarc, wrapping step 3 | Upload triggers processing end to end |
| **8** | Firestore status \+ realtime UI | Live progress without refresh |
| **9** | Editor \+ live preview reusing step 4 components | Edit → preview updates → save persists |
| **10** | Publish → GCS → Firebase Hosting, noindex header | Public URL loads; `curl -I` shows noindex |
| **11** | Escalation ladder \+ attempt history | Force a bad extraction, watch it climb |
| **12** | Hardening, dead-letter topic, teardown script | Replay an event twice → one render |

**We start at step 2\.** Steps 2–4 are the whole product and run entirely on your laptop with fast iteration — schema, extraction, rendering. Everything from step 5 on is plumbing around that core. Step 3 is the highest-leverage hour in the project.

Steps 0–1 come later; you only need the Vertex API enabled (§1) to begin.

---

## 10\. Terraform gotchas

Four things that will bite on first run:

**State bucket chicken-and-egg.** Terraform needs a GCS backend it hasn't created yet. Use a tiny `infra/bootstrap/` config with local state that creates only the state bucket, apply once, then point the main config at it. Commit it; it runs exactly once.

**Cloud Run needs an image before it can deploy.** Terraform can't create a service pointing at an image that doesn't exist. Deploy `gcr.io/cloudrun/hello` as a placeholder plus:

lifecycle { ignore\_changes \= \[template\[0\].containers\[0\].image\] }

Real deploys then go through `gcloud run deploy` or CI. Standard pattern, not a hack.

**Eventarc's hidden IAM requirement.** The Cloud Storage *service agent* needs `roles/pubsub.publisher` at project level. Different principal from your service accounts, not granted automatically, and the error message doesn't point at it. This is the most common first-run Eventarc failure.

**`disable_on_destroy = false`** on `google_project_service`, or teardown disables APIs other things depend on.

---

## 11\. Risks

- **Signed URL scope** — exact key, `application/pdf`, \~10MB cap, 15-min expiry. An unconstrained signed URL is a free anonymous file host.  
- **`signBlob` privilege escalation** — Cloud Run has no key file, so signing goes through the IAM `signBlob` API. Grant `roles/iam.serviceAccountTokenCreator` on the *specific* service account, never project-wide.  
- **Idempotency** — Eventarc is at-least-once. Claim jobs in a Firestore transaction or you'll pay for duplicate model calls and race two writers to the same file.  
- **Retry storms** — cap retries and dead-letter poison pills, or one bad PDF bills model calls for 24 hours.  
- **Handle collisions** — derive from UID or claim transactionally.  
- **Prompt injection → stored XSS** — downgraded but not gone. JSX escapes by default; still cap string lengths and reject `javascript:` URLs in link fields, which bypass escaping.  
- **Privacy** — generated sites contain real personal data. noindex by default, explicit consent, working delete.

---

## 12\. Open threads

1. **Handle scheme** — `/s/{uid-slug}` is collision-free and ugly; `/s/{name}` is pretty and needs claiming logic. For a showcase, pretty probably wins for your own site.  
2. **CI** — GitHub Actions with Workload Identity Federation gives keyless deploys. Worth it for a portfolio piece; the absence of long-lived credentials is itself something to show off.  
3. **Custom domain** on Firebase Hosting — cheap, and lands better than `*.web.app`.

---

## Reference links

- [Original repo](https://github.com/iaasacademy/ai-resume-builder-aws)  
- [Structured output on Vertex AI](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/maas/capabilities/structured-output)  
- [Gemini structured outputs / Zod](https://ai.google.dev/gemini-api/docs/structured-output)  
- [Anthropic Vertex SDK for TypeScript](https://github.com/anthropics/anthropic-sdk-typescript/tree/main/packages/vertex-sdk)  
- [Claude on Vertex AI in TypeScript](https://claude-cookbook.dev/vertex/)  
- [Eventarc retry / at-least-once delivery](https://cloud.google.com/eventarc/docs/retry-events)  
- [Cloud Storage triggers for Cloud Run](https://docs.cloud.google.com/run/docs/triggering/storage-triggers)  
- [V4 signing with Cloud Storage helpers](https://docs.cloud.google.com/storage/docs/access-control/signing-urls-with-helpers)

