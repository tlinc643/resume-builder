import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  getAtPath,
  initialProvenance,
  leafPaths,
  mergeReextraction,
  recordEdits,
  userEditedPaths,
} from "./provenance.js";
import { Resume } from "./resume.js";

function loadFixture(name: string): Resume {
  const path = fileURLToPath(new URL(`../fixtures/${name}.json`, import.meta.url));
  return Resume.parse(JSON.parse(readFileSync(path, "utf8")));
}

const base = () => loadFixture("minimal");

describe("leaf paths", () => {
  it("addresses individual bullets, not whole lists", () => {
    const paths = leafPaths(base());
    expect(paths).toContain("experience.0.highlights.1");
    expect(paths).toContain("basics.location.city");
  });

  it("represents an empty array as a single path", () => {
    expect(leafPaths({ items: [] })).toEqual(["items"]);
  });
});

describe("recording edits", () => {
  it("starts with everything attributed to the model", () => {
    const provenance = initialProvenance(base());
    expect(userEditedPaths(provenance)).toEqual([]);
    expect(provenance["basics.name"]).toBe("model");
  });

  it("marks only what actually changed", () => {
    const before = base();
    const after = base();
    after.experience[0]!.role = "Staff Backend Engineer";

    const provenance = recordEdits(before, after, initialProvenance(before));
    expect(userEditedPaths(provenance)).toEqual(["experience.0.role"]);
  });

  it("keeps earlier edits when a later save touches something else", () => {
    const v1 = base();
    const v2 = base();
    v2.basics.headline = "Staff Engineer";
    let provenance = recordEdits(v1, v2, initialProvenance(v1));

    const v3 = structuredClone(v2);
    v3.experience[0]!.highlights[0] = "Rewrote ingestion; p50 fell from 42s to 3s.";
    provenance = recordEdits(v2, v3, provenance);

    expect(userEditedPaths(provenance).sort()).toEqual([
      "basics.headline",
      "experience.0.highlights.0",
    ]);
  });

  it("forgets paths that no longer exist", () => {
    const before = base();
    const after = base();
    after.experience.pop();
    const provenance = recordEdits(before, after, initialProvenance(before));
    expect(provenance["experience.1.company"]).toBeUndefined();
  });
});

describe("merging a re-extraction (HANDOFF §7, §8)", () => {
  it("keeps user edits and takes model improvements everywhere else", () => {
    const current = base();
    const edited = base();
    edited.basics.headline = "Staff Backend Engineer";
    const provenance = recordEdits(current, edited, initialProvenance(current));

    const fresh = base();
    fresh.basics.headline = "Backend Engineer";
    fresh.experience[0]!.highlights.push("Mentored two junior engineers.");

    const merged = mergeReextraction(edited, provenance, fresh);

    expect(merged.resume.basics.headline).toBe("Staff Backend Engineer");
    expect(merged.resume.experience[0]!.highlights).toHaveLength(3);
    expect(merged.dropped).toEqual([]);
  });

  it("follows an edited entry when the new extraction reorders the list", () => {
    const current = base();
    const edited = base();
    edited.experience[1]!.role = "Founding Backend Engineer";
    const provenance = recordEdits(current, edited, initialProvenance(current));

    // A stronger model finds an extra job and puts it first, shifting indices.
    const fresh = base();
    fresh.experience.unshift({
      ...base().experience[0]!,
      company: "Sable Analytics",
      role: "Contract Engineer",
    });
    expect(fresh.experience[2]!.company).toBe("Pallet Software");

    const merged = mergeReextraction(edited, provenance, fresh);

    // The edit belonged to Pallet Software and must still be on Pallet Software.
    expect(merged.resume.experience[2]!.role).toBe("Founding Backend Engineer");
    expect(merged.resume.experience[0]!.role).toBe("Contract Engineer");
    expect(merged.preserved).toContain("experience.2.role");
  });

  it("reports edits it could not place instead of silently losing them", () => {
    const current = base();
    const edited = base();
    edited.experience[1]!.role = "Founding Backend Engineer";
    const provenance = recordEdits(current, edited, initialProvenance(current));

    // The re-extraction merges the two jobs into one — the edited entry is gone.
    const fresh = base();
    fresh.experience = [fresh.experience[0]!];

    const merged = mergeReextraction(edited, provenance, fresh);

    expect(merged.preserved).toEqual([]);
    expect(merged.dropped).toEqual(["experience.1.role"]);
  });

  it("produces a resume that still validates", () => {
    const current = base();
    const edited = base();
    edited.basics.email = "dana.okafor@example.com";
    const provenance = recordEdits(current, edited, initialProvenance(current));

    const merged = mergeReextraction(edited, provenance, loadFixture("minimal"));
    expect(Resume.safeParse(merged.resume).success).toBe(true);
    expect(getAtPath(merged.resume, "basics.email")).toBe("dana.okafor@example.com");
  });

  it("re-attributes provenance in the new index space", () => {
    const current = base();
    const edited = base();
    edited.experience[1]!.role = "Founding Backend Engineer";
    const provenance = recordEdits(current, edited, initialProvenance(current));

    const fresh = base();
    fresh.experience.unshift({ ...base().experience[0]!, company: "Sable Analytics" });

    const merged = mergeReextraction(edited, provenance, fresh);
    expect(userEditedPaths(merged.provenance)).toEqual(["experience.2.role"]);
  });

  it("does not mutate the inputs", () => {
    const edited = base();
    edited.basics.headline = "Staff Backend Engineer";
    const provenance = recordEdits(base(), edited, initialProvenance(base()));

    const fresh = base();
    const frozen = structuredClone(fresh);
    mergeReextraction(edited, provenance, fresh);
    expect(fresh).toEqual(frozen);
  });
});
