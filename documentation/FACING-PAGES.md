# Facing pages: main parts on right-hand pages (`pdfRectoStarts`)

**What it is for.** In a printed book that is read as a spread, the right-hand page is the *recto* (odd page number, PDF
page 1 is a recto) and the left-hand page the *verso*. By custom, the main parts of a scholarly volume start on a recto;
a verso that would stay empty before them is left blank. This document describes how the PDF export of Monodi-Zero
(`src/app/pdf-export.service.ts`) does that. State: 2026-12-09.

**Who it is for.** Maintainers of the print export and of the print settings of a volume (CM-hub, `config/cm-volumes.yml`).

## Setting

`pdfRectoStarts: true` in the project settings (documented at `ProjectSettings` in `src/app/api.service.ts`). It takes
effect only together with `pdfMirrorMargins: true` (facing pages). Default: off, so existing exports do not change.

## What starts on a recto

| Part | Rule |
|---|---|
| Front matter text parts (notes on use, editorial signs, introduction) | each starts on a recto; `PdfTextPart.recto: false` lets one follow the part before on the next page |
| Part page "Edition" | recto |
| Page "Kritischer Bericht" (setting `pdfReportTitle`) | recto |
| First text part behind the critical report (registers) | recto; the parts that follow it come on the next page, however short |
| Parts of the critical report (sources, notations, apparatus) | follow the page "Kritischer Bericht" without a rule of their own |
| Cover, series page, title page, imprint, contents | the front pages are counted: cover is page 1, so the title page spread is verso/recto as in the book |

## How it works

- A blank page is a normal page added by `startOnRecto()`. It is entered in `partPages`, so it has no running head and no
  page number, but it counts for the page numbers.
- The front pages (covers, title pages, contents) must come to an even number, so that the first part behind them is a
  recto. The contents table grows into further pages while it is drawn, and the parity is only known afterwards. A blank
  page is therefore kept behind the front pages while the parts are drawn (`trailingBlank`). After the contents table
  the export drops it when the count comes out odd, or adds one when the table's count needs it.
- Page numbers recorded while drawing (contents, cross-references, links, bookmarks) use the same shift as before
  (`pageShift()`), so they stay correct.

## How it is checked

- `npm run test:pdf-batch` (`scripts/pdf-batch-smoke.mjs`): the front pages come to an even number, every main part
  starts on an odd page, a second part behind the report follows the first.
- Volumes of the Corpus Monodicum: the outline of each part PDF lists the start pages; the report of CM-hub
  (`work/print/teilbaende/*.de.report.json`) holds them.

## Open

1. Whether the sources of the edition (the chapter "1. Nevers", "2. Zypern") also start on a recto. They do not since
   2026-12-09: a blank page for each of them would add pages to every volume. Decision: the editorial board.
2. Whether the volume ends on an even page count (a blank last page). Not done.
