/**
 * Step 3 — local extraction script.
 * Usage: node --experimental-strip-types scripts/extract.ts <pdf-path> [--model <model-id>]
 *
 * Reads a PDF, sends it to Gemini with a structured-output schema derived from the
 * Zod Resume schema, validates the response with Resume.safeParse, and writes JSON
 * to stdout. Errors and progress go to stderr so the output can be piped cleanly.
 *
 * Run `pnpm --filter @resume/schema build` first if the dist/ is stale.
 * ADC must be active: `gcloud auth application-default print-access-token`.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { Resume, toVertexSchema } from "@resume/schema";

const DEFAULT_MODEL = "gemini-2.5-flash-lite";
const PROJECT = process.env["GOOGLE_CLOUD_PROJECT"] ?? "";
const LOCATION = process.env["GOOGLE_CLOUD_LOCATION"] ?? "us-central1";

const PROMPT =
  "Extract the resume from this PDF into the provided JSON schema. " +
  "Include all sections present. Return empty arrays for absent sections. " +
  "Do not invent information that is not present in the document.";

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  const modelIdx = args.indexOf("--model");
  const model = modelIdx !== -1 ? (args[modelIdx + 1] ?? DEFAULT_MODEL) : DEFAULT_MODEL;
  const positional = args.filter(
    (a, i) => !a.startsWith("--") && args[i - 1] !== "--model",
  );
  const pdfArg = positional[0];

  if (!pdfArg) {
    process.stderr.write(
      "Usage: node --experimental-strip-types scripts/extract.ts <pdf-path> [--model <model-id>]\n",
    );
    process.exit(1);
  }

  const pdfPath = resolve(pdfArg);
  const pdfBytes = await readFile(pdfPath);
  const b64 = pdfBytes.toString("base64");

  const ai = new GoogleGenAI({ vertexai: true, project: PROJECT, location: LOCATION });
  const schema = toVertexSchema(Resume);

  process.stderr.write(`model: ${model}\n`);
  process.stderr.write(`pdf:   ${pdfPath}\n`);

  const result = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "application/pdf", data: b64 } },
          { text: PROMPT },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: schema,
    },
  });

  const text = result.text;
  if (!text) {
    process.stderr.write("Error: model returned no text\n");
    process.exit(1);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    process.stderr.write("Error: model returned invalid JSON:\n");
    process.stderr.write(text + "\n");
    process.exit(1);
  }

  const validated = Resume.safeParse(parsed);
  if (!validated.success) {
    process.stderr.write("Zod validation failed:\n");
    for (const issue of validated.error.issues) {
      process.stderr.write(`  ${issue.path.join(".")}: ${issue.message}\n`);
    }
    process.exit(1);
  }

  process.stdout.write(JSON.stringify(validated.data, null, 2) + "\n");
}

main().catch((err: unknown) => {
  process.stderr.write(String(err) + "\n");
  process.exit(1);
});
