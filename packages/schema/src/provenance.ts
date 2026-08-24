import type { Resume } from "./resume.js";

/**
 * Per-field provenance (HANDOFF §8).
 *
 * The problem this solves: a user fixes three fields by hand, then clicks
 * "re-extract with a more capable model" (§7 stage 4). The new extraction is a
 * whole new document. Overwriting their corrections is the kind of bug that
 * makes people stop trusting a tool, so we need to know which fields were theirs.
 *
 * The map lives *beside* `resumeJson`, not inside it — keyed by JSON path:
 *
 *   { "basics.email": "user", "experience.1.role": "user" }
 *
 * Keeping it separate matters. The moment provenance is embedded in the resume,
 * every leaf becomes `{ value, source }`: the Vertex responseSchema doubles in
 * size, the renderer reads `.value` everywhere, and the model is being asked to
 * fill in bookkeeping it knows nothing about.
 */

export type FieldSource = "model" | "user";

/** JSON path (dot-separated, array indices as numbers) to who last set it. */
export type ProvenanceMap = Record<string, FieldSource>;

/**
 * Identity fields used to re-align arrays across extractions.
 *
 * Paths are index-free. Without this, provenance is pinned to array positions,
 * and a re-extraction that finds one extra job shifts every index by one —
 * silently reapplying the user's edited job title to the wrong employer, which
 * is worse than losing the edit.
 */
const ARRAY_IDENTITY: Record<string, readonly string[]> = {
  experience: ["company", "role"],
  education: ["institution", "degree"],
  skills: ["category"],
  projects: ["name"],
  certifications: ["name"],
  publications: ["title"],
  awards: ["title"],
  languages: ["name"],
  volunteer: ["organization", "role"],
  "basics.links": ["url"],
};

const INDEX_SEGMENT = /^\d+$/;

/** "experience.1.role" -> "experience.role". Used to look up config by shape. */
function stripIndices(path: string): string {
  return path
    .split(".")
    .filter((segment) => !INDEX_SEGMENT.test(segment))
    .join(".");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Every leaf path in a value. Arrays of strings get one path per element, so a
 * user rewriting a single bullet does not pin the whole list.
 */
export function leafPaths(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return prefix === "" ? [] : [prefix];
    return value.flatMap((entry, index) => leafPaths(entry, `${prefix}${prefix ? "." : ""}${index}`));
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return prefix === "" ? [] : [prefix];
    return keys.flatMap((key) => leafPaths(value[key], `${prefix}${prefix ? "." : ""}${key}`));
  }
  return prefix === "" ? [] : [prefix];
}

export function getAtPath(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const segment of path.split(".")) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (isPlainObject(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
    if (current === undefined) return undefined;
  }
  return current;
}

/** Writes `value` at `path`, but only where the containing structure already exists. */
function setAtPath(root: unknown, path: string, value: unknown): boolean {
  const segments = path.split(".");
  const last = segments.pop();
  if (last === undefined) return false;

  let current: unknown = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index >= current.length) return false;
      current = current[index];
    } else if (isPlainObject(current)) {
      if (!(segment in current)) return false;
      current = current[segment];
    } else {
      return false;
    }
  }

  if (Array.isArray(current)) {
    const index = Number(last);
    if (!Number.isInteger(index) || index >= current.length) return false;
    current[index] = value;
    return true;
  }
  if (isPlainObject(current) && last in current) {
    current[last] = value;
    return true;
  }
  return false;
}

/**
 * Compares two leaf values.
 *
 * `leafPaths` stops at empty containers, so a leaf is usually a primitive but is
 * sometimes `[]` or `{}`. Those must compare by emptiness, not identity —
 * otherwise every empty section in a cloned resume looks like a user edit.
 */
function sameLeaf(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === 0 && b.length === 0;
  if (isPlainObject(a) && isPlainObject(b)) {
    return Object.keys(a).length === 0 && Object.keys(b).length === 0;
  }
  return Object.is(a, b);
}

/** Fresh extraction: everything came from the model. */
export function initialProvenance(resume: Resume): ProvenanceMap {
  const map: ProvenanceMap = {};
  for (const path of leafPaths(resume)) map[path] = "model";
  return map;
}

/**
 * Records a user edit by diffing before against after.
 *
 * Diffing rather than trusting the editor to report which field changed: the
 * editor will grow new widgets, and a widget that forgets to report is a silent
 * data-loss bug. The diff cannot forget.
 */
export function recordEdits(
  previous: Resume,
  next: Resume,
  provenance: ProvenanceMap,
): ProvenanceMap {
  const updated: ProvenanceMap = { ...provenance };

  for (const path of leafPaths(next)) {
    const before = getAtPath(previous, path);
    const after = getAtPath(next, path);
    if (before === undefined && after !== undefined) {
      updated[path] = "user";
    } else if (!sameLeaf(before, after)) {
      updated[path] = "user";
    } else {
      updated[path] ??= "model";
    }
  }

  // Drop provenance for paths that no longer exist, so the map cannot grow
  // without bound across many re-extractions.
  const live = new Set(leafPaths(next));
  for (const path of Object.keys(updated)) {
    if (!live.has(path)) delete updated[path];
  }

  return updated;
}

export function userEditedPaths(provenance: ProvenanceMap): string[] {
  return Object.entries(provenance)
    .filter(([, source]) => source === "user")
    .map(([path]) => path);
}

function normalizeForMatch(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/\s+/g, " ") : "";
}

/**
 * Greedily matches entries in two versions of the same array by identity fields.
 * Returns current-index -> fresh-index for entries confident enough to pair.
 */
function alignArray(
  currentItems: unknown[],
  freshItems: unknown[],
  identityFields: readonly string[],
): Map<number, number> {
  const scores: Array<{ current: number; fresh: number; score: number }> = [];

  currentItems.forEach((currentItem, currentIndex) => {
    freshItems.forEach((freshItem, freshIndex) => {
      if (!isPlainObject(currentItem) || !isPlainObject(freshItem)) return;
      let score = 0;
      for (const field of identityFields) {
        const a = normalizeForMatch(currentItem[field]);
        const b = normalizeForMatch(freshItem[field]);
        if (a !== "" && a === b) score += 1;
      }
      if (score > 0) scores.push({ current: currentIndex, fresh: freshIndex, score });
    });
  });

  scores.sort((a, b) => b.score - a.score);

  const pairs = new Map<number, number>();
  const usedFresh = new Set<number>();
  for (const { current, fresh } of scores) {
    if (pairs.has(current) || usedFresh.has(fresh)) continue;
    pairs.set(current, fresh);
    usedFresh.add(fresh);
  }
  return pairs;
}

/**
 * Translates a path from the current resume's index space into the fresh one.
 * Returns null when an array entry has no counterpart — the job the user edited
 * is simply not in the new extraction, so there is nowhere to put their edit.
 */
function translatePath(
  path: string,
  current: unknown,
  fresh: unknown,
  alignments: Map<string, Map<number, number>>,
): string | null {
  const segments = path.split(".");
  const translated: string[] = [];
  let currentNode: unknown = current;
  let freshNode: unknown = fresh;

  for (const segment of segments) {
    if (Array.isArray(currentNode) && INDEX_SEGMENT.test(segment)) {
      const arrayPath = stripIndices(translated.join("."));
      const identityFields = ARRAY_IDENTITY[arrayPath];
      const currentIndex = Number(segment);

      let freshIndex: number | undefined;
      if (identityFields && Array.isArray(freshNode)) {
        let alignment = alignments.get(translated.join("."));
        if (!alignment) {
          alignment = alignArray(currentNode, freshNode, identityFields);
          alignments.set(translated.join("."), alignment);
        }
        freshIndex = alignment.get(currentIndex);
      } else {
        // Arrays of scalars (bullet lists, skill items) have no identity fields;
        // position is the only handle we have.
        freshIndex = currentIndex;
      }

      if (freshIndex === undefined) return null;
      if (!Array.isArray(freshNode) || freshIndex >= freshNode.length) return null;

      translated.push(String(freshIndex));
      currentNode = currentNode[currentIndex];
      freshNode = freshNode[freshIndex];
      continue;
    }

    translated.push(segment);
    currentNode = isPlainObject(currentNode) ? currentNode[segment] : undefined;
    freshNode = isPlainObject(freshNode) ? freshNode[segment] : undefined;
    if (freshNode === undefined) return null;
  }

  return translated.join(".");
}

export interface MergeResult {
  resume: Resume;
  provenance: ProvenanceMap;
  /** Paths where a user edit was carried across, in the new resume's index space. */
  preserved: string[];
  /** Paths whose edits could not be placed — the entry vanished in the new extraction. */
  dropped: string[];
}

/**
 * Merges a re-extraction over the current resume, keeping user-edited fields.
 *
 * The result is the fresh extraction everywhere the user never intervened, and
 * the user's value everywhere they did. `dropped` is deliberately surfaced
 * rather than swallowed: if the stronger model restructured the document so
 * heavily that someone's corrections have nowhere to land, the UI should be able
 * to say so instead of pretending nothing was lost.
 */
export function mergeReextraction(
  current: Resume,
  currentProvenance: ProvenanceMap,
  fresh: Resume,
): MergeResult {
  const merged = structuredClone(fresh);
  const alignments = new Map<string, Map<number, number>>();
  const preserved: string[] = [];
  const dropped: string[] = [];

  for (const path of userEditedPaths(currentProvenance)) {
    const value = getAtPath(current, path);
    if (value === undefined) continue;

    const target = translatePath(path, current, merged, alignments);
    if (target === null || !setAtPath(merged, target, value)) {
      dropped.push(path);
      continue;
    }
    preserved.push(target);
  }

  const provenance: ProvenanceMap = {};
  for (const path of leafPaths(merged)) provenance[path] = "model";
  for (const path of preserved) provenance[path] = "user";

  return { resume: merged, provenance, preserved, dropped };
}
