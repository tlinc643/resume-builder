import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { User } from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { renderResume } from "@resume/renderer";
import type { ThemeName } from "@resume/renderer";
import type {
  Resume,
  Experience,
  Education,
  SkillGroup,
  Project,
  Certification,
  Award,
  Language,
  Volunteer,
  Publication,
  DateRange,
  Link,
  ProvenanceMap,
} from "@resume/schema";
import { initialProvenance, recordEdits } from "@resume/schema";
import { publishJob, reextractJob } from "../api";
import { db } from "../firebase";

const THEMES: ThemeName[] = ["classic", "modern", "minimal"];

// ─── tiny helpers ─────────────────────────────────────────────────────────────

const str = (v: string | null | undefined) => v ?? "";
const nullStr = (v: string): string | null => v.trim() || null;
const toLines = (arr: string[]) => arr.join("\n");
const fromLines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function emptyDate() {
  return { raw: null as string | null, year: null as number | null, month: null as number | null };
}

function emptyRange(): DateRange {
  return { start: emptyDate(), end: emptyDate(), isCurrent: false };
}

// ─── primitive inputs ─────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="ed-field">
      <label class="ed-label">{label}</label>
      {children}
    </div>
  );
}

function TF({
  value,
  onInput,
  placeholder,
  sm,
}: {
  value: string;
  onInput: (v: string) => void;
  placeholder?: string;
  sm?: boolean;
}) {
  return (
    <input
      class={`ed-input${sm ? " ed-input-sm" : ""}`}
      type="text"
      value={value}
      placeholder={placeholder}
      onInput={(e) => onInput((e.target as HTMLInputElement).value)}
    />
  );
}

function AF({
  value,
  onInput,
  placeholder,
  rows = 3,
}: {
  value: string;
  onInput: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <textarea
      class="ed-input ed-textarea"
      rows={rows}
      placeholder={placeholder}
      onInput={(e) => onInput((e.target as HTMLTextAreaElement).value)}
    >
      {value}
    </textarea>
  );
}

function DateRangeF({ value, onChange }: { value: DateRange; onChange: (v: DateRange) => void }) {
  return (
    <div style="display:flex;gap:0.5rem;align-items:flex-end;flex-wrap:wrap">
      <div style="flex:1;min-width:110px">
        <label class="ed-label" style="font-size:0.7rem">From</label>
        <TF
          value={str(value.start.raw)}
          onInput={(v) => onChange({ ...value, start: { ...value.start, raw: nullStr(v) } })}
          placeholder="Jan 2020"
          sm
        />
      </div>
      <div style="flex:1;min-width:110px">
        <label class="ed-label" style="font-size:0.7rem">To</label>
        <TF
          value={value.isCurrent ? "Present" : str(value.end.raw)}
          onInput={(v) =>
            onChange({ ...value, isCurrent: false, end: { ...value.end, raw: nullStr(v) } })
          }
          placeholder="Present"
          sm
        />
      </div>
      <label style="display:flex;align-items:center;gap:0.3rem;font-size:0.8rem;padding-bottom:5px;white-space:nowrap">
        <input
          type="checkbox"
          checked={value.isCurrent}
          onChange={(e) => {
            const checked = (e.target as HTMLInputElement).checked;
            onChange({
              ...value,
              isCurrent: checked,
              end: checked ? { ...value.end, raw: "Present" } : value.end,
            });
          }}
        />
        Current
      </label>
    </div>
  );
}

// ─── accordion section ────────────────────────────────────────────────────────

function Section({
  title,
  count,
  startOpen = true,
  children,
}: {
  title: string;
  count?: number;
  startOpen?: boolean;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div class="ed-section">
      <button class="ed-section-header" onClick={() => setOpen(!open)}>
        <span>
          {title}
          {count !== undefined && <span style="color:var(--fg-muted);margin-left:0.4em">({count})</span>}
        </span>
        <span style="color:var(--fg-muted)">{open ? "▾" : "▸"}</span>
      </button>
      {open && <div class="ed-section-body">{children}</div>}
    </div>
  );
}

// ─── array item card ──────────────────────────────────────────────────────────

function ItemCard({
  title,
  onRemove,
  children,
}: {
  title: string;
  onRemove: () => void;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div class="ed-item">
      <div class="ed-item-header">
        <button class="ed-item-toggle" onClick={() => setOpen(!open)}>
          {open ? "▾" : "▸"} {title || "(untitled)"}
        </button>
        <button class="ed-item-remove" onClick={onRemove} title="Remove">
          ✕
        </button>
      </div>
      {open && <div class="ed-item-body">{children}</div>}
    </div>
  );
}

function AddBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      class="btn btn-ghost"
      style="width:100%;margin-top:0.4rem;font-size:0.8rem"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

// ─── section-specific forms ───────────────────────────────────────────────────

function BasicsForm({
  value,
  onChange,
}: {
  value: Resume["basics"];
  onChange: (v: Resume["basics"]) => void;
}) {
  const upd = <K extends keyof Resume["basics"]>(k: K, v: Resume["basics"][K]) =>
    onChange({ ...value, [k]: v });
  const updLoc = (k: keyof Resume["basics"]["location"], v: string) =>
    onChange({ ...value, location: { ...value.location, [k]: nullStr(v) } });

  return (
    <div>
      <Field label="Name">
        <TF value={value.name} onInput={(v) => upd("name", v)} placeholder="Full name" />
      </Field>
      <Field label="Headline">
        <TF
          value={str(value.headline)}
          onInput={(v) => upd("headline", nullStr(v))}
          placeholder="Senior Software Engineer"
        />
      </Field>
      <div style="display:flex;gap:0.5rem">
        <Field label="Email">
          <TF
            value={str(value.email)}
            onInput={(v) => upd("email", nullStr(v))}
            placeholder="email@example.com"
          />
        </Field>
        <Field label="Phone">
          <TF value={str(value.phone)} onInput={(v) => upd("phone", nullStr(v))} />
        </Field>
      </div>
      <div style="display:flex;gap:0.5rem">
        <Field label="City">
          <TF value={str(value.location.city)} onInput={(v) => updLoc("city", v)} />
        </Field>
        <Field label="Region">
          <TF value={str(value.location.region)} onInput={(v) => updLoc("region", v)} />
        </Field>
        <Field label="Country">
          <TF value={str(value.location.country)} onInput={(v) => updLoc("country", v)} />
        </Field>
      </div>
      <Field label="Summary">
        <AF
          value={str(value.summary)}
          onInput={(v) => upd("summary", nullStr(v))}
          placeholder="Professional summary…"
          rows={4}
        />
      </Field>

      {/* Links */}
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.25rem">
          <span class="ed-label" style="margin:0">Links</span>
          <button
            class="btn btn-ghost"
            style="padding:0.15em 0.5em;font-size:0.75rem"
            onClick={() =>
              upd("links", [
                ...value.links,
                { type: "website" as Link["type"], label: null, url: "" },
              ])
            }
          >
            + Add
          </button>
        </div>
        {value.links.map((link, i) => (
          <div
            key={i}
            style="display:flex;gap:0.35rem;margin-bottom:0.3rem;align-items:center"
          >
            <select
              class="ed-input"
              style="flex:none;width:auto;font-size:0.75rem;padding:0.35em 0.4em"
              value={link.type}
              onChange={(e) =>
                upd(
                  "links",
                  value.links.map((l, j) =>
                    j === i
                      ? { ...l, type: (e.target as HTMLSelectElement).value as Link["type"] }
                      : l,
                  ),
                )
              }
            >
              {(
                ["website", "linkedin", "github", "scholar", "orcid", "twitter", "other"] as const
              ).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              class="ed-input"
              type="text"
              style="flex:1;font-size:0.8rem"
              value={link.url}
              placeholder="https://…"
              onInput={(e) =>
                upd(
                  "links",
                  value.links.map((l, j) =>
                    j === i ? { ...l, url: (e.target as HTMLInputElement).value } : l,
                  ),
                )
              }
            />
            <button
              style="background:none;border:none;cursor:pointer;color:var(--fg-muted);font-size:1rem;padding:0 0.2rem;flex:none"
              onClick={() =>
                upd(
                  "links",
                  value.links.filter((_, j) => j !== i),
                )
              }
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ExpCard({
  value,
  onChange,
  onRemove,
}: {
  value: Experience;
  onChange: (v: Experience) => void;
  onRemove: () => void;
}) {
  const title = [value.role, value.company].filter(Boolean).join(" @ ");
  return (
    <ItemCard title={title} onRemove={onRemove}>
      <div style="display:flex;gap:0.5rem">
        <Field label="Company">
          <TF value={value.company} onInput={(v) => onChange({ ...value, company: v })} />
        </Field>
        <Field label="Role">
          <TF value={value.role} onInput={(v) => onChange({ ...value, role: v })} />
        </Field>
      </div>
      <div style="display:flex;gap:0.5rem">
        <Field label="City">
          <TF
            value={str(value.location.city)}
            onInput={(v) =>
              onChange({ ...value, location: { ...value.location, city: nullStr(v) } })
            }
          />
        </Field>
        <Field label="Region">
          <TF
            value={str(value.location.region)}
            onInput={(v) =>
              onChange({ ...value, location: { ...value.location, region: nullStr(v) } })
            }
          />
        </Field>
      </div>
      <Field label="Dates">
        <DateRangeF value={value.dates} onChange={(d) => onChange({ ...value, dates: d })} />
      </Field>
      <Field label="Summary">
        <AF
          value={str(value.summary)}
          onInput={(v) => onChange({ ...value, summary: nullStr(v) })}
          placeholder="Role overview (optional)"
          rows={2}
        />
      </Field>
      <Field label="Highlights (one per line)">
        <AF
          value={toLines(value.highlights)}
          onInput={(v) => onChange({ ...value, highlights: fromLines(v) })}
          placeholder="• Led a team of 5 engineers…"
          rows={4}
        />
      </Field>
      <Field label="Technologies (one per line)">
        <AF
          value={toLines(value.technologies)}
          onInput={(v) => onChange({ ...value, technologies: fromLines(v) })}
          placeholder="Python, React, PostgreSQL…"
          rows={2}
        />
      </Field>
    </ItemCard>
  );
}

function EduCard({
  value,
  onChange,
  onRemove,
}: {
  value: Education;
  onChange: (v: Education) => void;
  onRemove: () => void;
}) {
  const title = [value.degree, value.field, value.institution].filter(Boolean).join(", ");
  return (
    <ItemCard title={title || value.institution} onRemove={onRemove}>
      <Field label="Institution">
        <TF value={value.institution} onInput={(v) => onChange({ ...value, institution: v })} />
      </Field>
      <div style="display:flex;gap:0.5rem">
        <Field label="Degree">
          <TF
            value={str(value.degree)}
            onInput={(v) => onChange({ ...value, degree: nullStr(v) })}
            placeholder="BSc, PhD…"
          />
        </Field>
        <Field label="Field">
          <TF
            value={str(value.field)}
            onInput={(v) => onChange({ ...value, field: nullStr(v) })}
            placeholder="Computer Science"
          />
        </Field>
      </div>
      <Field label="Dates">
        <DateRangeF value={value.dates} onChange={(d) => onChange({ ...value, dates: d })} />
      </Field>
      <Field label="Grade / GPA">
        <TF
          value={str(value.grade)}
          onInput={(v) => onChange({ ...value, grade: nullStr(v) })}
          placeholder="3.8/4.0"
        />
      </Field>
      <Field label="Highlights (one per line)">
        <AF
          value={toLines(value.highlights)}
          onInput={(v) => onChange({ ...value, highlights: fromLines(v) })}
          rows={3}
        />
      </Field>
    </ItemCard>
  );
}

function SkillCard({
  value,
  onChange,
  onRemove,
}: {
  value: SkillGroup;
  onChange: (v: SkillGroup) => void;
  onRemove: () => void;
}) {
  return (
    <ItemCard title={str(value.category) || "(ungrouped)"} onRemove={onRemove}>
      <Field label="Category">
        <TF
          value={str(value.category)}
          onInput={(v) => onChange({ ...value, category: nullStr(v) })}
          placeholder="Languages, Frameworks…"
        />
      </Field>
      <Field label="Skills (one per line)">
        <AF
          value={toLines(value.items)}
          onInput={(v) => onChange({ ...value, items: fromLines(v) })}
          rows={3}
        />
      </Field>
    </ItemCard>
  );
}

function ProjCard({
  value,
  onChange,
  onRemove,
}: {
  value: Project;
  onChange: (v: Project) => void;
  onRemove: () => void;
}) {
  return (
    <ItemCard title={value.name || "(untitled)"} onRemove={onRemove}>
      <Field label="Name">
        <TF value={value.name} onInput={(v) => onChange({ ...value, name: v })} />
      </Field>
      <Field label="URL">
        <TF
          value={str(value.url)}
          onInput={(v) => onChange({ ...value, url: nullStr(v) })}
          placeholder="https://github.com/…"
        />
      </Field>
      <Field label="Dates">
        <DateRangeF value={value.dates} onChange={(d) => onChange({ ...value, dates: d })} />
      </Field>
      <Field label="Description">
        <AF
          value={str(value.description)}
          onInput={(v) => onChange({ ...value, description: nullStr(v) })}
          rows={2}
        />
      </Field>
      <Field label="Highlights (one per line)">
        <AF
          value={toLines(value.highlights)}
          onInput={(v) => onChange({ ...value, highlights: fromLines(v) })}
          rows={3}
        />
      </Field>
      <Field label="Technologies (one per line)">
        <AF
          value={toLines(value.technologies)}
          onInput={(v) => onChange({ ...value, technologies: fromLines(v) })}
          rows={2}
        />
      </Field>
    </ItemCard>
  );
}

function CertCard({
  value,
  onChange,
  onRemove,
}: {
  value: Certification;
  onChange: (v: Certification) => void;
  onRemove: () => void;
}) {
  return (
    <ItemCard title={value.name || "(untitled)"} onRemove={onRemove}>
      <Field label="Name">
        <TF value={value.name} onInput={(v) => onChange({ ...value, name: v })} />
      </Field>
      <div style="display:flex;gap:0.5rem">
        <Field label="Issuer">
          <TF value={str(value.issuer)} onInput={(v) => onChange({ ...value, issuer: nullStr(v) })} />
        </Field>
        <Field label="Date">
          <TF
            value={str(value.date.raw)}
            onInput={(v) => onChange({ ...value, date: { ...value.date, raw: nullStr(v) } })}
            placeholder="Jan 2023"
          />
        </Field>
      </div>
      <Field label="URL">
        <TF value={str(value.url)} onInput={(v) => onChange({ ...value, url: nullStr(v) })} />
      </Field>
    </ItemCard>
  );
}

function AwardCard({
  value,
  onChange,
  onRemove,
}: {
  value: Award;
  onChange: (v: Award) => void;
  onRemove: () => void;
}) {
  return (
    <ItemCard title={value.title || "(untitled)"} onRemove={onRemove}>
      <Field label="Title">
        <TF value={value.title} onInput={(v) => onChange({ ...value, title: v })} />
      </Field>
      <div style="display:flex;gap:0.5rem">
        <Field label="Issuer">
          <TF value={str(value.issuer)} onInput={(v) => onChange({ ...value, issuer: nullStr(v) })} />
        </Field>
        <Field label="Date">
          <TF
            value={str(value.date.raw)}
            onInput={(v) => onChange({ ...value, date: { ...value.date, raw: nullStr(v) } })}
          />
        </Field>
      </div>
      <Field label="Description">
        <AF
          value={str(value.description)}
          onInput={(v) => onChange({ ...value, description: nullStr(v) })}
          rows={2}
        />
      </Field>
    </ItemCard>
  );
}

function LangCard({
  value,
  onChange,
  onRemove,
}: {
  value: Language;
  onChange: (v: Language) => void;
  onRemove: () => void;
}) {
  return (
    <ItemCard title={value.name || "(untitled)"} onRemove={onRemove}>
      <div style="display:flex;gap:0.5rem">
        <Field label="Language">
          <TF value={value.name} onInput={(v) => onChange({ ...value, name: v })} />
        </Field>
        <Field label="Proficiency">
          <select
            class="ed-input"
            value={value.proficiency}
            onChange={(e) =>
              onChange({
                ...value,
                proficiency: (e.target as HTMLSelectElement).value as Language["proficiency"],
              })
            }
          >
            {(
              [
                "native",
                "fluent",
                "professional",
                "intermediate",
                "basic",
                "unspecified",
              ] as const
            ).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </ItemCard>
  );
}

function VolCard({
  value,
  onChange,
  onRemove,
}: {
  value: Volunteer;
  onChange: (v: Volunteer) => void;
  onRemove: () => void;
}) {
  const title = [value.role, value.organization].filter(Boolean).join(" @ ");
  return (
    <ItemCard title={title || value.organization} onRemove={onRemove}>
      <Field label="Organization">
        <TF value={value.organization} onInput={(v) => onChange({ ...value, organization: v })} />
      </Field>
      <Field label="Role">
        <TF value={str(value.role)} onInput={(v) => onChange({ ...value, role: nullStr(v) })} />
      </Field>
      <Field label="Dates">
        <DateRangeF value={value.dates} onChange={(d) => onChange({ ...value, dates: d })} />
      </Field>
      <Field label="Highlights (one per line)">
        <AF
          value={toLines(value.highlights)}
          onInput={(v) => onChange({ ...value, highlights: fromLines(v) })}
          rows={3}
        />
      </Field>
    </ItemCard>
  );
}

function PubCard({
  value,
  onChange,
  onRemove,
}: {
  value: Publication;
  onChange: (v: Publication) => void;
  onRemove: () => void;
}) {
  const shortTitle = value.title.length > 50 ? value.title.slice(0, 50) + "…" : value.title;
  return (
    <ItemCard title={shortTitle || "(untitled)"} onRemove={onRemove}>
      <Field label="Title">
        <TF value={value.title} onInput={(v) => onChange({ ...value, title: v })} />
      </Field>
      <Field label="Authors (one per line)">
        <AF
          value={toLines(value.authors)}
          onInput={(v) => onChange({ ...value, authors: fromLines(v) })}
          rows={2}
        />
      </Field>
      <div style="display:flex;gap:0.5rem">
        <Field label="Venue">
          <TF value={str(value.venue)} onInput={(v) => onChange({ ...value, venue: nullStr(v) })} />
        </Field>
        <Field label="Date">
          <TF
            value={str(value.date.raw)}
            onInput={(v) => onChange({ ...value, date: { ...value.date, raw: nullStr(v) } })}
          />
        </Field>
      </div>
      <Field label="URL">
        <TF value={str(value.url)} onInput={(v) => onChange({ ...value, url: nullStr(v) })} />
      </Field>
    </ItemCard>
  );
}

// ─── empty item factories ─────────────────────────────────────────────────────

const emptyExp = (): Experience => ({
  company: "",
  role: "",
  location: { city: null, region: null, country: null },
  dates: emptyRange(),
  summary: null,
  highlights: [],
  technologies: [],
});

const emptyEdu = (): Education => ({
  institution: "",
  degree: null,
  field: null,
  location: { city: null, region: null, country: null },
  dates: emptyRange(),
  grade: null,
  honors: [],
  highlights: [],
});

const emptySkill = (): SkillGroup => ({ category: null, items: [] });

const emptyProj = (): Project => ({
  name: "",
  description: null,
  url: null,
  dates: emptyRange(),
  highlights: [],
  technologies: [],
});

const emptyCert = (): Certification => ({
  name: "",
  issuer: null,
  date: emptyDate(),
  credentialId: null,
  url: null,
});

const emptyAward = (): Award => ({
  title: "",
  issuer: null,
  date: emptyDate(),
  description: null,
});

const emptyLang = (): Language => ({ name: "", proficiency: "unspecified" });

const emptyVol = (): Volunteer => ({
  organization: "",
  role: null,
  dates: emptyRange(),
  highlights: [],
});

const emptyPub = (): Publication => ({
  title: "",
  authors: [],
  venue: null,
  date: emptyDate(),
  doi: null,
  url: null,
  citation: null,
});

// ─── main Editor component ────────────────────────────────────────────────────

interface Props {
  user: User;
  jobId: string;
  resume: Resume;
  onStartOver: () => void;
}

export function Editor({ user, jobId, resume: initial, onStartOver }: Props) {
  const [draft, setDraft] = useState<Resume>(initial);
  const [saved, setSaved] = useState<Resume>(initial);
  const [provenance, setProvenance] = useState<ProvenanceMap>(() => initialProvenance(initial));
  const [theme, setTheme] = useState<ThemeName>("modern");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [reextracting, setReextracting] = useState(false);
  const [saveFlash, setSaveFlash] = useState(false);
  const saveFlashTimer = useRef<ReturnType<typeof setTimeout>>();
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>();

  // Load existing provenance from Firestore if present
  useEffect(() => {
    void getDoc(doc(db, "jobs", jobId)).then((snap) => {
      if (!snap.exists()) return;
      const prov = snap.data()["provenance"];
      if (prov && typeof prov === "object") setProvenance(prov as ProvenanceMap);
    });
  }, [jobId]);

  // Theme changes are instant; content edits are debounced 400 ms.
  useEffect(() => {
    if (iframeRef.current) iframeRef.current.srcdoc = renderResume(draft, theme);
  }, [theme]); // draft intentionally excluded — content debounce handles it

  useEffect(() => {
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => {
      if (iframeRef.current) iframeRef.current.srcdoc = renderResume(draft, theme);
    }, 400);
    return () => clearTimeout(previewTimer.current);
  }, [draft]); // theme intentionally excluded — handled above

  const update = useCallback((fn: (prev: Resume) => Resume) => {
    setDraft(fn);
    setDirty(true);
  }, []);

  // Typed array helpers
  function updArr<K extends keyof Resume>(key: K, index: number, val: unknown) {
    update((prev) => ({
      ...prev,
      [key]: (prev[key] as unknown[]).map((item, i) => (i === index ? val : item)),
    }));
  }
  function removeArr<K extends keyof Resume>(key: K, index: number) {
    update((prev) => ({
      ...prev,
      [key]: (prev[key] as unknown[]).filter((_, i) => i !== index),
    }));
  }
  function addArr<K extends keyof Resume>(key: K, item: unknown) {
    update((prev) => ({ ...prev, [key]: [...(prev[key] as unknown[]), item] }));
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const updated = recordEdits(saved, draft, provenance);
      await updateDoc(doc(db, "jobs", jobId), {
        resumeJson: draft,
        provenance: updated,
      });
      setProvenance(updated);
      setSaved(draft);
      setDirty(false);
      clearTimeout(saveFlashTimer.current);
      setSaveFlash(true);
      saveFlashTimer.current = setTimeout(() => setSaveFlash(false), 2000);
    } catch (e) {
      setError(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleReextract() {
    if (!confirm("Re-extract using a more capable model? This will overwrite the current resume, keeping any fields you manually edited.")) return;
    setReextracting(true);
    setError(null);
    try {
      await reextractJob(user, jobId);
      // Reload the updated resume from Firestore
      const snap = await getDoc(doc(db, "jobs", jobId));
      if (!snap.exists()) return;
      const data = snap.data();
      const fresh = data["resumeJson"] as Resume;
      const prov = data["provenance"] as ProvenanceMap;
      setDraft(fresh);
      setSaved(fresh);
      setProvenance(prov);
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReextracting(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    setError(null);
    try {
      const { url } = await publishJob(user, jobId);
      setPublishedUrl(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div style="display:flex;flex-direction:column;height:100vh;overflow:hidden">
      {/* ── top bar ── */}
      <div class="preview-bar">
        <span style="font-weight:600;font-size:0.95rem">{draft.basics.name || "(unnamed)"}</span>
        <div class="spacer" />
        <span style={`font-size:0.8rem;color:${saveFlash ? "var(--accent)" : "var(--fg-muted)"};transition:color 0.3s`}>
          {dirty ? "Unsaved changes" : saveFlash ? "Saved ✓" : "Saved"}
        </span>
        <button
          class="btn btn-ghost"
          style="font-size:0.85rem"
          onClick={() => void handleSave()}
          disabled={saving || !dirty}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          class="btn btn-ghost"
          style="font-size:0.85rem"
          title="Re-run extraction with a more capable model. Your manual edits are preserved."
          onClick={() => void handleReextract()}
          disabled={reextracting || dirty}
        >
          {reextracting ? "Extracting…" : "Try harder"}
        </button>
        {publishedUrl ? (
          <a
            href={publishedUrl}
            target="_blank"
            rel="noreferrer"
            class="btn btn-ghost"
            style="font-size:0.85rem"
          >
            View live ↗
          </a>
        ) : (
          <button
            class="btn btn-primary"
            style="font-size:0.85rem"
            onClick={() => void handlePublish()}
            disabled={publishing || dirty}
          >
            {publishing ? "Publishing…" : "Publish"}
          </button>
        )}
        <button class="btn btn-ghost" style="font-size:0.85rem" onClick={onStartOver}>
          Start over
        </button>
      </div>

      {error && (
        <div style="padding:0.35rem 1.5rem;background:var(--bg)">
          <p class="error-text">{error}</p>
        </div>
      )}

      {/* ── split layout ── */}
      <div style="display:flex;flex:1;overflow:hidden">
        {/* Form panel */}
        <div class="ed-panel">
          <Section title="Basics">
            <BasicsForm
              value={draft.basics}
              onChange={(v) => update((prev) => ({ ...prev, basics: v }))}
            />
          </Section>

          <Section title="Experience" count={draft.experience.length}>
            {draft.experience.map((exp, i) => (
              <ExpCard
                key={i}
                value={exp}
                onChange={(v) => updArr("experience", i, v)}
                onRemove={() => removeArr("experience", i)}
              />
            ))}
            <AddBtn label="+ Add position" onClick={() => addArr("experience", emptyExp())} />
          </Section>

          <Section title="Education" count={draft.education.length}>
            {draft.education.map((edu, i) => (
              <EduCard
                key={i}
                value={edu}
                onChange={(v) => updArr("education", i, v)}
                onRemove={() => removeArr("education", i)}
              />
            ))}
            <AddBtn label="+ Add education" onClick={() => addArr("education", emptyEdu())} />
          </Section>

          <Section title="Skills" count={draft.skills.length}>
            {draft.skills.map((sg, i) => (
              <SkillCard
                key={i}
                value={sg}
                onChange={(v) => updArr("skills", i, v)}
                onRemove={() => removeArr("skills", i)}
              />
            ))}
            <AddBtn label="+ Add skill group" onClick={() => addArr("skills", emptySkill())} />
          </Section>

          <Section title="Projects" count={draft.projects.length}>
            {draft.projects.map((proj, i) => (
              <ProjCard
                key={i}
                value={proj}
                onChange={(v) => updArr("projects", i, v)}
                onRemove={() => removeArr("projects", i)}
              />
            ))}
            <AddBtn label="+ Add project" onClick={() => addArr("projects", emptyProj())} />
          </Section>

          <Section
            title="Certifications"
            count={draft.certifications.length}
            startOpen={draft.certifications.length > 0}
          >
            {draft.certifications.map((cert, i) => (
              <CertCard
                key={i}
                value={cert}
                onChange={(v) => updArr("certifications", i, v)}
                onRemove={() => removeArr("certifications", i)}
              />
            ))}
            <AddBtn
              label="+ Add certification"
              onClick={() => addArr("certifications", emptyCert())}
            />
          </Section>

          <Section
            title="Publications"
            count={draft.publications.length}
            startOpen={draft.publications.length > 0}
          >
            {draft.publications.map((pub, i) => (
              <PubCard
                key={i}
                value={pub}
                onChange={(v) => updArr("publications", i, v)}
                onRemove={() => removeArr("publications", i)}
              />
            ))}
            <AddBtn
              label="+ Add publication"
              onClick={() => addArr("publications", emptyPub())}
            />
          </Section>

          <Section
            title="Awards"
            count={draft.awards.length}
            startOpen={draft.awards.length > 0}
          >
            {draft.awards.map((award, i) => (
              <AwardCard
                key={i}
                value={award}
                onChange={(v) => updArr("awards", i, v)}
                onRemove={() => removeArr("awards", i)}
              />
            ))}
            <AddBtn label="+ Add award" onClick={() => addArr("awards", emptyAward())} />
          </Section>

          <Section
            title="Languages"
            count={draft.languages.length}
            startOpen={draft.languages.length > 0}
          >
            {draft.languages.map((lang, i) => (
              <LangCard
                key={i}
                value={lang}
                onChange={(v) => updArr("languages", i, v)}
                onRemove={() => removeArr("languages", i)}
              />
            ))}
            <AddBtn label="+ Add language" onClick={() => addArr("languages", emptyLang())} />
          </Section>

          <Section
            title="Volunteer"
            count={draft.volunteer.length}
            startOpen={draft.volunteer.length > 0}
          >
            {draft.volunteer.map((vol, i) => (
              <VolCard
                key={i}
                value={vol}
                onChange={(v) => updArr("volunteer", i, v)}
                onRemove={() => removeArr("volunteer", i)}
              />
            ))}
            <AddBtn label="+ Add volunteer" onClick={() => addArr("volunteer", emptyVol())} />
          </Section>

          <div style="height:2rem" />
        </div>

        {/* Preview panel */}
        <div
          style="flex:0 0 60%;display:flex;flex-direction:column;border-left:1px solid var(--border)"
        >
          <div
            class="preview-bar"
            style="height:48px;border-bottom:1px solid var(--border);padding:0 1rem"
          >
            {THEMES.map((t) => (
              <button
                key={t}
                class={`theme-option${theme === t ? " selected" : ""}`}
                style="min-width:auto;flex:none;padding:0.3em 0.7em;font-size:0.8rem"
                onClick={() => setTheme(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <iframe
            ref={iframeRef}
            class="preview-frame"
            title="Resume preview"
            style="flex:1;height:0"
          />
        </div>
      </div>
    </div>
  );
}
