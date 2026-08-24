# `@resume/schema`

Build order step 2 (HANDOFF §9). The single source of truth that four consumers share:
the Vertex `responseSchema`, server-side validation, the editor form, and the renderer's props.

```
src/primitives.ts   length caps, URL normalization and safety (§11)
src/resume.ts       the Zod schema and its inferred types
src/vertex.ts       Zod -> Vertex responseSchema
src/provenance.ts   per-field provenance and re-extraction merge (§8)
fixtures/           hand-written resume JSON used by the tests
```

## Two conventions

**Nullable, not optional.** Every key is always present; absence is `null`. Vertex's own
guidance is to minimize optional properties, and a fixed key set means the renderer, the
editor and the provenance path map never have to distinguish "missing" from "empty".

**Key order is meaningful.** Vertex generates properties in schema order, emitted as
`propertyOrdering`. Identifying fields are declared first so the model commits to *which*
job it is describing before producing dates and bullets for it.

## Dates

`raw` is the display value, verbatim from the page — `"Spring '19"` renders as `"Spring '19"`.
`year` and `month` are best-effort and exist only for sorting and sanity checks. Normalizing
for display would invent precision the source never had.

## What Vertex actually enforces

Vertex accepts a small subset of JSON Schema and **silently ignores** the rest, which is the
dangerous part — an emitted `maxLength` constrains nothing and nothing tells you. So
`toVertexSchema` strips the schema to exactly the supported set and `findUnsupportedKeys`
asserts in the test suite that nothing else survives.

Enforced by the decoder: `type`, `nullable`, `enum`, `minimum`/`maximum`, `minItems`/`maxItems`,
`required`, `description`, `propertyOrdering`.

Enforced by Zod after generation: string length caps, non-empty required fields, control-character
rejection, URL safety. These are deliberately *hard failures* — a trip feeds the escalation
ladder (§7 stage 2) instead of publishing a broken site.

`$ref` is ignored by Vertex, so shared definitions (`ResumeDate` appears a dozen times) are
fully inlined. The emitted schema is ~3.7k tokens, depth 6.

## Provenance

The map lives beside `resumeJson`, keyed by JSON path:

```ts
{ "basics.email": "user", "experience.1.role": "user" }
```

Keeping it out of the resume matters — embedding it would turn every leaf into
`{ value, source }`, doubling the responseSchema and asking the model to fill in bookkeeping
it knows nothing about.

`mergeReextraction` re-aligns arrays by identity fields (company + role, institution + degree,
…) rather than by index, so a re-extraction that finds one extra job does not reapply an
edited job title to the wrong employer. Edits with nowhere to land are returned in `dropped`
rather than swallowed, so the UI can say what was lost.

## Commands

```sh
pnpm --filter @resume/schema test        # vitest
pnpm --filter @resume/schema typecheck   # includes test files
pnpm --filter @resume/schema build       # dist/ + .d.ts
```
