import type { DateRange, Location, ResumeDate } from "@resume/schema";

export function fmtDate(d: ResumeDate): string {
  return d.raw ?? "";
}

export function fmtDateRange(r: DateRange): string {
  const start = fmtDate(r.start);
  const end = r.isCurrent ? "Present" : fmtDate(r.end);
  if (!start && !end) return "";
  if (!start) return end;
  if (!end || start === end) return start;
  return `${start}–${end}`;
}

export function fmtLocation(loc: Location): string {
  return [loc.city, loc.region, loc.country].filter(Boolean).join(", ");
}

export const LINK_LABELS: Record<string, string> = {
  website: "Website",
  linkedin: "LinkedIn",
  github: "GitHub",
  scholar: "Scholar",
  orcid: "ORCID",
  twitter: "Twitter / X",
  other: "Link",
};
