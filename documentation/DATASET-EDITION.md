# Dataset edition (HTML edition as a dataset folder)

State: 2026-12-15 (baseline: Monodi-Zero 0.9.1; merged into `main` with pull requests 107 and 108, the project-neutral output is in review).

**What it is for.** The "HTML edition" export of Monodi-Zero builds, in the browser and without a server, one ZIP file
with a dataset folder: static pages (design and folders as in the dataset writer of the Corpus Monodicum project, the
Python tool in the repository `CM-hub`), MEI files, CSV tables, and the same data as RDF (Resource Description Framework,
a graph format; here Turtle and JSON-LD). The output belongs to the workspace and its publication settings: it names no
project, publisher or website of its own, and links to no external edition.

**Who it is for.** Editors who want to publish or share a workspace as a browsable dataset, and maintainers of
`apps/monodi` and of the dataset builder in CM-hub.

**Where to start.** Sources overview → export dialog → "HTML edition". The code is in
`src/app/dataset-edition/`; the entry point is `buildEdition()` in `build.ts`.

## What the ZIP contains

Paths are relative to the single top folder of the ZIP (`<series title>-<date>/`, or `monodi-dataset-<date>/` when the publication settings have no series title).

| Path | Content |
|---|---|
| `index.html`, `site/by-*.html`, `site/volpiano.html`, `site/site.css`, `site/fonts/` | Index pages (four sort orders and a Volpiano search page), style sheet, fonts |
| `sources/index.csv`, `sources/volpiano.csv` | One row per source / per chant (Volpiano is a text code for neume pitches) |
| `sources/<id>/index.html`, `description.md`, `iiif.json` | Source page, description, image links |
| `sources/<id>/documents/<chant>/` | `index.html` (page), `<chant>.svg` (picture), `<chant>.mei` (MEI, the Music Encoding Initiative format), `<chant>.meta.json`, `<chant>.notes.json` |
| `rdf/dataset.ttl`, `rdf/dataset.jsonld` | The same graph in two syntaxes (see below) |
| `docs/` | `STRUCTURE.md`, `CONTRIBUTORS.md`, `mapping/metadata-mapping.json` |
| `README.md`, `CITATION.cff`, `LICENSE.txt`, `dataset.json`, `checksums.sha256` | Dataset-level files; the checksum list (SHA-256) covers every other file |

## How it works (and why it is fast)

- **Pages** are plain strings made by `site-pages.ts`, a line-by-line port of `site.py` in CM-hub. A parity test
  compares them byte by byte with the Python output.
- **Pictures** are drawn by `renderChantSvg` (see `CHANT-SVG.md`) in a pool of Web Workers (`svg.worker.ts`,
  `svg-pool.ts`; size `min(8, cores − 1)`).
- **MEI, Volpiano and pages** are made on the page thread (the MEI emitter needs a DOM).
- **Compression, CRC-32 and SHA-256** run in a small pool of workers (`deflate.worker.ts`, fflate) and the container is
  written by `zip-writer.ts` (own ZIP writer with ZIP64 records, so more than 65,535 files or more than 4 GiB work).
  Chants are processed in a bounded window, so memory stays flat.
- **RDF** (`rdf.ts`) builds one list of triples and writes it as Turtle and as JSON-LD, so both are the same graph.

## RDF

Vocabulary: schema.org (`Dataset`, `Manuscript`, `MusicComposition`, `MediaObject`), Dublin Core terms, DCAT, plus
dataset terms (siglum, library, shelfmark, volpiano, pitches, folio, genre, …) in the namespace
`https://monodi.app/ns/dataset#` (default `DATASET_VOCABULARY` in `rdf.ts`, decided 2026-12-15 by the project owner; the export dialog has a field to choose another one), each defined with a label and a comment at the end
of the Turtle file. IRIs are relative to the file (`../sources/<id>/`), so the graph works wherever the ZIP is unpacked.
The namespace chosen for a run is checked by `normalizeVocabulary()` (an absolute http or https address; a `#` is added when the address ends in neither `#` nor `/`; empty input gives the default), used for the `ds:` prefix in both files, and recorded as `rdf_vocabulary` in `dataset.json`. The dialog remembers the last value in the browser. No w3id or other persistent-identifier-service IRI is minted. 


## Removed with the earlier generator

State 2026-12-15: the Handlebars generator (one reading page per chant, templates in `src/assets/export-templates`), the
settings tab "HTML Edition" (custom CSS, front page, header, footer, metadata choice), the `htmlExport*` settings
fields, `src/app/html-escape.ts` and the `handlebars` dependency. Old settings files that still hold `htmlExport*`
keys keep loading; the keys are ignored.

## Where publisher data comes from

State 2026-12-15: the publisher, address, funder, series title, licence and the list of contributors are those of the
publication settings of the workspace (settings tab "MEI"). There are no defaults of any project: with empty settings the
folder is called `monodi-dataset-<date>`, has status `draft` (no licence), and `docs/CONTRIBUTORS.md` says that no
contributors are set. `docs/mapping/metadata-mapping.json` holds the mapping as used, with the settings of the workspace
instead of the project defaults of the shared specification, and without its list of people.

## What the dataset does not link to

Nothing in the output points to a website of the Corpus Monodicum project or to any other external edition: no
"this chant online" link on chant pages, no addresses of chants in the RDF (`schema:sameAs`), no part pages that
were built from search links of a website, and no rewriting of links in descriptions (links are kept as written).
`docs/STRUCTURE.md` lists only the files this generator writes.

## Differences from the CM-hub dataset

1. No RO-Crate file (`ro-crate-metadata.json`, the only place where the CM dataset uses w3id).
2. No TEI source files (listed as `not_generated` in `dataset.json`); no credits sheet, no people list from a project.
3. Descriptions come from the Markdown field `beschreibung` only; the website HTML of CM-hub is not available. The
   note about links to the website and the "Parts of the book" section (and the part pages) of the CM-hub pages are left out.
4. No notation documentation pages, annotations or IIIF image records.
5. `meta.json` uses the app format (`custom` instead of `additionalData`).
6. RDF exists only here (CM-hub does not write RDF).
7. Status is `candidate` when a licence is set, otherwise `draft`; `dataset.json` states whether the licence is confirmed.

## Measured speed

Development build, 8 cores, 3,000 chants, state 2026-12-15 (production build not measured):

| Options | Time | ZIP size |
|---|---|---|
| all (pictures, MEI, RDF, pages) | 4.6 s | 15.4 MB |
| pages and pictures only | 4.2 s | 10.6 MB |
| pages and RDF only | 1.0 s | 8.2 MB |
| pages and MEI only | 2.1 s | 12.3 MB |
| pages only | 0.9 s | 7.9 MB |

## How it is checked

| Check | Command | Result, 2026-12-15 |
|---|---|---|
| Pages equal the Python pages (apart from the website parts listed above, which the test removes on the Python side) | `CM_HUB=<CM-hub checkout> CM_HUB_PYTHON=<python> node scripts/dataset-edition-parity.mjs` | 10 of 10 identical |
| ZIP container (70,000 files, ZIP64 records); RDF namespace choice (default and custom, Turtle ≡ JSON-LD; needs Python with rdflib, `PYTHON=<interpreter>`) | `npm run test:dataset-edition` | readable by `unzip -t` and Python `zipfile`; both namespaces give isomorphic graphs |
| Generated ZIP (checksums, XML well-formedness, Turtle ≡ JSON-LD, Volpiano vs CM-hub) | run the generator in the app; check the ZIP with a script that reads `checksums.sha256` and parses the files | 0 mismatches, 0 malformed files, graphs isomorphic, 0 Volpiano differences (3,000 chants) |

## Open

| No. | Item | Who decides |
|---|---|---|
| 1 | TEI source files in the browser generator | maintainer of `apps/monodi` with the CM-hub maintainer |
| 2 | Not tested: single files over 4 GiB, cancel button, a Monodi ZIP as input (only the open workspace is read), MEI schema validation, production build timing | maintainer of `apps/monodi` |
