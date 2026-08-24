import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { Storage } from "@google-cloud/storage";
import { GoogleGenAI } from "@google/genai";
import { Resume, CURRENT_SCHEMA_VERSION, toVertexSchema, initialProvenance } from "@resume/schema";

const PROJECT = process.env["GOOGLE_CLOUD_PROJECT"] ?? "";
const BUCKET = process.env["GCS_UPLOADS_BUCKET"] ?? "";
const LOCATION = process.env["GOOGLE_CLOUD_LOCATION"] ?? "us-central1";

const storage = new Storage({ projectId: PROJECT });

const PROMPT =
  "Extract the resume from this PDF into the provided JSON schema. " +
  "Include all sections present. Return empty arrays for absent sections. " +
  "Do not invent information that is not present in the document.";

// Escalation ladder — stages 1–3 per HANDOFF §7.
// Stage 3 uses a higher thinking budget to get Gemini to reason harder.
const STAGES = [
  { model: "gemini-2.5-flash-lite", thinkingBudget: undefined },
  { model: "gemini-2.5-flash", thinkingBudget: undefined },
  { model: "gemini-2.5-flash", thinkingBudget: 8000 },
] as const;

export async function processJob(jobId: string, pdfPath: string): Promise<void> {
  const db = getFirestore();
  const jobRef = db.collection("jobs").doc(jobId);

  // Idempotency: atomically claim "pending" → "processing".
  // If already claimed or finished, skip — Eventarc is at-least-once.
  const claimed = await db.runTransaction(async (txn) => {
    const snap = await txn.get(jobRef);
    const data = snap.data();
    if (!data || data["status"] !== "pending") return false;
    txn.update(jobRef, { status: "processing" });
    return true;
  });
  if (!claimed) {
    process.stderr.write(`[${jobId}] skipped — not pending\n`);
    return;
  }

  try {
    await runExtraction(jobId, pdfPath, jobRef);
  } catch (err) {
    // Transient failure (GCS download, Firebase network). Reset to "pending" so
    // Eventarc can retry the event delivery.
    process.stderr.write(`[${jobId}] transient error, resetting: ${err}\n`);
    await jobRef.update({ status: "pending" }).catch(() => {});
    throw err; // propagate → HTTP 500 → Eventarc retries
  }
}

async function runExtraction(
  jobId: string,
  pdfPath: string,
  jobRef: FirebaseFirestore.DocumentReference,
): Promise<void> {
  // Download PDF from GCS.
  const [pdfBytes] = await storage.bucket(BUCKET).file(pdfPath).download();

  // Validate magic bytes — reject anything that isn't a PDF.
  if (pdfBytes.length < 4 || pdfBytes.slice(0, 4).toString("ascii") !== "%PDF") {
    await jobRef.update({ status: "failed" });
    process.stderr.write(`[${jobId}] failed: not a valid PDF\n`);
    return;
  }

  const pdfB64 = pdfBytes.toString("base64");
  const ai = new GoogleGenAI({ vertexai: true, project: PROJECT, location: LOCATION });
  const responseSchema = toVertexSchema(Resume);

  for (let i = 0; i < STAGES.length; i++) {
    const stage = STAGES[i]!;
    const stageNum = i + 1;
    const attemptRef = jobRef.collection("attempts").doc(String(stageNum));
    const t0 = Date.now();

    try {
      const genResult = await ai.models.generateContent({
        model: stage.model,
        contents: [{ role: "user", parts: [
          { inlineData: { mimeType: "application/pdf", data: pdfB64 } },
          { text: PROMPT },
        ]}],
        config: {
          responseMimeType: "application/json",
          responseSchema,
          ...(stage.thinkingBudget !== undefined
            ? { thinkingConfig: { thinkingBudget: stage.thinkingBudget } }
            : {}),
        },
      });

      const rawText = genResult.text ?? "";
      const latencyMs = Date.now() - t0;

      // Parse JSON.
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        await attemptRef.set({ model: stage.model, rawText, valid: false, zodErrors: ["JSON parse failed"], latencyMs, createdAt: Timestamp.now() });
        await jobRef.update({ attemptCount: FieldValue.increment(1), lastModel: stage.model });
        process.stderr.write(`[${jobId}] stage ${stageNum}: JSON parse failed\n`);
        continue;
      }

      // Zod validate.
      const parseResult = Resume.safeParse(parsed);
      if (!parseResult.success) {
        const zodErrors = parseResult.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`);
        await attemptRef.set({ model: stage.model, rawText, valid: false, zodErrors, latencyMs, createdAt: Timestamp.now() });
        await jobRef.update({ attemptCount: FieldValue.increment(1), lastModel: stage.model });
        process.stderr.write(`[${jobId}] stage ${stageNum}: Zod failed (${zodErrors.length} errors)\n`);
        continue;
      }

      // Success — write result.
      await attemptRef.set({ model: stage.model, rawText, valid: true, zodErrors: [], latencyMs, createdAt: Timestamp.now() });
      await jobRef.update({
        status: "done",
        resumeJson: parseResult.data,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        provenance: initialProvenance(parseResult.data),
        attemptCount: FieldValue.increment(1),
        lastModel: stage.model,
      });
      process.stderr.write(`[${jobId}] done in ${latencyMs}ms (stage ${stageNum}, ${stage.model})\n`);
      return;

    } catch (err) {
      // Model call error (network, quota, etc.) — record and try next stage.
      const latencyMs = Date.now() - t0;
      await attemptRef.set({ model: stage.model, rawText: "", valid: false, zodErrors: [String(err)], latencyMs, createdAt: Timestamp.now() });
      await jobRef.update({ attemptCount: FieldValue.increment(1), lastModel: stage.model });
      process.stderr.write(`[${jobId}] stage ${stageNum} model error: ${err}\n`);
    }
  }

  // All three stages exhausted.
  await jobRef.update({ status: "failed" });
  process.stderr.write(`[${jobId}] failed after all escalation stages\n`);
}
