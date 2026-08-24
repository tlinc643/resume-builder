import { z } from "zod";
import { LIMITS, emailField, requiredText, text, urlField } from "./primitives.js";

/**
 * The resume schema. One definition drives four consumers (HANDOFF §5):
 * the Vertex `responseSchema`, server-side validation, the editor form, and the
 * renderer's props.
 *
 * Two conventions, both chosen for extraction quality rather than elegance:
 *
 *  - **Nullable, not optional.** Vertex's own guidance is to reduce the number
 *    of optional properties, and a schema where every key is always present is
 *    far easier for the renderer, the editor and the provenance path map to
 *    reason about. "Absent" is expressed as `null`, never as a missing key.
 *  - **Key order is meaningful.** Vertex generates properties in schema order
 *    (via `propertyOrdering`, emitted by `toVertexSchema`). Identifying fields
 *    come first so the model commits to *which* job it is describing before it
 *    has to produce dates and bullets for it.
 */

/** A single point in time, as the resume states it and as we can interpret it. */
export const ResumeDate = z.object({
  raw: text(LIMITS.dateLabel)
    .nullable()
    .describe(
      'The date exactly as printed on the resume, e.g. "Spring \'19", "Jan 2020", "Present". Null if no date is given.',
    ),
  year: z
    .int()
    .min(1900)
    .max(2200)
    .nullable()
    .describe("Four-digit year, if it can be determined from the text. Null otherwise."),
  month: z
    .int()
    .min(1)
    .max(12)
    .nullable()
    .describe("Month as 1-12, if it can be determined from the text. Null otherwise."),
});

/**
 * `raw` is the display value and `year`/`month` exist only for sorting and
 * sanity checks. A resume that says "Spring '19" gets rendered as "Spring '19",
 * not as "March 2019" — normalizing for display would be inventing precision the
 * source never had.
 */
export const DateRange = z.object({
  start: ResumeDate,
  end: ResumeDate,
  isCurrent: z
    .boolean()
    .describe('True when this is ongoing — the resume says "Present", "Current", or similar.'),
});

export const Location = z.object({
  city: text(LIMITS.shortText).nullable(),
  region: text(LIMITS.shortText).nullable().describe("State, province, or region."),
  country: text(LIMITS.shortText).nullable(),
});

export const Link = z.object({
  type: z
    .enum(["website", "linkedin", "github", "scholar", "orcid", "twitter", "other"])
    .describe('Which kind of link this is. Use "other" when none of the named kinds fit.'),
  label: text(LIMITS.shortText).nullable().describe("Anchor text, if the resume gives one."),
  url: urlField.describe("Absolute URL. Include the scheme where the resume shows one."),
});

export const Basics = z.object({
  name: requiredText(LIMITS.shortText).describe("The person's full name, as printed."),
  headline: text(LIMITS.mediumText)
    .nullable()
    .describe('Professional title or tagline under the name, e.g. "Senior Platform Engineer".'),
  email: emailField.nullable(),
  phone: text(LIMITS.shortText).nullable().describe("Phone number as printed, including formatting."),
  location: Location,
  summary: text(LIMITS.longText)
    .nullable()
    .describe("The summary, profile or objective paragraph, if present. Do not invent one."),
  links: z.array(Link).max(20),
});

export const Experience = z.object({
  company: requiredText(LIMITS.shortText),
  role: requiredText(LIMITS.shortText).describe("Job title held at this company."),
  location: Location,
  dates: DateRange,
  summary: text(LIMITS.mediumText)
    .nullable()
    .describe("Prose description of the role, if the entry has one separate from its bullets."),
  highlights: z
    .array(text(LIMITS.longText))
    .max(40)
    .describe("Bullet points for this role, one string each, in the order printed."),
  technologies: z
    .array(text(LIMITS.shortText))
    .max(60)
    .describe("Tools and technologies named in this entry. Empty array if none are listed."),
});

export const Education = z.object({
  institution: requiredText(LIMITS.shortText),
  degree: text(LIMITS.shortText).nullable().describe('e.g. "BSc", "PhD", "MBA".'),
  field: text(LIMITS.shortText).nullable().describe("Field of study or major."),
  location: Location,
  dates: DateRange,
  grade: text(LIMITS.shortText)
    .nullable()
    .describe('GPA, classification or grade exactly as printed, e.g. "3.8/4.0", "First Class".'),
  honors: z.array(text(LIMITS.mediumText)).max(20),
  highlights: z.array(text(LIMITS.longText)).max(20).describe("Coursework, thesis, activities."),
});

export const SkillGroup = z.object({
  category: text(LIMITS.shortText)
    .nullable()
    .describe('Heading the resume groups these under, e.g. "Languages". Null if ungrouped.'),
  items: z.array(text(LIMITS.shortText)).max(80),
});

export const Project = z.object({
  name: requiredText(LIMITS.shortText),
  description: text(LIMITS.mediumText).nullable(),
  url: urlField.nullable(),
  dates: DateRange,
  highlights: z.array(text(LIMITS.longText)).max(20),
  technologies: z.array(text(LIMITS.shortText)).max(60),
});

export const Certification = z.object({
  name: requiredText(LIMITS.mediumText),
  issuer: text(LIMITS.shortText).nullable(),
  date: ResumeDate,
  credentialId: text(LIMITS.shortText).nullable(),
  url: urlField.nullable(),
});

export const Publication = z.object({
  title: requiredText(LIMITS.longText),
  authors: z
    .array(text(LIMITS.shortText))
    .max(100)
    .describe("Author names in printed order, one per entry."),
  venue: text(LIMITS.mediumText).nullable().describe("Journal, conference or publisher."),
  date: ResumeDate,
  doi: text(LIMITS.shortText).nullable(),
  url: urlField.nullable(),
  citation: text(LIMITS.longText)
    .nullable()
    .describe("The full citation line as printed, when the parts above cannot capture it."),
});

export const Award = z.object({
  title: requiredText(LIMITS.mediumText),
  issuer: text(LIMITS.shortText).nullable(),
  date: ResumeDate,
  description: text(LIMITS.longText).nullable(),
});

export const Language = z.object({
  name: requiredText(LIMITS.shortText),
  proficiency: z
    .enum(["native", "fluent", "professional", "intermediate", "basic", "unspecified"])
    .describe('Closest match to what the resume states. Use "unspecified" if it states no level.'),
});

export const Volunteer = z.object({
  organization: requiredText(LIMITS.shortText),
  role: text(LIMITS.shortText).nullable(),
  dates: DateRange,
  highlights: z.array(text(LIMITS.longText)).max(20),
});

/**
 * What the model is asked to produce. Every array is required and may be empty —
 * an empty array is a positive statement that the section is absent, which is
 * easier to validate than a missing key.
 */
export const Resume = z.object({
  basics: Basics,
  experience: z.array(Experience).max(60),
  education: z.array(Education).max(30),
  skills: z.array(SkillGroup).max(25),
  projects: z.array(Project).max(60),
  certifications: z.array(Certification).max(60),
  publications: z.array(Publication).max(300),
  awards: z.array(Award).max(60),
  languages: z.array(Language).max(25),
  volunteer: z.array(Volunteer).max(30),
});

export const CURRENT_SCHEMA_VERSION = 1;

/**
 * What Firestore holds. Split from `Resume` deliberately: `schemaVersion` is our
 * bookkeeping, so the model must never be asked to emit it, and a missing
 * version must never be mistaken for a bad extraction.
 */
export const StoredResume = Resume.extend({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
});

export type ResumeDate = z.infer<typeof ResumeDate>;
export type DateRange = z.infer<typeof DateRange>;
export type Location = z.infer<typeof Location>;
export type Link = z.infer<typeof Link>;
export type Basics = z.infer<typeof Basics>;
export type Experience = z.infer<typeof Experience>;
export type Education = z.infer<typeof Education>;
export type SkillGroup = z.infer<typeof SkillGroup>;
export type Project = z.infer<typeof Project>;
export type Certification = z.infer<typeof Certification>;
export type Publication = z.infer<typeof Publication>;
export type Award = z.infer<typeof Award>;
export type Language = z.infer<typeof Language>;
export type Volunteer = z.infer<typeof Volunteer>;

/** Validated, normalized resume — what the renderer and editor consume. */
export type Resume = z.infer<typeof Resume>;
/** The pre-validation shape, i.e. what the model returns before normalization. */
export type ResumeInput = z.input<typeof Resume>;
export type StoredResume = z.infer<typeof StoredResume>;

/** Sections the UI can iterate over without hardcoding the list in three places. */
export const RESUME_SECTIONS = [
  "experience",
  "education",
  "skills",
  "projects",
  "certifications",
  "publications",
  "awards",
  "languages",
  "volunteer",
] as const satisfies ReadonlyArray<Exclude<keyof Resume, "basics">>;

export type ResumeSection = (typeof RESUME_SECTIONS)[number];

/** An empty but valid resume — the starting point for the editor and for tests. */
export function emptyResume(name = ""): Resume {
  return {
    basics: {
      name,
      headline: null,
      email: null,
      phone: null,
      location: { city: null, region: null, country: null },
      summary: null,
      links: [],
    },
    experience: [],
    education: [],
    skills: [],
    projects: [],
    certifications: [],
    publications: [],
    awards: [],
    languages: [],
    volunteer: [],
  };
}
