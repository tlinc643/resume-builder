import { describe, expect, it } from "vitest";
import { Resume } from "./resume.js";
import {
  type VertexSchema,
  findUnsupportedKeys,
  schemaDepth,
  toVertexSchema,
} from "./vertex.js";

const schema = toVertexSchema(Resume);

function walk(node: VertexSchema, visit: (node: VertexSchema) => void): void {
  visit(node);
  if (node.items) walk(node.items, visit);
  if (node.properties) Object.values(node.properties).forEach((child) => walk(child, visit));
  node.anyOf?.forEach((child) => walk(child, visit));
}

function collect(node: VertexSchema): VertexSchema[] {
  const all: VertexSchema[] = [];
  walk(node, (n) => all.push(n));
  return all;
}

describe("Vertex responseSchema emission", () => {
  it("contains only keys Vertex actually honours", () => {
    // Vertex ignores unsupported keys silently, so this assertion is the only
    // thing standing between a stray `maxLength` and an unenforced constraint.
    expect(findUnsupportedKeys(schema)).toEqual([]);
  });

  it("inlines every shared definition — Vertex ignores $ref", () => {
    const serialized = JSON.stringify(schema);
    expect(serialized).not.toContain("$ref");
    expect(serialized).not.toContain("$defs");

    // ResumeDate is reused a dozen times; each use must carry its own body.
    const start = schema.properties?.["experience"]?.items?.properties?.["dates"]?.properties?.[
      "start"
    ];
    expect(Object.keys(start?.properties ?? {})).toEqual(["raw", "year", "month"]);
  });

  it("expresses nullability the OpenAPI way, not as a type union", () => {
    const email = schema.properties?.["basics"]?.properties?.["email"];
    expect(email?.nullable).toBe(true);
    expect(email?.type).toBe("string");

    for (const node of collect(schema)) {
      expect(Array.isArray(node.type)).toBe(false);
      expect(node.type).not.toBe("null");
    }
  });

  it("pins generation order so identifying fields come first", () => {
    const experience = schema.properties?.["experience"]?.items;
    expect(experience?.propertyOrdering?.slice(0, 4)).toEqual([
      "company",
      "role",
      "location",
      "dates",
    ]);
    for (const node of collect(schema)) {
      if (node.properties) {
        expect(node.propertyOrdering).toEqual(Object.keys(node.properties));
      }
    }
  });

  it("marks every property required, since absence is expressed as null", () => {
    for (const node of collect(schema)) {
      if (!node.properties) continue;
      expect([...(node.required ?? [])].sort()).toEqual(Object.keys(node.properties).sort());
    }
  });

  it("strips numeric bounds and array limits — too many states for Vertex's constrained decoder", () => {
    // minimum / maximum / minItems / maxItems are Vertex-documented but cause a
    // "too many states for serving" error on a schema this size.  Zod enforces
    // them post-extraction; they must not appear in the emitted schema.
    for (const node of collect(schema)) {
      expect(node).not.toHaveProperty("minimum");
      expect(node).not.toHaveProperty("maximum");
      expect(node).not.toHaveProperty("minItems");
      expect(node).not.toHaveProperty("maxItems");
    }
  });

  it("drops the constraints Vertex would ignore", () => {
    const name = schema.properties?.["basics"]?.properties?.["name"];
    expect(name?.type).toBe("string");
    expect(name).not.toHaveProperty("maxLength");
    expect(name).not.toHaveProperty("minLength");
    expect(name).not.toHaveProperty("pattern");
  });

  it("emits string enums the model can be constrained to", () => {
    const proficiency = schema.properties?.["languages"]?.items?.properties?.["proficiency"];
    expect(proficiency?.type).toBe("string");
    expect(proficiency?.enum).toContain("unspecified");
  });

  it("carries descriptions through — they are the prompt for each field", () => {
    const raw = schema.properties?.["experience"]?.items?.properties?.["dates"]?.properties?.[
      "start"
    ]?.properties?.["raw"];
    expect(raw?.description).toContain("exactly as printed");
  });

  it("stays within a nesting depth Vertex handles comfortably", () => {
    expect(schemaDepth(schema)).toBeLessThanOrEqual(8);
  });
});
