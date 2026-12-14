# Export targets of the PDF dialog

State: 2026-12-14 (baseline: Monodi-Zero 0.9.1).

**What it is for.** The print dialog (`src/app/pdf-export-dialog.component.ts`) produces output for different purposes. The
field "Output for" selects the purpose; it is remembered separately for one document and for several documents.

**Who it is for.** Editors who print or publish chants, and maintainers of the export code.

| Preset | Value | What comes out | Default for |
|---|---|---|---|
| Print copy | `copy` | Title, one line of metadata, notation, critical apparatus, and a small grey footer: "Monodi-Zero · document ID · siglum · exported 2026-12-14", page n / m. No title page, no running head. | one document |
| Proof copy | `proof` | As the print copy, plus title page (metadata table; with contents for several documents) and running head on every page. For checking and correcting. | |
| Edition | `edition` | Layout of the printed volume: heading and metadata line, running head, title page, contents, cover, source descriptions, notation documentation. No footer line. | several documents |
| Notation only | `notation` | The chant on a normal page. No heading, metadata, apparatus, running head, page number or footer. For a publication or a handout. | |
| Figure, vector PDF | `figure-pdf` | One PDF page per picture, cut to the drawing (4 pt padding). Text stays text, the font is embedded. | |
| Figure, SVG | `figure-svg` | The picture the dataset pages use (`documentation/CHANT-SVG.md`). Editable in vector programs. | |
| Figure, PNG | `figure-png` | The SVG drawn at 300, 600 or 1200 dpi, white or transparent ground. | |

Choosing a preset sets the options of the dialog (`src/app/print/export-presets.ts`, `presetOptions`); every option can be
changed afterwards, for example a footer on "Notation only" or the cover on a proof copy. The choice and the changes are
remembered separately for one document and for several (storage key `monodi_pdf_dialog_v2_<single|multi>`; version 2 started
on 2026-12-14, when the earlier one-document default "content only", the staves alone, was replaced by the print copy).

The footer line (`PdfExportOptions.footer`, text from `footerText`) is drawn in the foot margin on every page of the edition
in 6.5 pt grey, in the same place as the setting `pdfDraftStamp`; if the setting is set too, both stand in one line.

Figure presets draw the chant alone (no apparatus unless ticked). Line width is the page width of the settings, so systems
wrap as in the edition. Several documents give one file per document in a ZIP.

## How it works

- `notation` (target `content`): the dialog calls `PdfExportService.exportDocuments` with `heading: false`, `runningHead: false`, no title page.
- Figures: `src/app/print/figure.ts`. `renderFigurePdf` lays the chant out twice. Run 1 records the drawing (`SvgRecorder.inkBox`)
  to learn where the ink is; run 2 writes the real PDF and, before it is written, gives every page a media box of its ink and
  moves the content to the box corner. `renderFigureSvg` is `renderChantSvg`. `renderFigurePng` draws that SVG on a canvas.

## Check

`npx ng test --watch=false --browsers=ChromeHeadless --include='src/app/print/figure.spec.ts' --include='src/app/print/export-presets.spec.ts'` (media box of the PDF equals the
SVG size; the options each preset sets; the footer text). The PNG path needs a browser canvas and has no automated test (open, state 2026-11-15).

## Open

1. PNG and the dialog are not covered by an automated test. Role: maintainer of the export.
2. The footer names the tool without a version (the app has no version constant, state 2026-12-14). Role: maintainer of the export. Further targets considered, not built: slide
   (wide 16:9, large type), figure with text as outlines (for publishers that require it). Role: editors decide which are needed.
