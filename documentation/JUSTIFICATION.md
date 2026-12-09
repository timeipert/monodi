# Justified text in the print engine

State: 2026-12-08 (Monodi-Zero 0.9.1, branch `print/registers-and-ligature-words`).

## What it is for

Running text of a printed volume (source descriptions, notation documentation, notes on use, introductions) is set in
justified columns: every line ends flush at the right edge. In narrow columns this is hard. The columns of the Corpus
Monodicum volumes are 147 pt wide (about 28 characters of 10 pt type, the measure of the printed volume II-2), and many
words are long ("Überlieferungsträger", "Editionsquellen"). The first method, **first fit** (put as many words on a line
as fit, then start the next), left a third of the lines so short that closing them up would have needed gaps of two
spaces and more; those lines were left unjustified, and most of the other lines had wide gaps next to cramped ones.

This document describes the method that replaced it for justified text, the numbers it reaches, and how it is checked.

## Who it is for

People who change the PDF export (`src/app/pdf-export.service.ts`, `src/app/print/`) and people who judge the output of
the volumes (editors, the type setter of a volume).

## Where to start

| File | What it holds |
|---|---|
| `src/app/print/line-break.ts` | The line breaker: the Knuth–Plass algorithm (D. Knuth and M. Plass, "Breaking paragraphs into lines", 1981; the method of the typesetting system TeX). No dependency on a PDF library. |
| `src/app/print/markdown-layout.ts` | `layoutInlines(..., { justify: true })` turns a paragraph into the items of the line breaker and builds the lines from its answer. The constants `SPACE_STRETCH`, `SPACE_SHRINK`, `GLYPH_EXPANSION` are defined here. |
| `src/app/pdf-export.service.ts` | `drawMdLines` closes up each line when it draws it; `drawMdFlow` asks for the optimal layout when `align` is `justify`; `justifyTally` counts the result for the report. |
| `src/app/print/line-break.spec.ts`, `src/app/print/markdown.spec.ts` | Specs of the breaker and of the layout. |

## How it works

1. **The whole paragraph is broken at once.** A paragraph is a list of *boxes* (words, or the parts of a word between two
   places where it may be hyphenated), *glue* (the space between words) and *penalties* (places where a word may be cut,
   with the width of the hyphen). The breaker looks at all ways to break the paragraph and takes the one in which the
   lines are most even, not the one in which the first lines are fullest. A line costs more the further it has to be
   stretched or squeezed (cubic in the ratio below), a hyphen costs a little (penalty 50, as in TeX), two hyphens in a row
   and a hyphen before the last line cost a lot.
2. **Each line may give a little in two ways, at the same ratio.** Spaces grow by up to half and shrink by up to a third
   of their width (`SPACE_STRETCH` 0.5, `SPACE_SHRINK` 1/3, the values of TeX). The letters of the line are drawn up to
   2 % wider or narrower (`GLYPH_EXPANSION` 0.02, the font expansion of pdfTeX). A stretch ratio *r* of 1 means that a
   line uses all that the rules allow; with *r* the spaces grow by *r* · 0.5 space and the letters by *r* · 2 %.
3. **Passes.** The breaker first looks for a solution in which every line has *r* up to 1.5, then 3, 8, 40, and at last for
   any solution in which no line is too wide (a line of a single word has no gap and can only stretch its letters; it is
   accepted at that pass, at a high cost). Where no solution exists (a word wider than the column that cannot be cut), the first-fit
   method of `layoutInlines` is used for the paragraph.
4. **Drawing.** `drawMdLines` computes *r* for each line from the room that is left, scales the glyphs of the line
   horizontally about its left edge and adds the rest to the gaps. The scaling is a PDF graphics frame around the line
   (`q`, a `cm` matrix that scales x, the text, `Q`), so ligatures, small capitals, links and drawn glyphs are
   scaled together; the clickable area of a link is scaled with it. A line with *r* above 2.5 stays unjustified (`MD_MAX_RATIO`).
   The scale is limited to −2.1 % and +3 %; where *r* is larger the gaps take the rest.
5. **The last line of a paragraph** stays at its natural width unless it is wider than the column (then it is closed up).
   A line that ends at a hard line break is not justified; `drawMdFlow` sets each part between hard breaks as a
   paragraph of its own.

Not changed: ragged text (registers, tables, labels), which uses the first-fit method.

## Result (state 2026-12-08)

Measured on the volumes built from the internal export of 2026-11-03, with the drawing code before and after. "Gap growth"
is the width added to each gap between words, in widths of a space; for a line left unjustified it is the growth that
would have been needed.

| Volume | Justified lines | Left unjustified: before → after | Gap growth above 1 space | Mean squared gap growth |
|---|---|---|---|---|
| II-4.1 | 652 → 627 | 37.0 % → 1.0 % | 36.8 % → 3.0 % | 1.50 → 0.21 |
| I-1.1 | 690 → 660 | 32.6 % → 0.8 % | 32.6 % → 2.6 % | 1.28 → 0.18 |
| III-1.1 | 637 → 611 | 33.0 % → 0.7 % | 33.0 % → 2.6 % | 1.31 → 0.18 |
| V-2 | 815 → 788 | 30.4 % → 1.3 % | 30.4 % → 2.8 % | 1.23 → 0.22 |

The glyphs of a line are scaled by 1.1 % on average (largest: −2 % and +3 %). Without the glyph scaling, the optimal
breaking alone reaches 26 % unjustified and a mean squared gap growth of 0.86 in II-4.1: the narrow column leaves too
little room to give with the spaces alone. About a third of the lines are set tighter than natural (the spaces shrink),
which is normal for an optimal breaker.

The PDF report of each volume (`<volume>.<lang>.report.json`, key `justification`) holds the same kind of numbers:
`lines`, `loose` (*r* above 1), `ragged` (*r* above 2.5, left unjustified), `shrunk`, `hyphenated`, `meanSquare`.

## Typographic rules added on 2026-12-09

| Rule | Where | Effect |
|---|---|---|
| A third hyphenated line in a row costs 250,000 (a last line narrower than 2 em costs 20,000) | `src/app/print/line-break.ts` (`tripleHyphen`, `shortLast`, `minLast`) | In the passes up to a stretch ratio of 2 (`strictUpTo`) such a break is not accepted at all; later passes weigh its cost against loose lines. Volume I-1.1: lines with three or more hyphens in a row 42 → 24 (count from the text of the PDF, `pdftotext -raw`), hyphenated lines 270 → 252, mean squared gap growth 0.58 → 0.62. |
| Three dots are one ellipsis character | `typo` in `src/app/print/typography.ts` | "Improperia … Lamentum" |
| Number ranges get an en dash in all texts, also those drawn directly (references of a section, rubrics, the head of a play) | `typo` | "Mt 28, 1–7"; document IDs ("Ma 20-4-102v-4") keep their hyphens. |
| Spaces inside references do not break: after an abbreviation ("S. 217", "f. 102v", "vgl. Mk"), between a siglum and its number ("Pa 1139", "CAO 3782"), between chapter and verse ("Mt 28, 1–7"), in "12. Jh" | `bindSpaces` in `typography.ts`; `layoutInlines` sets such a reference as one word that is never hyphenated | A reference stays on one line; the space inside it does not stretch. |
| A rubric in capitals ("VERSUS MULIERUM") is letter-spaced by 6 % of its size | `RUBRIC_CAPS_TRACKING` in `src/app/pdf-export.service.ts` | Closely set capitals look cramped. |

## How it is checked

- `npm run test:ci`: `line-break.spec.ts` (breaks only at glue and penalties, every line fits, an optimal breaking is more
  even than first fit on 60 generated paragraphs, hyphens, forbidden breaks, a word that cannot be cut gives `null`,
  different widths of the first line) and the section "justified text" of `markdown.spec.ts`.
- `npm run test:pdf-batch`: a text part of 8 paragraphs in two columns must come out with at most 10 % of lines unjustified
  (`report.justification`).
- By eye: render a page with two-column text (for example page 7 of II-4.1) and look at the right edge and the gaps.

## What is open (state 2026-12-08)

1. **Hyphenation points.** The German patterns (`hyphen/de-1996`, `src/app/print/hyphenate.ts`) cut "Editionsquellen"
   after "Editi-" (letters complete, but not at the syllable "Edi-ti-ons-"). The breaker uses what the patterns give.
   Options: a list of exceptions for the vocabulary of the volumes, or a different pattern set. Decision: the editors of
   the volumes, on advice of the type setter.
2. **The figure export** (`src/app/print/svg-recorder.ts`) records text calls and does not know the scaling frame. It does not
   draw justified running text, so nothing changes there; a future use would need the scale as a transform.
3. **Existing PDFs** of the volumes built before 2026-12-08 differ in their line breaks and page numbers from a rebuild; the
   concordance of trope elements and any other table of page numbers must be rebuilt after the volumes.
