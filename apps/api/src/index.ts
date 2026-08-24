import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { verifyIdToken } from "./middleware/auth.js";
import { checkAllowlist } from "./middleware/allowlist.js";
import { jobs } from "./routes/jobs.js";
import type { Env } from "./types.js";

const PROJECT = process.env["GOOGLE_CLOUD_PROJECT"] ?? "";
if (!getApps().length) initializeApp({ projectId: PROJECT });

const app = new Hono<Env>();

const allowedOrigins = (process.env["CORS_ORIGIN"] ?? "http://localhost:5173").split(",");

app.use(
  cors({
    origin: (origin) =>
      allowedOrigins.includes(origin) ? origin : (allowedOrigins[0] ?? ""),
  }),
);

app.get("/health", (c) => c.json({ ok: true }));

// GET /me — checks auth + allowlist; the web app calls this on sign-in
app.get("/me", verifyIdToken, checkAllowlist, (c) =>
  c.json({ uid: c.get("uid"), email: c.get("email") }),
);

app.route("/jobs", jobs);

// Public: serve a published resume page. No auth — anyone with the link can view.
app.get("/s/:jobId", async (c) => {
  const jobId = c.req.param("jobId");
  const snap = await getFirestore().collection("jobs").doc(jobId).get();
  if (!snap.exists) return c.text("Not found", 404);
  const html = snap.data()?.["publishedHtml"] as string | undefined;
  if (!html) return c.text("Not published yet", 404);
  c.header("X-Robots-Tag", "noindex, nofollow");
  return c.html(html);
});

const port = Number(process.env["PORT"] ?? 8080);
serve({ fetch: app.fetch, port }, () => {
  process.stderr.write(`api listening on :${port}\n`);
});
