# Units (plays) inside the chapter of their manuscript (`pdfUnitsInChapter`)

**What it is for.** A *unit* is a group of documents that belong together, for example the passages of a liturgical
play (`unit_id` in the documents, field named by `relationFields.unitId`). Without this setting a unit is a chapter of
its own, headed by the unit's id. In the volumes of plays of the Corpus Monodicum the manuscript is the natural group:
several plays stand in one manuscript, and each play groups several documents (items). With `pdfUnitsInChapter` the
print shows these three levels. State: 2026-12-09 (draft).

**Who it is for.** Maintainers of the print export and of the print settings of a volume (CM-hub, `config/cm-volumes.yml`).

## Levels

| Level | Drawn as |
|---|---|
| Manuscript | chapter heading with number, place, shelfmark and siglum, then the data of the source (as before) |
| Play (unit) | bold title, below it one line per datum listed in `pdfUnitFields` (value black; a label, if the entry has one, grey in front) |
| Document of the play | framed number from 1 in each play, then the document's heading and music |

The contents list the manuscript, under it each play (title, grey: the first datum the play has, for example its feast), and the documents as bookmarks under the play.

## Settings (documented at `ProjectSettings` in `src/app/api.service.ts`)

- `pdfUnitsInChapter: true` switches the mode on. Default off.
- `pdfUnitTitleField`: the document field with the title of the unit; the first non-empty value among the unit's
  documents is used, else the unit id.
- `pdfUnitFields`: `[{ key, label? }]`, the data under the title; `label` is optional, without it the value stands alone. Empty values leave the line out.

## Code

- `src/app/print/arrange.ts`: `chapterKeyFn` returns the manuscript key; `arrangeChapter` keeps each unit together (as
  before), restarts the numbers in each unit and reports where a unit begins (`Arranged.units`).
- `src/app/print/chapters.ts`: passes `units` through.
- `src/app/pdf-export.service.ts`: `drawUnitBlock` draws the title and data before the first document of a unit; the
  contents rows are built where the chapters' rows are.

## CM-hub

`src/cmhub/printvolumes.py` (`relations`) writes custom fields into every passage of a play: `unit_id` (the play reference
`Referenz_auf_Spiel`), `Spiel_Titel` (the first `SpielName`; "Spiel ohne Titel (f. …)" where none has one), `Spiel_Folia` (first to last
folio, used in that fallback title) and the composed data `Spiel_Bezeichnung`, `Spiel_Textedition`, `Spiel_Textquelle`, `Spiel_Musikedition`,
`Spiel_Vorheriger_Editor`, built by `play_lines` from the sheet columns listed in `docs/PRINT-VOLUMES.md` (CM-hub). Each piece of information
stands once (an edition named in its place, shared titles, a title equal to the designation in the manuscript and an editor named in an
edition are not repeated). The print job lists the fields in `pdfUnitFields` after the feast (`festtag`); none has a label
(`PLAY_PRINT_FIELDS`). `config/cm-volumes.yml` sets `pdfUnitsInChapter`.

## How it is checked

- `src/app/print/arrange.spec.ts` (plays inside chapters), `npm run test:pdf-batch` (one chapter, a row per play, the
  documents under their plays), `tests/test_printvolumes.py` in CM-hub (folio range of a play).
- Volumes V-1 to V-4 of the Corpus Monodicum: the outline in `CM_V-*.de.report.json` lists chapter, plays and documents
  at depths 1, 2 and 3.

## Open

1. Edition columns in the editor. State 2026-12-09: the editor does not keep the sheet columns listed above, so the internal export lacks
   them. CM-hub takes them from its own metadata export (`scripts/print_teilbaende.py --sheet-export`) for the print. Whether the editor
   should keep them as custom fields (then they would also be in the export) is for the maintainers of the editor to decide. The meaning
   of the columns (which edition, what a place and a title there are) is to be confirmed by the editors of the volumes of plays (`verify`
   in `config/metadata-mapping.yml`, CM-hub).
2. Data of a play beyond what the passages carry. The play records themselves (the ids ending in `S`, such as
   `Pa 1139-53-5S`) are references: no document with that id exists in the internal export of 2026-12-07. Whether the
   editors keep further data per play (genre, occasion, edition, literature) and where, is open. Who decides: the
   editors of the volumes of plays. As soon as such fields exist, list them in `PLAY_PRINT_FIELDS`.
3. Language of the play titles. `SpielName` is English for most plays (a few "English / German"); the German print shows
   it unchanged. A German name per play would need a second field.
4. Whether each play starts on a new page. Not done; plays follow each other in the flow of the chapter.
