# Fixture PDFs

Input corpus for step 3 (`HANDOFF.md` §9) — the local PDF → Gemini → Zod script. Later this
becomes the eval set described in §7.

## What's here

Both files come from the upstream project's `resume-samples/`
([iaasacademy/ai-resume-builder-aws](https://github.com/iaasacademy/ai-resume-builder-aws),
readme states MIT). Both describe invented people, so they are committed rather than ignored —
that keeps the regression suite reproducible. Any resume of a real person goes in this folder
too but stays ignored by `.gitignore`.

| File | Pages | Domain | Notes |
| :--- | :---- | :----- | :---- |
| `alice-whitfield.pdf` | 3 | AI architect | Single column, text layer intact, ~3.0k chars |
| `bob-castellano.pdf` | 4 | Executive chef | Single column, text layer intact, ~4.1k chars |

Both were produced by macOS Quartz, so both have a clean embedded text layer and neither
requires OCR.

The chef resume is more useful than it looks. It is the only thing here that tests whether the
schema is tech-biased — `technologies` should come back empty, and `skills` groups should be
things like "Menu Development", not programming languages. A schema that quietly assumes
software resumes will look fine on Alice and wrong on Bob.

Date formats in both are unambiguous (`21 Jan 2022 – Present`, `Feb 2021 – Present`,
`Graduated: 2015`), so they exercise the `year`/`month` normalization path but not the `raw`
fallback.

## What's still missing

`HANDOFF.md` §1 asks for five deliberately varied fixtures. These two both fall into category 1,
the clean single-column case. Still uncovered:

| # | Needed | Why it matters |
| :- | :----- | :------------- |
| 2 | Two-column layout | The case §4 claims feeding the PDF directly beats Textract on. Untested until a two-column fixture exists. |
| 3 | Scanned / image-only | No text layer at all. Determines whether Gemini's OCR is good enough to drop Document AI entirely. |
| 4 | Unusual dates | `"Spring '19 – present"`. The whole reason `ResumeDate.raw` exists. |
| 5 | Long academic CV, 5+ pages | Exercises `publications`, and pushes against the token budget in §6. |

Fixtures 2 and 3 are the load-bearing ones — they test the two architectural claims the GCP port
is built on. Until they exist, a green run across these two samples means the pipeline works on
the easy case, not that it works.
