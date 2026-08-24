import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Resume } from "@resume/schema";
import { renderResume } from "./render.js";
import type { ThemeName } from "./themes.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "../../schema/fixtures");

function loadFixture(name: string): Resume {
  const raw: unknown = JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
  return Resume.parse(raw);
}

const minimal = loadFixture("minimal.json");
const academic = loadFixture("academic-cv.json");
const themes: ThemeName[] = ["classic", "modern", "minimal"];

describe("renderResume", () => {
  it("produces a complete HTML document for every theme", () => {
    for (const theme of themes) {
      const html = renderResume(minimal, theme);
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain("<html");
      expect(html).toContain("</html>");
      expect(html).toContain("<head>");
      expect(html).toContain("<body>");
    }
  });

  it("renders the subject's name in an h1", () => {
    const html = renderResume(minimal, "classic");
    expect(html).toContain("<h1");
    expect(html).toContain("Dana Okafor");
  });

  it("renders headline and summary when present", () => {
    const html = renderResume(minimal, "modern");
    expect(html).toContain("Backend Engineer");
    expect(html).toContain("data pipelines");
  });

  it("renders contact info", () => {
    const html = renderResume(minimal, "minimal");
    expect(html).toContain("dana@example.com");
    expect(html).toContain("Oakland");
  });

  it("renders experience section", () => {
    const html = renderResume(minimal, "classic");
    expect(html).toContain("Northwind Logistics");
    expect(html).toContain("Senior Backend Engineer");
    expect(html).toContain("Experience");
  });

  it("renders education section", () => {
    const html = renderResume(minimal, "modern");
    expect(html).toContain("Education");
    // minimal fixture has education
    expect(html).toMatch(/B\.?S\.?|Master|University|College/i);
  });

  it("renders all sections present in the academic CV", () => {
    const html = renderResume(academic, "modern");
    expect(html).toContain("Dr. Ingrid Halvorsen");
    expect(html).toContain("Publications");
    expect(html).toContain("Stochastic representation");
    expect(html).toContain("Awards");
    expect(html).toContain("Languages");
  });

  it("omits empty sections entirely", () => {
    // academic CV has no certifications
    const html = renderResume(academic, "classic");
    expect(html).not.toContain("Certifications");

    // minimal fixture — check it renders without crashing on absent sections
    const minHtml = renderResume(minimal, "minimal");
    expect(minHtml).toBeTruthy();
  });

  it("embeds the theme CSS in the <style> tag", () => {
    const classic = renderResume(minimal, "classic");
    expect(classic).toContain("Georgia");

    const modern = renderResume(minimal, "modern");
    expect(modern).toContain("system-ui");

    const minTheme = renderResume(minimal, "minimal");
    expect(minTheme).toContain("Helvetica");
  });

  it("sets noindex meta tag on every page", () => {
    for (const theme of themes) {
      const html = renderResume(minimal, theme);
      expect(html).toContain('content="noindex"');
    }
  });

  it("renders links with href attributes", () => {
    const html = renderResume(minimal, "classic");
    expect(html).toContain('href="https://www.linkedin.com/in/danaok"');
  });

  it("does not produce bare JSX escape artifacts", () => {
    for (const fixture of [minimal, academic]) {
      for (const theme of themes) {
        const html = renderResume(fixture, theme);
        expect(html).not.toContain("undefined");
        expect(html).not.toContain("[object Object]");
      }
    }
  });
});
