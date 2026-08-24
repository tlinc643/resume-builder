import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it } from "vitest";
import { normalizeUrl } from "./primitives.js";
import {
  CURRENT_SCHEMA_VERSION,
  RESUME_SECTIONS,
  Resume,
  StoredResume,
  emptyResume,
  type Experience,
} from "./resume.js";

function fixture(name: string): unknown {
  const path = fileURLToPath(new URL(`../fixtures/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("fixtures parse", () => {
  it.each(["minimal", "academic-cv"])("%s", (name) => {
    const result = Resume.safeParse(fixture(name));
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it("round-trips through JSON without drift", () => {
    const parsed = Resume.parse(fixture("minimal"));
    expect(Resume.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });

  it("keeps every section of a long academic CV", () => {
    const cv = Resume.parse(fixture("academic-cv"));
    expect(cv.publications).toHaveLength(2);
    expect(cv.publications[0]?.authors).toContain("Halvorsen, I.");
    expect(cv.awards).toHaveLength(1);
    expect(cv.volunteer).toHaveLength(1);
  });
});

describe("dates", () => {
  it("preserves unusual date labels verbatim", () => {
    const cv = Resume.parse(fixture("academic-cv"));
    const postdoc = cv.experience.find((e) => e.company.startsWith("Max Planck"));
    expect(postdoc?.dates.start.raw).toBe("Spring '17");
    expect(postdoc?.dates.start.year).toBe(2017);
    expect(postdoc?.dates.start.month).toBeNull();
  });

  it("marks ongoing roles as current with a null end year", () => {
    const cv = Resume.parse(fixture("minimal"));
    const currentRole = cv.experience[0];
    expect(currentRole?.dates.isCurrent).toBe(true);
    expect(currentRole?.dates.end.year).toBeNull();
    expect(currentRole?.dates.end.raw).toBe("Present");
  });

  it("rejects an impossible month", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["experience"][0].dates.start.month = 13;
    expect(Resume.safeParse(broken).success).toBe(false);
  });
});

describe("url safety (HANDOFF §11)", () => {
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "",
    "   ",
  ])("rejects %j", (value) => {
    expect(normalizeUrl(value)).toBeNull();
  });

  it("normalizes scheme-less URLs to https", () => {
    expect(normalizeUrl("github.com/danaok")).toBe("https://github.com/danaok");
  });

  it("normalizes on parse, so stored JSON is canonical", () => {
    const parsed = Resume.parse(fixture("minimal"));
    expect(parsed.basics.links[0]?.url).toBe("https://github.com/danaok");
  });

  it("fails the whole extraction when a link carries a dangerous scheme", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["basics"].links[0].url = "javascript:alert(document.cookie)";
    const result = Resume.safeParse(broken);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["basics", "links", 0, "url"]);
  });
});

describe("length caps (HANDOFF §11)", () => {
  it("rejects a bulk-text injection into a short field", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["experience"][0].company = "A".repeat(5_000);
    expect(Resume.safeParse(broken).success).toBe(false);
  });

  it("rejects control characters", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["basics"].name = "Dana\u0000Okafor";
    expect(Resume.safeParse(broken).success).toBe(false);
  });

  it("caps array length so a runaway generation is a hard failure", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["experience"] = Array.from({ length: 61 }, () => broken["experience"][0]);
    expect(Resume.safeParse(broken).success).toBe(false);
  });
});

describe("required fields drive escalation (HANDOFF §7 stage 2)", () => {
  it("rejects an empty name", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    broken["basics"].name = "   ";
    expect(Resume.safeParse(broken).success).toBe(false);
  });

  it("rejects a missing section rather than defaulting it", () => {
    const broken = structuredClone(fixture("minimal")) as Record<string, any>;
    delete broken["projects"];
    expect(Resume.safeParse(broken).success).toBe(false);
  });

  it("accepts an empty resume shell", () => {
    expect(Resume.safeParse(emptyResume("Someone")).success).toBe(true);
  });
});

describe("types and stored shape", () => {
  it("exports inferred types usable as renderer props", () => {
    const cv = Resume.parse(fixture("minimal"));
    expectTypeOf(cv.experience[0]).toEqualTypeOf<Experience | undefined>();
    expectTypeOf(cv.basics.name).toEqualTypeOf<string>();
    expectTypeOf(cv.basics.email).toEqualTypeOf<string | null>();
  });

  it("stamps a schema version only on the stored shape", () => {
    const cv = Resume.parse(fixture("minimal"));
    expect(StoredResume.safeParse(cv).success).toBe(false);
    expect(
      StoredResume.safeParse({ ...cv, schemaVersion: CURRENT_SCHEMA_VERSION }).success,
    ).toBe(true);
  });

  it("lists every non-basics section exactly once", () => {
    const keys = Object.keys(emptyResume()).filter((key) => key !== "basics");
    expect([...RESUME_SECTIONS].sort()).toEqual(keys.sort());
  });
});
