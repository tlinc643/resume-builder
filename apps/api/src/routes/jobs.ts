import { randomUUID } from "node:crypto";
import { Storage } from "@google-cloud/storage";
import { GoogleAuth, Impersonated } from "google-auth-library";
import { GoogleGenAI } from "@google/genai";
import { Hono } from "hono";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { renderResume } from "@resume/renderer";
import { Resume, toVertexSchema, mergeReextraction } from "@resume/schema";
import type { ProvenanceMap } from "@resume/schema";
import { verifyIdToken } from "../middleware/auth.js";
import { checkAllowlist } from "../middleware/allowlist.js";
import type { Env } from "../types.js";

const PROJECT = process.env["GOOGLE_CLOUD_PROJECT"] ?? "";
const BUCKET = process.env["GCS_UPLOADS_BUCKET"] ?? "";
// SIGNING_SA: only needed locally. User ADC has no private key so it can't sign
// blobs directly; impersonating the SA gives it a signing-capable credential.
// On Cloud Run the runtime SA signs its own blobs without this.
const SIGNING_SA = process.env["SIGNING_SA"];
const UPLOAD_TTL_MS = 15 * 60 * 1000;

// Deferred so the impersonation handshake doesn't block startup.
let _storage: Storage | null = null;
async function getStorage(): Promise<Storage> {
  if (_storage) return _storage;
  if (SIGNING_SA) {
    const auth = new GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    });
    const source = await auth.getClient();
    const impersonated = new Impersonated({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sourceClient: source as any,
      targetPrincipal: SIGNING_SA,
      lifetime: 3600,
      delegates: [],
      targetScopes: ["https://www.googleapis.com/auth/cloud-platform"],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _storage = new Storage({ projectId: PROJECT, authClient: impersonated as any });
  } else {
    _storage = new Storage({ projectId: PROJECT });
  }
  return _storage;
}

const VALID_THEMES = ["classic", "modern", "minimal"] as const;
type Theme = (typeof VALID_THEMES)[number];
function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (VALID_THEMES as readonly string[]).includes(v);
}

export const jobs = new Hono<Env>();

jobs.post("/", verifyIdToken, checkAllowlist, async (c) => {
  const uid = c.get("uid");

  let body: { theme?: unknown; filename?: unknown } = {};
  try {
    body = await c.req.json<typeof body>();
  } catch {
    // empty or non-JSON body — use defaults
  }

  const theme: Theme = isTheme(body.theme) ? body.theme : "modern";
  const jobId = randomUUID();
  const pdfPath = `uploads/${uid}/${jobId}.pdf`;

  await getFirestore()
    .collection("jobs")
    .doc(jobId)
    .set({
      uid,
      status: "pending",
      theme,
      pdfPath,
      resumeJson: null,
      published: null,
      attemptCount: 0,
      lastModel: null,
      createdAt: Timestamp.now(),
    });

  const storage = await getStorage();
  const [uploadUrl] = await storage
    .bucket(BUCKET)
    .file(pdfPath)
    .getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + UPLOAD_TTL_MS,
      contentType: "application/pdf",
    });

  return c.json({ jobId, uploadUrl }, 201);
});

// Dev-only: when set, the API triggers the processor directly after upload
// so there's no need to manually curl. In production leave unset — Eventarc handles it.
const PROCESSOR_URL = process.env["PROCESSOR_URL"];

jobs.post("/:jobId/trigger", verifyIdToken, async (c) => {
  if (!PROCESSOR_URL) return c.json({ ok: true, skipped: true });

  const uid = c.get("uid");
  const jobId = c.req.param("jobId");

  const snap = await getFirestore().collection("jobs").doc(jobId).get();
  if (!snap.exists) return c.json({ error: "not found" }, 404);
  if (snap.data()?.["uid"] !== uid) return c.json({ error: "not found" }, 404);

  const pdfPath = snap.data()?.["pdfPath"] as string;

  // Fire-and-forget — processor responds when extraction is done, we don't wait
  fetch(PROCESSOR_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: pdfPath }),
  }).catch(() => {});

  return c.json({ ok: true });
});

const LOCATION = process.env["GOOGLE_CLOUD_LOCATION"] ?? "us-central1";
const REEXTRACT_MODEL = "gemini-2.5-flash";
const REEXTRACT_THINKING = 8000;
const REEXTRACT_PROMPT =
  "Extract the resume from this PDF into the provided JSON schema. " +
  "Include all sections present. Return empty arrays for absent sections. " +
  "Do not invent information that is not present in the document.";

jobs.post("/:jobId/reextract", verifyIdToken, async (c) => {
  const uid = c.get("uid");
  const jobId = c.req.param("jobId");

  const db = getFirestore();
  const snap = await db.collection("jobs").doc(jobId).get();
  if (!snap.exists) return c.json({ error: "not found" }, 404);

  const data = snap.data()!;
  if (data["uid"] !== uid) return c.json({ error: "not found" }, 404);
  if (!data["pdfPath"]) return c.json({ error: "no pdf" }, 400);

  const storage = await getStorage();
  const [pdfBytes] = await storage.bucket(BUCKET).file(data["pdfPath"] as string).download();
  const pdfB64 = pdfBytes.toString("base64");

  const ai = new GoogleGenAI({ vertexai: true, project: PROJECT, location: LOCATION });
  const responseSchema = toVertexSchema(Resume);

  const genResult = await ai.models.generateContent({
    model: REEXTRACT_MODEL,
    contents: [{ role: "user", parts: [
      { inlineData: { mimeType: "application/pdf", data: pdfB64 } },
      { text: REEXTRACT_PROMPT },
    ]}],
    config: {
      responseMimeType: "application/json",
      responseSchema,
      thinkingConfig: { thinkingBudget: REEXTRACT_THINKING },
    },
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(genResult.text ?? "");
  } catch {
    return c.json({ error: "model returned invalid JSON" }, 502);
  }

  const parseResult = Resume.safeParse(parsed);
  if (!parseResult.success) {
    const issues = parseResult.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`);
    return c.json({ error: "validation failed", issues }, 502);
  }

  const existing = (data["resumeJson"] ?? {}) as Resume;
  const provenance = (data["provenance"] ?? {}) as ProvenanceMap;
  const { resume: merged, provenance: newProv } = mergeReextraction(existing, provenance, parseResult.data);

  await snap.ref.update({ resumeJson: merged, provenance: newProv });

  return c.json({ ok: true });
});

const SITE_URL = process.env["SITE_URL"] ?? "http://localhost:8080";

jobs.post("/:jobId/publish", verifyIdToken, async (c) => {
  const uid = c.get("uid");
  const jobId = c.req.param("jobId");

  const snap = await getFirestore().collection("jobs").doc(jobId).get();
  if (!snap.exists) return c.json({ error: "not found" }, 404);

  const data = snap.data()!;
  if (data["uid"] !== uid) return c.json({ error: "not found" }, 404);
  if (!data["resumeJson"]) return c.json({ error: "not ready" }, 400);

  const theme = isTheme(data["theme"]) ? data["theme"] : "modern";
  const html = renderResume(data["resumeJson"] as Resume, theme);
  const url = `${SITE_URL}/s/${jobId}`;

  await snap.ref.update({
    published: { url, at: new Date().toISOString(), noindex: true },
    publishedHtml: html,
  });

  return c.json({ url });
});
