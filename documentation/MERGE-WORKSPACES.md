# Merge workspace backups

State: 2026-12-03 (branch `monodi/feat/merge-workspaces` of the monorepo `timeipert/monodi-platform`).

**What it is for.** Several people work on one corpus in workspaces of their own and combine their work afterwards.
The typical case is a seminar: every participant transcribes one or a few chants (documents) of the same manuscript
(source) in Monodi-Zero, exports a **workspace backup** (a `.monodijson` file with every source, document,
transcription and the settings), and the teacher merges all backups into one workspace.

**Who it is for.** People who lead such shared work (users), and maintainers of `apps/monodi`.

**Where to start.** In the app: *Import / Export → Combine the work of several people → Merge workspace backups*.
In the code: `src/app/workspace-merge/workspace-merge.ts` (comparison and merge, no browser storage) and
`src/app/workspace-merge/workspace-merge.component.*` (the dialog).

## Terms

| Term | Meaning |
|---|---|
| Workspace | Everything Monodi-Zero keeps in the browser: sources, documents, transcriptions, settings, saved analyses. |
| Workspace backup | The export of a workspace as one `.monodijson` file (*Import / Export → Workspace backup*). |
| Source | A manuscript; identified by its id and its siglum (`quellensigle`, the short name of the manuscript). |
| Document, chant | One chant of a source with its metadata (`dokumenten_id` is the document number) and its transcription. |
| Input | One backup taking part in a merge, or the workspace open in the browser. |
| Original | Optional: the input handed out before the work started. |
| Variant | One distinct content of a chant (metadata and transcription) across the inputs; identical copies share a variant. |
| Conflict | A chant with two or more changed variants. |
| Synopsis | The synoptic comparison of the Search page: several chants aligned line by line. |

## How it works

1. **Files.** Add the backups (several at once), and optionally the workspace open in the browser. Mark the original
   if it is at hand.
2. **Compare.** `planMerge` groups what belongs together:
   - sources with the same id, or with the same siglum (ignoring case and surrounding spaces) in different inputs, are
     one source; chants of the other inputs are moved into it;
   - chants with the same id are one chant; chants with different ids but the same source and document number in
     different inputs are joined as well (marked "same number" in the dialog). Two chants with one number inside the
     same input stay apart.

   Each chant then gets a status:

   | Status | With an original | Without an original |
   |---|---|---|
   | identical / unchanged | every input holds the original's version | every input holds the same version |
   | changed or added in one backup | one input changed it (or added it): taken from there | – |
   | only in one backup | – | the chant exists in one input only: taken |
   | conflict | two or more inputs changed it differently | the inputs hold different versions |

   For a conflict a version is **proposed**: without an original, if all inputs but one agree and that one differs,
   the one that differs (it is most likely the edited copy); otherwise the version with the most notes, then syllables.
   When the versions have the same number of notes and syllables, the dialog says so. Sources whose description
   differs are handled the same way (choice of one version; no keep-all).
3. **Review.** The dialog lists conflicts, all changes, or all chants. For each conflict: who holds which version,
   syllables and notes, the first words, the fields that differ (`kommentar`, `custom.<key>`, `notation`, …), and
   on request the **notation of every version side by side** (drawn with the PDF layout by `renderChantSvg`, see
   [CHANT-SVG.md](CHANT-SVG.md), shown as pictures). Choices: one version, or **keep all changed versions** as chants
   of their own. Buttons set all conflicts to the proposals or to keep-all at once.
4. **Output.** *Save merged file* writes a workspace backup (the same format as *Workspace backup*). *Open in this
   browser* replaces the workspace in the browser (after a confirmation) with the same code as restoring a backup
   (`src/app/workspace-restore.ts`).

**Kept versions and the synopsis.** A chant kept with all versions becomes one document per changed version. Every
one of them carries the custom fields `merge_from` (names of the inputs holding that version) and `merge_group` (id of
the chant the versions belong to); all but the first get the input's name after the document number
(`12 [anna]`). After *Open in this browser* the dialog links each such chant to the synopsis
(`#/search?compare=<ids>&synopsis=true`); the synopsis labels each row with the siglum and the `merge_from` value.
After comparing, the versions not wanted are deleted and the number of the kept one is corrected by hand.

**Settings and analyses.** The merged workspace takes the settings of the original, or else of the first input; the
dialog names the inputs whose settings differ. Saved analyses of all inputs are kept once each (same id or same
content).

## Limits (state 2026-12-03)

1. A chant deleted by a participant is not deleted in the merge: with an original, the original's version is kept;
   without one, the copies of the other inputs are kept.
2. Changes are compared per chant, not per syllable: two participants who changed different lines of the same chant
   are a conflict, and one version (or both) must be chosen; there is no automatic combination inside a chant.
3. Sources are chosen as a whole record (including annotations of the Neume Viewer); field-wise merging of a source
   is open.
4. Data outside the backup format (GitHub sync settings, the push cache, strip images) is not part of a merge.
5. *Save merged file* was checked by its unit tests and shares the code of *Workspace backup*; the file dialog of the
   browser itself was not exercised in the browser check of 2026-12-03.

## Checks

- Unit tests: `src/app/workspace-merge/workspace-merge.spec.ts` (grouping, statuses, proposals, keep-all, siglum
  matching, settings, analyses); run with
  `npx ng test --watch=false --browsers=ChromeHeadless --include src/app/workspace-merge`.
- Browser check of 2026-12-03 (dev server): three backups (original, two participants; one chant changed by both, one
  by one, one chant added) gave 1 conflict, 2 changes, 1 identical chant; notation previews drawn; keep-all and
  *Open in this browser* produced 5 chants; the synopsis link opened both versions labelled with their backup.
