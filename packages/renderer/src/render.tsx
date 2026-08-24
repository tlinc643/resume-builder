import { renderToString } from "preact-render-to-string";
import type {
  Award,
  Basics,
  Certification,
  DateRange,
  Education,
  Experience,
  Language,
  Link,
  Location,
  Project,
  Publication,
  Resume,
  SkillGroup,
  Volunteer,
} from "@resume/schema";
import { THEMES, type ThemeName } from "./themes.js";
import { LINK_LABELS, fmtDate, fmtDateRange, fmtLocation } from "./helpers.js";

export function renderResume(resume: Resume, theme: ThemeName): string {
  const html = renderToString(<Page resume={resume} theme={theme} />);
  return `<!DOCTYPE html>\n${html}`;
}

// ── Page shell ──────────────────────────────────────────────────────────────

function Page({ resume, theme }: { resume: Resume; theme: ThemeName }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{resume.basics.name}</title>
        {/* Safe: THEMES values are string literals, not user data */}
        <style dangerouslySetInnerHTML={{ __html: THEMES[theme] }} />
      </head>
      <body>
        <BasicsHeader basics={resume.basics} />
        <main>
          <ExperienceSection entries={resume.experience} />
          <EducationSection entries={resume.education} />
          <SkillsSection groups={resume.skills} />
          <ProjectsSection entries={resume.projects} />
          <CertsSection entries={resume.certifications} />
          <PublicationsSection entries={resume.publications} />
          <AwardsSection entries={resume.awards} />
          <LanguagesSection entries={resume.languages} />
          <VolunteerSection entries={resume.volunteer} />
        </main>
      </body>
    </html>
  );
}

// ── Basics ───────────────────────────────────────────────────────────────────

function BasicsHeader({ basics }: { basics: Basics }) {
  const loc = fmtLocation(basics.location);
  return (
    <header>
      <h1 class="name">{basics.name}</h1>
      {basics.headline && <p class="headline">{basics.headline}</p>}
      <div class="contact">
        {basics.email && <span>{basics.email}</span>}
        {basics.phone && <span>{basics.phone}</span>}
        {loc && <span>{loc}</span>}
        {basics.links.map((link) => (
          <span key={link.url}>
            <LinkAnchor link={link} />
          </span>
        ))}
      </div>
      {basics.summary && <p class="summary">{basics.summary}</p>}
    </header>
  );
}

function LinkAnchor({ link }: { link: Link }) {
  const label = link.label ?? LINK_LABELS[link.type] ?? link.type;
  return <a href={link.url}>{label}</a>;
}

// ── Shared primitives ─────────────────────────────────────────────────────────

function DateMeta({ dates }: { dates: DateRange }) {
  const s = fmtDateRange(dates);
  return s ? <span class="entry-meta">{s}</span> : null;
}

function LocationSpan({ location }: { location: Location }) {
  const s = fmtLocation(location);
  return s ? <div class="entry-location">{s}</div> : null;
}

function Highlights({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <ul class="highlights">
      {items.map((h, i) => (
        <li key={i}>{h}</li>
      ))}
    </ul>
  );
}

function Tags({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div class="tags">
      {items.map((t) => (
        <span class="tag" key={t}>{t}</span>
      ))}
    </div>
  );
}

// ── Experience ────────────────────────────────────────────────────────────────

function ExperienceSection({ entries }: { entries: readonly Experience[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Experience</h2>
      {entries.map((exp, i) => (
        <ExperienceEntry key={i} exp={exp} />
      ))}
    </section>
  );
}

function ExperienceEntry({ exp }: { exp: Experience }) {
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">
          {exp.role} · {exp.company}
        </h3>
        <DateMeta dates={exp.dates} />
      </div>
      <LocationSpan location={exp.location} />
      {exp.summary && <p class="entry-summary">{exp.summary}</p>}
      <Highlights items={exp.highlights} />
      <Tags items={exp.technologies} />
    </div>
  );
}

// ── Education ─────────────────────────────────────────────────────────────────

function EducationSection({ entries }: { entries: readonly Education[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Education</h2>
      {entries.map((edu, i) => (
        <EducationEntry key={i} edu={edu} />
      ))}
    </section>
  );
}

function EducationEntry({ edu }: { edu: Education }) {
  const degree = [edu.degree, edu.field].filter(Boolean).join(", ");
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">{edu.institution}</h3>
        <DateMeta dates={edu.dates} />
      </div>
      {degree && <div class="entry-subtitle">{degree}</div>}
      <LocationSpan location={edu.location} />
      {edu.grade && <div class="entry-meta">{edu.grade}</div>}
      <Highlights items={edu.honors} />
      <Highlights items={edu.highlights} />
    </div>
  );
}

// ── Skills ────────────────────────────────────────────────────────────────────

function SkillsSection({ groups }: { groups: readonly SkillGroup[] }) {
  if (groups.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Skills</h2>
      {groups.map((g, i) => (
        <SkillGroupRow key={i} group={g} />
      ))}
    </section>
  );
}

function SkillGroupRow({ group }: { group: SkillGroup }) {
  return (
    <div class="skill-group">
      {group.category && <span class="skill-category">{group.category}: </span>}
      <span class="skill-items">{group.items.join(", ")}</span>
    </div>
  );
}

// ── Projects ──────────────────────────────────────────────────────────────────

function ProjectsSection({ entries }: { entries: readonly Project[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Projects</h2>
      {entries.map((p, i) => (
        <ProjectEntry key={i} project={p} />
      ))}
    </section>
  );
}

function ProjectEntry({ project }: { project: Project }) {
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">
          {project.url ? <a href={project.url}>{project.name}</a> : project.name}
        </h3>
        <DateMeta dates={project.dates} />
      </div>
      {project.description && <p class="entry-summary">{project.description}</p>}
      <Highlights items={project.highlights} />
      <Tags items={project.technologies} />
    </div>
  );
}

// ── Certifications ────────────────────────────────────────────────────────────

function CertsSection({ entries }: { entries: readonly Certification[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Certifications</h2>
      {entries.map((c, i) => (
        <CertEntry key={i} cert={c} />
      ))}
    </section>
  );
}

function CertEntry({ cert }: { cert: Certification }) {
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">
          {cert.url ? <a href={cert.url}>{cert.name}</a> : cert.name}
        </h3>
        <span class="entry-meta">{fmtDate(cert.date)}</span>
      </div>
      {cert.issuer && <div class="entry-subtitle">{cert.issuer}</div>}
      {cert.credentialId && <div class="entry-meta">ID: {cert.credentialId}</div>}
    </div>
  );
}

// ── Publications ──────────────────────────────────────────────────────────────

function PublicationsSection({ entries }: { entries: readonly Publication[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Publications</h2>
      {entries.map((p, i) => (
        <PublicationEntry key={i} pub={p} />
      ))}
    </section>
  );
}

function PublicationEntry({ pub }: { pub: Publication }) {
  const title = pub.url ? <a href={pub.url}>{pub.title}</a> : pub.title;
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">{title}</h3>
        <span class="entry-meta">{fmtDate(pub.date)}</span>
      </div>
      {pub.authors.length > 0 && (
        <div class="entry-subtitle">{pub.authors.join(", ")}</div>
      )}
      {pub.venue && <div class="entry-meta">{pub.venue}</div>}
      {pub.doi && <div class="entry-meta">DOI: {pub.doi}</div>}
      {pub.citation && !pub.authors.length && (
        <p class="entry-summary">{pub.citation}</p>
      )}
    </div>
  );
}

// ── Awards ────────────────────────────────────────────────────────────────────

function AwardsSection({ entries }: { entries: readonly Award[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Awards</h2>
      {entries.map((a, i) => (
        <AwardEntry key={i} award={a} />
      ))}
    </section>
  );
}

function AwardEntry({ award }: { award: Award }) {
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">{award.title}</h3>
        <span class="entry-meta">{fmtDate(award.date)}</span>
      </div>
      {award.issuer && <div class="entry-subtitle">{award.issuer}</div>}
      {award.description && <p class="entry-summary">{award.description}</p>}
    </div>
  );
}

// ── Languages ─────────────────────────────────────────────────────────────────

function LanguagesSection({ entries }: { entries: readonly Language[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Languages</h2>
      <div class="lang-list">
        {entries.map((l) => (
          <div class="lang-item" key={l.name}>
            {l.name}
            {l.proficiency !== "unspecified" && (
              <span class="lang-level"> ({l.proficiency})</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

// ── Volunteer ─────────────────────────────────────────────────────────────────

function VolunteerSection({ entries }: { entries: readonly Volunteer[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 class="section-title">Volunteer</h2>
      {entries.map((v, i) => (
        <VolunteerEntry key={i} vol={v} />
      ))}
    </section>
  );
}

function VolunteerEntry({ vol }: { vol: Volunteer }) {
  return (
    <div class="entry">
      <div class="entry-header">
        <h3 class="entry-title">
          {vol.role ? `${vol.role} · ${vol.organization}` : vol.organization}
        </h3>
        <DateMeta dates={vol.dates} />
      </div>
      <Highlights items={vol.highlights} />
    </div>
  );
}
