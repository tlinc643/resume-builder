export const THEMES = {
  // ── Classic ────────────────────────────────────────────────────────────────
  // Traditional serif resume: Georgia, black/white, no color, ALL-CAPS headings
  // with a thin rule, italicised subtitles. Looks right on paper.
  classic: `
*,*::before,*::after{box-sizing:border-box}
body{font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.65;color:#1a1a1a;background:#fff;max-width:860px;margin:0 auto;padding:2.5rem 3rem}
a{color:#1a1a1a;text-decoration:underline}
a:hover{text-decoration:none}
header{border-bottom:2px solid #1a1a1a;padding-bottom:1.25em;margin-bottom:1.75em}
h1.name{font-size:2.6em;margin:0 0 .1em;font-weight:bold;letter-spacing:-.01em}
.headline{font-size:1.05em;color:#444;margin:.2em 0 .6em;font-style:italic}
.contact{font-size:.875em;color:#444;margin:.5em 0 0}
.contact span+span::before{content:" · "}
p.summary{margin:.9em 0 0;font-size:.95em}
section{margin:1.5em 0}
h2.section-title{font-size:.78em;text-transform:uppercase;letter-spacing:.14em;color:#1a1a1a;border-bottom:1px solid #aaa;padding-bottom:.35em;margin:0 0 .8em;font-weight:bold}
.entry{margin:0 0 1.25em}
.entry-header{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:.25em}
h3.entry-title{font-size:1em;font-weight:bold;margin:0}
.entry-subtitle{font-size:.9em;color:#333;font-style:italic}
.entry-meta{font-size:.85em;color:#555;white-space:nowrap}
.entry-location{font-size:.85em;color:#555}
p.entry-summary{margin:.4em 0;font-size:.95em}
ul.highlights{margin:.4em 0;padding-left:1.4em}
ul.highlights li{margin:.2em 0;font-size:.95em}
.tags{display:flex;flex-wrap:wrap;gap:.3em;margin:.4em 0}
.tag{font-size:.78em;padding:.15em .5em;border:1px solid #999;color:#444}
.skill-group{margin:.35em 0}
.skill-category{font-weight:bold;font-size:.9em}
.skill-items{color:#333;font-size:.9em}
.lang-list{display:flex;flex-wrap:wrap;gap:.5em 2em}
.lang-item{font-size:.9em}
.lang-level{color:#555}
@media print{body{padding:1rem;font-size:12pt}a{color:#1a1a1a;text-decoration:none}}
`.trim(),

  // ── Modern ─────────────────────────────────────────────────────────────────
  // Dark gradient header on a light-gray page, white content card with a shadow.
  // Indigo accent for section headings (left-bar treatment), blue company names,
  // pill badges for dates, filled pill tags. Unmistakably contemporary.
  modern: `
*,*::before,*::after{box-sizing:border-box}
html{background:#e2e8f0;min-height:100%}
body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.55;color:#1e293b;background:#fff;max-width:900px;margin:0 auto;padding:0 0 3.5rem;box-shadow:0 10px 48px rgba(0,0,0,.18);border-radius:0 0 12px 12px}
a{color:#3b82f6;text-decoration:none}
a:hover{text-decoration:underline}
header{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 55%,#1d4ed8 100%);color:#fff;padding:3rem 3rem 2.75rem;border-radius:0}
h1.name{font-size:2.9em;font-weight:800;margin:0 0 .15em;color:#fff;letter-spacing:-.025em;line-height:1.1}
.headline{font-size:1.1em;color:#93c5fd;margin:.1em 0 1em;font-weight:400}
.contact{font-size:.875em;color:#94a3b8;display:flex;flex-wrap:wrap;gap:.35em 1.5em;margin:.5em 0 0}
.contact a{color:#7dd3fc}
.contact span+span::before{content:none}
p.summary{margin:1.25em 0 0;color:#cbd5e1;font-size:.95em;line-height:1.65}
main{padding:0 3rem}
section{margin:2.25em 0}
h2.section-title{font-size:.72em;font-weight:700;text-transform:uppercase;letter-spacing:.16em;color:#3b82f6;border-left:3px solid #3b82f6;border-bottom:none;padding:.05em 0 .05em .75em;margin:0 0 1.1em}
.entry{margin:0 0 1.5em}
.entry-header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.25em}
h3.entry-title{font-size:1.05em;font-weight:700;margin:0;color:#0f172a}
.entry-subtitle{font-size:.9em;color:#2563eb;font-weight:500}
.entry-meta{font-size:.75em;color:#1d4ed8;background:#dbeafe;padding:.2em .6em;border-radius:99px;white-space:nowrap;font-weight:500}
.entry-location{font-size:.82em;color:#64748b;margin-top:.1em}
p.entry-summary{margin:.5em 0;color:#374151}
ul.highlights{margin:.5em 0;padding-left:1.25em;color:#374151}
ul.highlights li{margin:.25em 0}
.tags{display:flex;flex-wrap:wrap;gap:.3em;margin:.5em 0}
.tag{font-size:.75em;padding:.22em .6em;background:#ede9fe;border-radius:99px;color:#5b21b6;border:none;font-weight:500}
.skill-group{margin:.4em 0}
.skill-category{font-weight:700;font-size:.875em;color:#0f172a}
.skill-items{color:#475569;font-size:.875em}
.lang-list{display:flex;flex-wrap:wrap;gap:.5em 2em}
.lang-item{font-size:.875em}
.lang-level{color:#64748b}
@media print{html{background:#fff}body{box-shadow:none;border-radius:0;padding-bottom:0}header{padding:1.5rem 2rem}main{padding:0 2rem}a{color:inherit}}
`.trim(),

  // ── Minimal ────────────────────────────────────────────────────────────────
  // Two-column layout: each section is a CSS grid with the section title pinned
  // in a 115 px left column and all entries stacked in the right column.
  // Header is a compact flex row: name+headline left, contact stacked right.
  // No decorative colour. Density over decoration.
  minimal: `
*,*::before,*::after{box-sizing:border-box}
body{font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.45;color:#111;background:#fff;max-width:800px;margin:0 auto;padding:2.5rem 2.5rem}
a{color:#111;text-decoration:none}
a:hover{text-decoration:underline}
header{display:grid;grid-template-columns:1fr max-content;grid-template-rows:auto auto auto;column-gap:2rem;align-items:start;border-bottom:2px solid #111;padding-bottom:.9rem;margin-bottom:1.25rem}
h1.name{grid-column:1;grid-row:1;font-size:1.75em;font-weight:700;margin:0;letter-spacing:-.015em}
.headline{grid-column:1;grid-row:2;color:#555;margin:.15em 0 0;font-size:.9em}
.contact{grid-column:2;grid-row:1/3;display:flex;flex-direction:column;align-items:flex-end;gap:.15em;font-size:.8em;color:#555;text-align:right}
.contact span+span::before{content:none}
p.summary{grid-column:1/-1;grid-row:3;margin:.75em 0 0;font-size:.875em;color:#444;line-height:1.5}
section{display:grid;grid-template-columns:115px 1fr;column-gap:1.75rem;margin:.9em 0;padding-top:.7em;border-top:1px solid #ddd}
h2.section-title{grid-column:1;font-size:.68em;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#aaa;margin:0;border:none;align-self:start;padding-top:.15em}
section>*:not(h2.section-title){grid-column:2}
.entry{margin:0 0 .75em}
.entry:last-child{margin-bottom:0}
.entry-header{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:.2em}
h3.entry-title{font-size:.9em;font-weight:700;margin:0}
.entry-subtitle{font-size:.85em;color:#555}
.entry-meta{font-size:.8em;color:#999;white-space:nowrap}
.entry-location{font-size:.8em;color:#999}
p.entry-summary{margin:.3em 0;font-size:.875em;color:#333}
ul.highlights{margin:.3em 0;padding-left:1.2em}
ul.highlights li{margin:.1em 0;font-size:.875em}
.tags{display:flex;flex-wrap:wrap;gap:.2em;margin:.3em 0}
.tag{font-size:.73em;padding:.1em .35em;border:1px solid #ddd;color:#666;border-radius:2px}
.skill-group{margin:.2em 0;font-size:.875em}
.skill-category{font-weight:700}
.skill-items{color:#555}
.lang-list{display:flex;flex-wrap:wrap;gap:.4em 1.5em}
.lang-item{font-size:.875em}
.lang-level{color:#888}
@media print{body{padding:1rem}}
`.trim(),
} as const;

export type ThemeName = keyof typeof THEMES;
