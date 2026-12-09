# Print extras: draft stamp, QR code per document and per chapter, PDF properties

State: 2026-12-09 (placeholder `{field:<name>}` and the chapter code `pdfChapterQr` added). For: the editors who build printed volumes with Monodi-Zero (headless, `scripts/export-pdf-batch.mjs`) and whoever maintains the
print engine. Start: the settings below, set in the job file of a volume (`settings`). Authoritative: the comments at `ProjectSettings` in
`src/app/api.service.ts`. Checked by: `npm run test:pdf-batch` (cases "PDF file carries title, author and keywords", "language", "QR code is drawn for each document", "a code is drawn for each document that has the field", "the document without the field is skipped", "a code is drawn at the heading of each chapter that has the field", "the chapter without the field is skipped") and `src/app/print/qr-code.spec.ts` (`qrAddress`, `chapterQrAddress`).

| Setting | What it does | Where it is drawn |
|---|---|---|
| `pdfDraftStamp` | A short grey text (6.5 pt) in the foot margin of every page after the front pages, for example `Entwurf · 2026-12-09 · 6680907`: the editors see which build a printout comes from. | `src/app/pdf-export.service.ts`, block "Draft stamp and links to the digital edition" |
| `pdfDocumentQr` | `{url, sizeMm, grey}`: a QR code at the heading of every document of the edition, on the line of its heading, flush with the right edge of the text block (the framed number stands at the left edge), 8 mm by default, grey 100 of 255 (the CM volumes use 7 mm and 150, `print.draft.qr` in CM-hub). It takes no space of its own: the heading line is short, and the gap below the heading is larger than the code is high. `url` is the address template, see "Address template" below. Version 4, error correction level L, drawn as about 200 vector rectangles; the encoder is `qrcode-generator` (MIT), wrapped in `src/app/print/qr-code.ts`. The report of the PDF counts the codes drawn (`qrCodes`), the documents without a code (`qrSkipped`) and names them (`qrSkippedDocuments`). | same block "QR code of each document" |
| `pdfChapterQr` | `{url, sizeMm, grey}`: a QR code at the heading of every chapter (one manuscript) of the edition, flush with the right edge of the text block, level with the first line of the chapter heading (number and place). `sizeMm` and `grey` default to the values of `pdfDocumentQr`, so both kinds of code look alike (else 8 mm and 100). `url` is an address template, see "Chapter code" below. The lines of the heading block that begin beside the code are set narrower by the side of the code plus 8 pt, so that no text runs under it; the block is more than one code high, so the code ends above the first document's heading and its own code. The report counts the codes drawn (`chapterQrCodes`), the chapters without one (`chapterQrSkipped`) and names them (`chapterQrSkippedChapters`). | same block "QR code of each chapter" and `drawChapterBlock` |
| `pdfMetadata` | Properties of the PDF file: `title`, `author`, `subject`, `keywords`, `creator`, `language` (BCP 47, `de-DE`). Shown by every PDF reader and read by library catalogues. | same file, block "PDF properties" |

### Address template

`pdfDocumentQr.url` is the text a code holds. Placeholders are filled in per document, each value escaped for a URL (`encodeURIComponent`):

| Placeholder | Filled with | Document without it |
|---|---|---|
| `{uuid}` | the document's id in the workspace (`id` of its `meta.json`) | no code, counted as skipped |
| `{id}` | the document ID (`dokumenten_id`, trimmed) | an empty value is filled in; the code is drawn |
| `{field:<name>}` | the value of the field `<name>` of the document (a custom field: the key in `additionalData` of its `meta.json`, `custom` after an import; a standard field such as `gattung1` works too). The name runs to the closing brace, may hold spaces and is matched exactly (case-sensitive). | no code, counted as skipped |

Example: `https://w3id.org/cm/{field:short_code}` with a document whose `additionalData` holds `{"short_code": "a430f7ade696"}` draws a code that holds
`https://w3id.org/cm/a430f7ade696`. The engine knows nothing about what the address means (no UUID scheme, no w3id): the template and the field name are
settings of the job, the value is data of the document. The same placeholder can occur several times in one template.

A document whose field is missing, empty or blank draws no code. The report of the PDF (`<volume>.report.json`) holds `qrCodes` (codes drawn),
`qrSkipped` (documents without a code) and `qrSkippedDocuments` (their document IDs, or the workspace id if a document has no ID, in print order);
`qrCodes + qrSkipped` is the number of documents of the edition. Two documents with the same value both get their code (the address is then
ambiguous, which the target has to resolve; the engine does not check it).

### Chapter code

`pdfChapterQr.url` is a template with the same placeholders as above (`{uuid}`, `{id}`, `{field:<name>}`). A chapter has no value of its own, so the engine fills the
template from the documents of the chapter (`chapterQrAddress` in `src/app/print/qr-code.ts`): the first document, in print order, for which every placeholder has a value gives the address.
The documents of one manuscript are expected to carry the same value in a custom field (CM-hub writes `source_slug`, the slug of the manuscript in the dataset, so the template is
`https://w3id.org/cm/s/{field:source_slug}`); a document that lacks the field does not cost the chapter its code. Only `{field:<name>}` makes sense in a chapter template, as `{uuid}` and `{id}`
would give the address of the first document.

- Several manuscripts in one chapter (`pdfChapterGroupField`): one code, from the first document that has a value (the first manuscript). A chapter code for each manuscript of the group is not drawn.
- A chapter that is a play (`pdfUnitsInChapter`) gets no code and is not counted as skipped: it is not a manuscript.
- A chapter none of whose documents has a value gets no code and is counted (`chapterQrSkipped`, names in `chapterQrSkippedChapters`: the siglum of its first manuscript).
- The code is drawn where the chapter heading of the edition begins (not in the apparatus, the descriptions or the notation parts, which repeat the heading in smaller type), and only with several documents and `pdfChapterHeadings` not set to false (the heading is shown).
- The report keeps the counts apart: `qrCodes` counts documents only; `chapterQrCodes` counts chapters.

Checked on 2026-12-09 on two real parts (CM-hub `scripts/print_teilbaende.py`, internal export of 2026-11-03, 8 mm, grey 160 for both kinds of code): part IV-1 (chapters
Palermo, `Ma_289`, and Catania, `Ma_19421`) and part III-4.3 (Benevent, `Ben_34`, and Arezzo, `RoV_52`). The first page of each chapter was rendered at 600 dpi and read with an
OpenCV decoder: every chapter code decodes to `https://w3id.org/cm/s/<slug>`, measures 7.96 mm like the document codes and stands flush with them at the right edge of the
text block. Distances on the pages (PDF points, 1 pt = 0.35 mm): the chapter code is 19 pt from the nearest heading text (in IV-1 and III-4.3 the nearest word is the heading
of the chapter or the page number of the running head) and 74.5 pt (26 mm) from the code of the first document, which stands at the heading line of that document. A
test with a chapter title of two lines shows the narrowing: the title wraps 19 pt before the code instead of running under it.

Not covered, state 2026-12-09:

- **QR code per source in the descriptions and the apparatus**: only the chapter heading of the edition carries it.
- **A link as text** under the documents was built and removed on 2026-12-09 (decision of the editorial board: no visible link).
- **Tagged PDF** (reading order, alternative texts for accessibility): jsPDF, the library that draws the pages, writes no structure tree. A tagged file needs another
  writer or a post-processing step; open, decider: project direction.
- **Crop marks and bleed** are not produced on purpose: nothing runs to the page edge (`docs/PRINT-VOLUMES.md` in CM-hub, section "Print-ready file").
