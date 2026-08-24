import { z } from "zod";

/**
 * Zod is the source of truth; Vertex gets a derived, reduced copy.
 *
 * Vertex AI's `responseSchema` accepts a small subset of OpenAPI/JSON Schema and
 * **silently ignores** everything else. Silent is the dangerous part: emit
 * `maxLength` and the decoder is not constrained by it, but nothing tells you
 * that. So rather than hand Vertex whatever `z.toJSONSchema` produces, we strip
 * the schema down to exactly what the docs list as supported, and assert in a
 * test that nothing else survives.
 *
 * Supported per Vertex docs (August 2026):
 *   anyOf, description, enum (string only), format, items, maximum, maxItems,
 *   minimum, minItems, nullable, properties, propertyOrdering, required
 *
 * Notably absent, and therefore stripped here:
 *   $ref / $defs, additionalProperties, allOf, oneOf, const, default,
 *   exclusiveMinimum/Maximum, maxLength, minLength, pattern, title
 *
 * `$ref` matters most. `ResumeDate` appears a dozen times, and Zod would emit it
 * once into `$defs` with references elsewhere. Vertex would ignore the refs and
 * see a dozen empty objects, so every shared definition must be inlined.
 */

export type VertexType = "string" | "number" | "integer" | "boolean" | "object" | "array";

export interface VertexSchema {
  type?: VertexType;
  format?: string;
  description?: string;
  nullable?: boolean;
  enum?: string[];
  items?: VertexSchema;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, VertexSchema>;
  required?: string[];
  propertyOrdering?: string[];
  anyOf?: VertexSchema[];
}

/** The only `format` values Vertex recognizes. Anything else is noise. */
const SUPPORTED_FORMATS = new Set(["date", "date-time", "duration", "time"]);

type JsonSchemaNode = Record<string, unknown>;

function isObject(value: unknown): value is JsonSchemaNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Splits a JSON Schema `type` that includes "null" into a concrete type plus a
 * nullable flag. Zod expresses `.nullable()` as `type: ["string", "null"]`;
 * Vertex wants `{ type: "string", nullable: true }`.
 */
function splitNullableType(type: unknown): { type?: VertexType; nullable: boolean } {
  if (typeof type === "string") {
    return type === "null" ? { nullable: true } : { type: type as VertexType, nullable: false };
  }
  if (Array.isArray(type)) {
    const nullable = type.includes("null");
    const concrete = type.find((entry) => entry !== "null");
    return {
      ...(typeof concrete === "string" ? { type: concrete as VertexType } : {}),
      nullable,
    };
  }
  return { nullable: false };
}

function convert(node: JsonSchemaNode): VertexSchema {
  const out: VertexSchema = {};

  const { type, nullable } = splitNullableType(node["type"]);
  if (type !== undefined) out.type = type;
  if (nullable) out.nullable = true;

  if (typeof node["description"] === "string") out.description = node["description"];

  if (typeof node["format"] === "string" && SUPPORTED_FORMATS.has(node["format"])) {
    out.format = node["format"];
  }

  // Vertex supports string enums only. A numeric enum would be dropped anyway,
  // and dropping it here keeps the emitted schema honest about what is enforced.
  if (Array.isArray(node["enum"]) && node["enum"].every((v) => typeof v === "string")) {
    out.enum = node["enum"] as string[];
    out.type ??= "string";
  }

  // minimum / maximum / minItems / maxItems are Vertex-supported but cause
  // "too many states for serving" on a schema this complex. Zod enforces these
  // bounds post-extraction instead (a failure there feeds the escalation ladder).
  // Do not re-add these without testing against the real API.

  if (isObject(node["items"])) out.items = convert(node["items"]);

  if (isObject(node["properties"])) {
    const properties: Record<string, VertexSchema> = {};
    for (const [key, value] of Object.entries(node["properties"])) {
      if (isObject(value)) properties[key] = convert(value);
    }
    out.properties = properties;
    // Generation order is declaration order. See the note in resume.ts on why
    // identifying fields are declared first.
    out.propertyOrdering = Object.keys(properties);
    out.type ??= "object";
  }

  if (Array.isArray(node["required"])) {
    out.required = node["required"].filter((key): key is string => typeof key === "string");
  }

  // `anyOf` survives, but a two-branch union with a null branch is really just a
  // nullable value, and Vertex handles `nullable` far more reliably than a union.
  if (Array.isArray(node["anyOf"])) {
    const branches = node["anyOf"].filter(isObject);
    const nullBranches = branches.filter((branch) => branch["type"] === "null");
    const realBranches = branches.filter((branch) => branch["type"] !== "null");

    if (realBranches.length === 1 && nullBranches.length > 0) {
      const collapsed = convert(realBranches[0] as JsonSchemaNode);
      return { ...collapsed, ...out, nullable: true };
    }
    if (realBranches.length > 1) {
      out.anyOf = realBranches.map((branch) => convert(branch));
      if (nullBranches.length > 0) out.nullable = true;
    }
  }

  return out;
}

/**
 * Converts a Zod schema into a Vertex `responseSchema`.
 *
 * `io: "input"` is deliberate: we want the shape the *model* must produce, which
 * is the pre-transform side of the schema. `urlField` transforms a raw string
 * into a normalized URL, and asking the model for the post-transform shape would
 * describe a value it cannot know how to produce.
 *
 * `reused: "inline"` prevents `$defs`/`$ref`, which Vertex ignores.
 */
export function toVertexSchema(schema: z.ZodType): VertexSchema {
  const json = z.toJSONSchema(schema, {
    io: "input",
    target: "draft-2020-12",
    unrepresentable: "any",
    reused: "inline",
    cycles: "throw",
  }) as JsonSchemaNode;

  return convert(json);
}

const ALLOWED_KEYS = new Set<keyof VertexSchema>([
  "type",
  "format",
  "description",
  "nullable",
  "enum",
  "items",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "properties",
  "required",
  "propertyOrdering",
  "anyOf",
]);

/**
 * Walks an emitted schema and reports any key Vertex would ignore. Used as a
 * test assertion so that adding a Zod feature which does not survive the
 * conversion fails at build time rather than degrading extraction quietly.
 */
export function findUnsupportedKeys(schema: VertexSchema, path = "$"): string[] {
  const problems: string[] = [];

  for (const key of Object.keys(schema)) {
    if (!ALLOWED_KEYS.has(key as keyof VertexSchema)) {
      problems.push(`${path}.${key}`);
    }
  }
  if (schema.items) problems.push(...findUnsupportedKeys(schema.items, `${path}.items`));
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      problems.push(...findUnsupportedKeys(value, `${path}.properties.${key}`));
    }
  }
  if (schema.anyOf) {
    schema.anyOf.forEach((branch, index) => {
      problems.push(...findUnsupportedKeys(branch, `${path}.anyOf[${index}]`));
    });
  }

  return problems;
}

/** Deepest nesting level, as a proxy for the "schema complexity" Vertex can reject. */
export function schemaDepth(schema: VertexSchema): number {
  const children = [
    ...(schema.items ? [schema.items] : []),
    ...(schema.properties ? Object.values(schema.properties) : []),
    ...(schema.anyOf ?? []),
  ];
  if (children.length === 0) return 1;
  return 1 + Math.max(...children.map(schemaDepth));
}
