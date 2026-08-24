import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { initializeApp, getApps } from "firebase-admin/app";
import { processJob } from "./handler.js";

const PROJECT = process.env["GOOGLE_CLOUD_PROJECT"] ?? "";
if (!getApps().length) initializeApp({ projectId: PROJECT });

const app = new Hono();

// Eventarc sends GCS object.finalized events as HTTP POST with a CloudEvent body.
// Binary content mode: body = StorageObjectData JSON; CloudEvent attrs in ce-* headers.
// We only need `name` (the object path) to identify which job to process.
app.post("/", async (c) => {
  let objectName: string | undefined;
  try {
    const body = await c.req.json<Record<string, unknown>>();
    // Handle both binary (body = data) and structured (body.data = data) CloudEvent formats.
    const data = (typeof body["data"] === "object" && body["data"] !== null
      ? body["data"]
      : body) as Record<string, unknown>;
    objectName = typeof data["name"] === "string" ? data["name"] : undefined;
  } catch {
    return c.json({ error: "invalid body" }, 400);
  }

  if (!objectName) return c.json({ error: "missing object name" }, 400);

  // Path format: uploads/{uid}/{jobId}.pdf
  const match = /^uploads\/[^/]+\/([^/]+)\.pdf$/.exec(objectName);
  if (!match) {
    // Not a job upload (e.g. a different path). Ack it so Eventarc doesn't retry.
    return c.json({ ok: true, skipped: true });
  }
  const jobId = match[1]!;

  await processJob(jobId, objectName);
  return c.json({ ok: true, jobId });
});

const port = Number(process.env["PORT"] ?? 8081);
serve({ fetch: app.fetch, port }, () => {
  process.stderr.write(`processor listening on :${port}\n`);
});
