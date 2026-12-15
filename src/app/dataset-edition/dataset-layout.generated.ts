// GENERATED from the `dataset:` block of config/metadata-mapping.yml (repository CM-hub, branch dataset/site-design, layout_version 1).
// The list of every file and folder that a dataset can contain; STRUCTURE.md of the dataset is written from it. Do not edit by hand.
export interface LayoutFile { id: string; path: string; level: number; required: boolean; lossless: boolean; description: string }

export const LAYOUT_VERSION = 1;

export const LAYOUT: LayoutFile[] = [
 {
  "id": "ds.readme",
  "path": "README.md",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Entry point: content, structure, how to cite, licence, version"
 },
 {
  "id": "ds.structure",
  "path": "docs/STRUCTURE.md",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Explanation of every file and folder of this structure"
 },
 {
  "id": "ds.contributors",
  "path": "docs/CONTRIBUTORS.md",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Everybody who contributed, with roles, periods and the sources they are credited for"
 },
 {
  "id": "ds.license",
  "path": "LICENSE.txt",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Licence text or reference; without a confirmed licence the dataset is not for publication (rules.licence_gate)"
 },
 {
  "id": "ds.citation",
  "path": "CITATION.cff",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Citation hint in machine-readable form (Citation File Format)"
 },
 {
  "id": "ds.dataset_json",
  "path": "dataset.json",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Version, creation time, tool versions, counts (sources, documents), status, anything not generated"
 },
 {
  "id": "ds.rocrate",
  "path": "ro-crate-metadata.json",
  "level": 3,
  "required": false,
  "lossless": false,
  "description": "RO-Crate (schema.org JSON-LD): describes every file of the dataset in machine-readable form"
 },
 {
  "id": "ds.checksums",
  "path": "checksums.sha256",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "SHA-256 checksum of every file, for integrity checks"
 },
 {
  "id": "ds.spec_copy",
  "path": "docs/mapping/metadata-mapping.yml",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Copy of the specification used, so the dataset stays understandable without access to the repository"
 },
 {
  "id": "ds.people",
  "path": "docs/mapping/people.csv",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Contributing persons, periods and roles (without e-mail addresses)"
 },
 {
  "id": "ds.roles",
  "path": "docs/mapping/roles.csv",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Roles and how they are used in the headers"
 },
 {
  "id": "ds.credits",
  "path": "docs/mapping/credits.csv",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Who is credited for which source and category of chants, with the status of each row"
 },
 {
  "id": "ds.sources_index",
  "path": "sources/index.csv",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "One row per source with the most important metadata, for quick filtering"
 },
 {
  "id": "ds.volpiano_csv",
  "path": "sources/volpiano.csv",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "One row per chant: siglum, document ID, folio, genre, feast, incipit, Cantus ID, the sung text (by syllables and plain), the melody as Volpiano, the pitch letters alone, the path of the chant page"
 },
 {
  "id": "ds.source_dir",
  "path": "sources/{source_id}/",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Folder of one source; name = siglum as slug"
 },
 {
  "id": "ds.source_json",
  "path": "sources/{source_id}/{source_id}.meta.json",
  "level": 1,
  "required": true,
  "lossless": true,
  "description": "All metadata of the source in the Monodi format; the long texts are in the description and notation files"
 },
 {
  "id": "ds.source_tei",
  "path": "sources/{source_id}/{source_id}.tei",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Manuscript description as TEI msDescription, with the people credited for this source"
 },
 {
  "id": "ds.source_mei",
  "path": "sources/{source_id}/{source_id}.source.mei",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Manuscript description as a MEI header file (`meiHead` with the manuscript as `manifestation`, empty `music`), written instead of or next to the TEI file when the option `--source-format mei` or `both` is chosen"
 },
 {
  "id": "ds.site_css",
  "path": "site/site.css",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Style sheet of the static pages (written with the option --site)"
 },
 {
  "id": "ds.site_index",
  "path": "index.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Entry page of the static pages: the sources in a table and links to the documentation files; open it in a browser"
 },
 {
  "id": "ds.site_index_by_library",
  "path": "site/by-library.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "The table of sources of the start page, ordered by library (one page per order: sorting without a script)"
 },
 {
  "id": "ds.site_index_by_date",
  "path": "site/by-date.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "The table of sources of the start page, ordered by date (the century and the part of it, read from the dating text)"
 },
 {
  "id": "ds.site_index_by_chants",
  "path": "site/by-chants.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "The table of sources of the start page, ordered by number of chants"
 },
 {
  "id": "ds.site_volpiano",
  "path": "site/volpiano.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Every chant with its melody as Volpiano and as the pitch letters alone, in one table that the find function of the browser searches (no script)"
 },
 {
  "id": "ds.site_font_regular",
  "path": "site/fonts/CrimsonText-Regular.ttf",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Crimson Text, the font of the notation text in the pictures of the static pages (SIL Open Font Licence)"
 },
 {
  "id": "ds.site_font_italic",
  "path": "site/fonts/CrimsonText-Italic.ttf",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Crimson Text italic, see CrimsonText-Regular.ttf"
 },
 {
  "id": "ds.site_font_bold",
  "path": "site/fonts/CrimsonText-Bold.ttf",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Crimson Text bold, see CrimsonText-Regular.ttf"
 },
 {
  "id": "ds.site_font_licence",
  "path": "site/fonts/OFL-CrimsonText.txt",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Licence text of the font Crimson Text (SIL Open Font Licence 1.1)"
 },
 {
  "id": "ds.source_page",
  "path": "sources/{source_id}/index.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Page of a source: its metadata as a table, its description, its chants in a table and links to its files"
 },
 {
  "id": "ds.notation_page",
  "path": "sources/{source_id}/notation/index.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "The notation documentation of the source inside the static pages: with navigation and style sheet, the table of neume patterns and the manuscript lines"
 },
 {
  "id": "ds.document_page",
  "path": "sources/{source_id}/documents/{document_id}/index.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Page of a chant: its metadata as a table, then its notation as an inline SVG, links to its files and to the neighbouring chants"
 },
 {
  "id": "ds.part_page",
  "path": "sources/{source_id}/contents/{part}/index.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Page of one part of a book, as the content table of the description names it (e.g. f. 1–215v Missale mit Tropen): the chants of the dataset on those folios; {part} is the folio interval with the letter f, e.g. f1-215v"
 },
 {
  "id": "ds.source_description",
  "path": "sources/{source_id}/{source_id}.description.md",
  "level": 2,
  "required": false,
  "lossless": true,
  "description": "Source description as Markdown (the field `beschreibung`)"
 },
 {
  "id": "ds.source_notation",
  "path": "sources/{source_id}/notation/{source_id}.notation.md",
  "level": 2,
  "required": false,
  "lossless": true,
  "description": "Notation documentation as Markdown (the field `notationsdokumentation`); its images are the files next to it. If the annotations file of the source exists, the links to the picture sheets are removed and a line names that file"
 },
 {
  "id": "ds.source_notation_images",
  "path": "sources/{source_id}/notation/{source_id}.images.json",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Provenance of each image of the notation documentation: file, checksum, what it shows, the source with its library and IIIF manifests, and the rights statement of the library"
 },
 {
  "id": "ds.source_notation_annotations",
  "path": "sources/{source_id}/notation/{source_id}.annotations.json",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Transcription equivalents of the manuscript as data, in the format of the tool (`cm-manuscript-export`): the table of neume patterns with their reference numbers, the line regions with polygons on the manuscript pages, the neume signs marked in them with their links to chants, and the IIIF manifest. No images"
 },
 {
  "id": "ds.source_notation_html",
  "path": "sources/{source_id}/notation/{source_id}.notation.html",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "The notation documentation as the HTML page of corpus-monodicum.de (patterns table and manuscript lines). The photos of the manuscript lines are not delivered (unclear image rights): the page shows them from the IIIF server of the library where the page could be determined, and a notice otherwise"
 },
 {
  "id": "ds.source_notation_assets",
  "path": "sources/{source_id}/notation/{asset}",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "Images of the notation documentation that are part of the dataset: `patterns/patterns.svg` (table of the neume patterns, SVG, no photo); the Markdown links point to it. Photos of manuscripts are not part of the dataset"
 },
 {
  "id": "ds.source_iiif",
  "path": "sources/{source_id}/{source_id}.iiif.json",
  "level": 2,
  "required": false,
  "lossless": false,
  "description": "List of the IIIF manifests of the source"
 },
 {
  "id": "ds.document_dir",
  "path": "sources/{source_id}/documents/{document_id}/",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "Folder of one document; name = document ID"
 },
 {
  "id": "ds.document_mei",
  "path": "sources/{source_id}/documents/{document_id}/{document_id}.mei",
  "level": 1,
  "required": true,
  "lossless": false,
  "description": "The chant as MEI, with a metadata header and the people credited for this chant"
 },
 {
  "id": "ds.document_json",
  "path": "sources/{source_id}/documents/{document_id}/{document_id}.meta.json",
  "level": 1,
  "required": true,
  "lossless": true,
  "description": "All metadata of the document in the Monodi format"
 },
 {
  "id": "ds.document_notes",
  "path": "sources/{source_id}/documents/{document_id}/{document_id}.notes.json",
  "level": 1,
  "required": true,
  "lossless": true,
  "description": "Music text, comments and readings in the Monodi format"
 }
];
