# Monodi-Zero: features

**What this is for.** The full description of Monodi-Zero (the app in `apps/monodi`, published at https://monodi.app; before
2026-10-28 the standalone repository `monodi-light`): what users can do with it, how their data is stored, and how
developers build and package it. The short overview is [README.md](../README.md). **Who it is for.** Users (musicologists
who transcribe and analyse chant) and developers. **Where to start.** Users: "What users can do with it", then "Getting
started"; developers: "For developers". **State.** 2026-11-02 for the feature list; the developer section carries its own
dated notes (state 2026-11-05).

**Terms.** *IIIF* (International Image Interoperability Framework): a web standard for serving manuscript images, described by a
JSON *manifest*. *MEI* (Music Encoding Initiative): an XML format for music notation. *Siglum* (plural *sigla*): the short code
of a source, such as `Aa 13`. *Source*: one manuscript; *document*: one transcribed chant in a source. *Neume*: a sign for one
or several notes. *Apparatus*: the critical notes under an edition that record variant readings. *Witness*: a source that
transmits a chant. *Synopsis*: parallel transcriptions shown side by side. *Levenshtein tolerance*: the number of single-character
edits still counted as a match. *monodi+* and *OMMR4all*: other tools whose exports can be imported (see "Related projects").

<!-- Full description of Monodi-Zero for its users and developers. The short overview is README.md. State 2026-11-15. -->
<img width="1440" height="530" alt="grafik" src="https://github.com/user-attachments/assets/4e8d914a-9c46-48de-8f3d-a93c44f88f03" />

**A local-first digital workbench for the transcription, edition, and analysis of medieval monophonic chant.**

Monodi-Zero is a web application for musicologists working with plainchant and other monophonic repertoires in neume and square notation. It combines a keyboard-driven notation editor, IIIF manuscript integration, a critical apparatus, corpus-wide search, and quantitative melodic analysis in a single tool — with all data remaining on the user's own machine.

It is designed for individual scholars and small research groups who need scholarly rigour (variant readings, witness sigla, publication-ready output) without the overhead of institutional server infrastructure.

**Because the browser owns the storage, the workspace must be backed up regularly: clearing the browser's site data deletes it.**

---

## What users can do with it

### Transcribe
- A **keyboard-first notation editor**: syllables, pitches, clefs, and neume shapes (punctum, liquescent, oriscus, quilisma) are entered without touching the mouse, enabling fast and accurate transcription of complete manuscripts.
- The music–text bond is preserved structurally: every note belongs to a syllable, every syllable to a line, folio, and structural section of the chant.
- Chants can be organized into **named sections with up to three nesting levels** (e.g. antiphon/verse, double strophes and versicles of sequences), with level labels configurable per liturgical genre.
- **Paratexts** (rubrics, incipit references, performance instructions) are transcribed alongside the music.
- Full undo/redo history protects the work during editing.

### Work with the manuscript image
- Integrated **IIIF viewer**: display any manuscript served via the International Image Interoperability Framework side-by-side with the transcription.
- Draw zones on the manuscript image and **link them line-by-line to the transcription** — clicking a zone scrolls the edition to the corresponding line, and vice versa.
- Folio changes in the transcription automatically load the correct manuscript page.

### Build a critical apparatus
- Comments are anchored to **precise note ranges**, selected in a guided two-step process, and displayed as colour-coded brackets beneath the staff.
- Variant readings are modelled as a **recursive comment tree**: grid nodes align parallel witnesses (rows) against melodic segments (columns), and each cell may contain text, alternate notation, or further nested comparisons.
- The apparatus is rendered into the PDF export in the manner of a printed critical edition.

### Search and analyse the corpus
- **Four search modes**: full text (phrase / all words / any word / fuzzy, with medieval spelling tolerance such as *u/v* and *i/j*), source metadata, document metadata, and **melody search** by pitch, interval, or contour with adjustable Levenshtein tolerance.
- **Synoptic comparison**: view any set of parallel transcriptions aligned side-by-side — by melody, by text, by structure, or sequentially — with an optional consensus text row, and export the synopsis as a fully vector PDF with witness table, running heads, and page numbers.
- **Melodic formula analysis**: discover recurring melodic patterns across a chosen subcorpus, grouped by pitch, interval, or contour, with duplicate-witness detection, a timeline overview of formula density per chant, and citable permalinks for every pattern.
- **Notation statistics**: a pattern-by-source matrix showing how frequently each neume pattern (and each ornamental variant) occurs in each manuscript — scribal habits at a glance, with every count traceable to its exact position in the edition.
- **Selection on every list**: *Select all* (every hit, not only the visible page), *Invert*, *Only these hits* and *Clear* on quick, source, document and melody results and on the manuscript list of the statistics; a source checkbox selects all its documents; the selection is kept while moving between pages; the quick and the melody search can be limited to it; melody search can find the notes of a pitch pattern **in order within a window** (not adjacent), as ChantDigger does.
- **Analysis page** (`#/analysis`; one menu entry *Analysis* with two tabs, *Corpus analyses* and *Notation statistics* at `#/stats`): choose a corpus (selection, hits, sources, everything), tick the methods to run and run them in a background worker. Twelve methods: overview, tonal profile with mode estimate, variants of one chant, n-gram frequencies, keyness (log-likelihood), collocations, distance between sources (Burrows' Delta, dendrogram, map), and the ChantDigger methods of Max Haas (segments cut by syllable, neume, word or groups of n notes, with four similarity criteria; bridges; models; equal-length chants; axis). Results are drawn with the notes as notation (fixed G clef for pitches), black-and-white charts (colour only to tell groups apart; groups as panels or side by side) that download as PDF (vector), PNG (transparent, 300 dpi) or SVG, a method line under every result (name, version, link to the software) with a popup of the exact algorithm, formulas and references (copy as text, LaTeX or BibTeX), every table as copyable LaTeX (booktabs) beside the CSV, an *Overview* that makes Figure 1 (four histograms per group, a caption) and Table 1 for a publication, filters on every table, and a click on notes searches the pattern in the corpus. *Leave out* removes noise: rules leave chants out by any field (for example text incipit contains "kyrie"), stop words leave frequent words out of word counts; both are saved with the analysis and covered by the fingerprint. Pattern length is a range (n from … to …), optionally only inside one syllable, neume or word. A corpus card lists and searches the documents of the analysis for a melodic pattern (pitch, interval, contour; with differences or inside a window).
- **Saved, cached analyses**: every analysis is saved with its corpus, methods, parameters and results; reopening computes nothing. Each result carries a fingerprint of the documents it was computed from (melody, text and metadata digests), so a comment edit changes nothing, a changed melody invalidates the methods that read it, and a check for changes marks stale results. Export and import as `.monodi-analysis.json`; included in the workspace backup. Design: [ANALYSIS-WORKBENCH.md](ANALYSIS-WORKBENCH.md).

### Publish and export
- **PDF**: publication-quality vector output of single documents (with apparatus) and of synoptic comparisons. Layout, typography, margins, and bracket geometry are fully configurable.
- **MEI**: export to Music Encoding Initiative XML with configurable tag mappings for interoperability with tools such as Verovio and with computational corpus research.
- **HTML edition**: generate, in the browser and in seconds, one ZIP in the layout of the Corpus Monodicum dataset — static pages for sources, parts and chants with the notation as a picture, MEI files, CSV tables, filters, a Volpiano search page and RDF (Turtle, JSON-LD); see `DATASET-EDITION.md`. It replaces the earlier Handlebars generator and its template settings (removed in the state of 2026-12-15).
- **ZIP / JSON**: complete workspace backups and corpus archives compatible with monodi+ and OMMR4all exports. A source's `meta.json` in a ZIP may also carry its notation documentation (`equivalents`, `annotationRegions`, `annotationItems`); the import merges these lists into the source and deletes nothing.

---

## Data stays with the user

Monodi-Zero is **local-first**: there is no server, no account, and no transmission of research data. Everything — sources, transcriptions, apparatus, settings — is stored in the user's browser on the user's own computer.

- **Backups**: the complete workspace can be exported as a single JSON file at any time (Settings → Workspace), or a **GitHub repository** can be connected for versioned backup and team synchronisation.
- **Collaboration**: a shared GitHub repository lets a research group or seminar work on a common corpus; each chant is stored as its own file, so contributors rarely conflict.
- **Portability**: workspaces move between machines via the export/import functions; existing corpora can be brought in from monodi+ or OMMR4all ZIP exports, including very large collections (hundreds of sources).
- **Import / Export page**: one page with the strip of the workspace (counts, state of the backup), the tabs *Import* and *Export* with the actions as cards in sections by purpose (what each format keeps is written on its card), and a list "Which one do I need?"; the tab is kept in the address (`?tab=export`). The cards and their order are in `src/app/import-export/import-export-actions.ts`.
- **Import from Repository**: transcriptions of the Corpus Monodicum and the catalogue records of the Cantus Corpus (with melodies, or as chants to transcribe) can be loaded from a public GitHub repository, after filtering by source, century, genre and more, with the size shown before anything is downloaded; every file is checked against a checksum, and an import can be updated or removed again. See [IMPORT-FROM-REPOSITORY.md](IMPORT-FROM-REPOSITORY.md).
- **Merge workspace backups**: the workspace backups of several people (for example the participants of a seminar who each transcribed some chants of one manuscript) become one workspace. Chants changed in one backup are taken from it; chants changed differently in several backups are shown with their notation side by side for a choice, or kept as separate chants to compare in the synopsis. An optional original (the workspace handed out) limits the comparison to real changes. See [MERGE-WORKSPACES.md](MERGE-WORKSPACES.md).

**Because the browser owns the storage, the workspace must be backed up regularly: clearing the browser's site data deletes it.**

---

## Getting started

1. Open the application in an up-to-date browser (Chrome, Firefox, Edge, or Safari).
2. Create a **Source** for the manuscript (siglum, provenance, library, shelfmark …), then a **Document** for the first chant.
3. Open the document, place a clef (<kbd>c</kbd>), type the text syllable by syllable, and add notes with the arrow keys and <kbd>Space</kbd>.
4. Optionally paste the manuscript's IIIF manifest into the source to see the original beside the transcription.

The complete **user manual** is built into the application (*Manual* in the navigation bar), including a keyboard-shortcut reference, an interactive apparatus tutorial, and step-by-step guides for common research workflows — from importing an existing corpus to running a formula analysis and exporting a synopsis for publication.

---

## For developers

Monodi-Zero is an Angular application with browser-side persistence via IndexedDB. There is no backend. The Angular version is the one in `package.json` (state 2026-11-05: `@angular/core` ^21.2.23; an earlier version of this document named Angular 18). The commands below run in `apps/monodi`.

```bash
npm ci                 # install dependencies
npx ng serve           # development server at http://localhost:4200
npx ng build --configuration production
npx ng test --watch=false --browsers=ChromeHeadless   # unit tests
```

### Desktop app (Electron)

The same web build is also packaged as a cross-platform desktop app:

```bash
npm run electron:start   # build and launch the desktop shell locally
npm run pack             # unpacked build for the current platform (fast, no installers)
npm run dist:electron    # full installers (dmg / nsis / AppImage) via electron-builder
```

> **Node 22 required for packaging.** `electron-builder` depends on an ESM-only
> module that only loads under Node ≥ 22 (or ≥ 20.19). The packaging scripts
> refuse to run on older Node with a clear message — use `nvm use 22` first.
> The web build and the test suite are unaffected and run on Node 20.

Continuous integration builds and tests every push (in the monorepo: `.github/workflows/ci.yml` at the repository root). The desktop-release workflow (`electron.yml` in the former standalone repository) must run its build job on **Node 22**. Release conventions, versioning, and the data-migration policy were documented in `RELEASING.md` of the former standalone repository. State 2026-11-05: neither `RELEASING.md` nor an Electron workflow file was found in the monorepo.

Issues and contributions go to the GitHub repository [timeipert/monodi](https://github.com/timeipert/monodi) (formerly `timeipert/mz`, which GitHub redirects there; code changes are made in the monorepo `monodi-platform`, folder `apps/monodi`, see [CLAUDE.md](../CLAUDE.md)).

---


## Related projects

Monodi-Zero is conceptually related to the **mono:di** editor developed for the *Corpus Monodicum* project (a research project on medieval monophonic chant) and interoperates with data exported from **monodi+** and from the optical music recognition framework **OMMR4all**. It builds on open standards: [IIIF](https://iiif.io/) for manuscript images and [MEI](https://music-encoding.org/) for encoded notation.
