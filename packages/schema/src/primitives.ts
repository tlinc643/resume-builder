import { z } from "zod";

/**
 * Length caps. These exist for two reasons (HANDOFF §11):
 *
 *  1. A resume PDF is untrusted input. Prompt injection can make the model emit
 *     arbitrary strings, which we later render into a public page. JSX escapes
 *     by default, so the residual risk is bulk — a megabyte of text in a field
 *     that should hold a job title. Caps make that a validation failure.
 *  2. A cap that trips is a machine-detectable hard failure, so it feeds the
 *     escalation ladder (§7 stage 2) instead of silently producing a broken site.
 *
 * Vertex ignores `minLength`/`maxLength` in a responseSchema, so these are
 * enforced by Zod after generation, never by the decoder.
 */
export const LIMITS = {
  /** Names, titles, companies, single skills. */
  shortText: 160,
  /** Headlines, one-line descriptions, venue names. */
  mediumText: 400,
  /** Bullet points, summaries, abstracts. */
  longText: 2_000,
  /** Date labels as written: "Spring '19", "Jan 2020 – Present". */
  dateLabel: 80,
  url: 2_048,
} as const;

/**
 * C0/C1 control characters, excluding tab, newline and carriage return.
 * Their presence in extracted text signals either a broken PDF decode or a
 * deliberate attempt to smuggle something past a downstream consumer.
 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

/** A trimmed, length-capped, control-character-free string. */
export function text(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => !CONTROL_CHARS.test(value), {
      error: "Must not contain control characters",
    });
}

/** Same, but must be non-empty after trimming. Use for fields we refuse to publish without. */
export function requiredText(max: number) {
  return text(max).refine((value) => value.length > 0, {
    error: "Must not be empty",
  });
}

/**
 * `javascript:` and `data:` URLs bypass JSX escaping entirely — the value never
 * appears as text, it becomes an `href`. This is the one place where the
 * renderer's escape-by-default guarantee does not hold, so the schema is where
 * it has to be stopped (HANDOFF §11).
 */
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

const HAS_SCHEME = /^[a-z][a-z0-9+.\-]*:/i;

/**
 * Returns a canonical absolute URL, or null if the input is unsafe or unparseable.
 *
 * Resumes routinely write "github.com/alice" with no scheme, so a scheme-less
 * value is assumed to be https. Anything that *does* carry a scheme must carry
 * one we allow — that check happens before any assumption is made, so
 * "javascript:alert(1)" is rejected rather than turned into a https URL.
 */
export function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (value === "") return null;

  const candidate = HAS_SCHEME.test(value) ? value : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (!SAFE_PROTOCOLS.has(parsed.protocol)) return null;
  if (parsed.protocol !== "mailto:" && parsed.hostname === "") return null;
  return parsed.toString();
}

/**
 * A URL field. Parsing normalizes, so the stored JSON is always canonical and
 * the renderer never has to guess. `z.input` is the model-facing shape (a raw
 * string), `z.output` is what everything downstream sees.
 */
export const urlField = text(LIMITS.url)
  .refine((value) => normalizeUrl(value) !== null, {
    error: "Must be an absolute http(s) or mailto URL",
  })
  .transform((value) => normalizeUrl(value) as string);

export const emailField = text(LIMITS.shortText).refine(
  (value) => z.email().safeParse(value).success,
  { error: "Must be a valid email address" },
);
