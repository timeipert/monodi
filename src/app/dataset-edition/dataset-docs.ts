/**
 * The text files of the dataset root: README.md, docs/STRUCTURE.md, docs/CONTRIBUTORS.md, LICENSE.txt, CITATION.cff.
 *
 * What it is for: port of `readme_md`, `structure_md`, `citation_cff` and `_license_text` of `src/cmhub/dataset.py` (repository CM-hub), so that the
 * dataset written in the browser explains itself like the one written by CM-hub. The README names only the files that were written (`present`).
 * Differences to CM-hub, state 2026-12-15: nothing is taken from a project's defaults or credits sheet; the publisher data and the contributors come from the
 * publication settings of the workspace; the RDF files are an addition that the CM-hub dataset does not have yet.
 */
import type { PublicationContributor } from '@monodi/core/mei';
import { LAYOUT } from './dataset-layout.generated';

/** The files that only this generator writes (not yet in the `dataset:` block of the specification). */
export const EXTRA_LAYOUT = [
  { id: 'ds.rdf_turtle', path: 'rdf/dataset.ttl', level: 2, required: false, lossless: false, description: 'The dataset, its sources and its chants as linked data in Turtle (schema.org, Dublin Core terms, DCAT; relative IRIs, no persistent-identifier service)' },
  { id: 'ds.mapping_json', path: 'docs/mapping/metadata-mapping.json', level: 1, required: false, lossless: false, description: 'The metadata mapping (Monodi fields to MEI header elements) that was used to write the MEI files' },
  { id: 'ds.rdf_jsonld', path: 'rdf/dataset.jsonld', level: 2, required: false, lossless: false, description: 'The same statements as JSON-LD with an inline context (no remote context file)' },
];

/** Entries of the shared layout that this generator never writes (they exist in the dataset of the Corpus Monodicum project only); STRUCTURE.md leaves them out. */
const NOT_WRITTEN = new Set(['ds.rocrate', 'ds.spec_copy', 'ds.people', 'ds.roles', 'ds.credits', 'ds.source_tei', 'ds.source_mei', 'ds.notation_page', 'ds.part_page',
  'ds.source_notation', 'ds.source_notation_images', 'ds.source_notation_annotations', 'ds.source_notation_html', 'ds.source_notation_assets']);

export interface Project {
  seriesTitle: string; publisher: string; funderName: string; licenseUri: string; licenseLabel: string;
}

export function structureMd(level: number): string {
  const rows = ['| Path | Required | Lossless | Purpose |', '|---|---|---|---|'];
  for (const f of [...LAYOUT, ...EXTRA_LAYOUT]) if (f.level <= level && !NOT_WRITTEN.has(f.id)) rows.push(`| \`${f.path}\` | ${f.required ? 'yes' : 'no'} | ${f.lossless ? 'yes' : 'no'} | ${f.description} |`);
  return ['# Structure of this dataset', '',
    'This file explains every file and folder of the dataset. It is generated from the `dataset:` block of '
    + '`docs/mapping/metadata-mapping.json` (layout version 1).', '',
    '`{source_id}` is the siglum of a source (the short name of a manuscript, for example `Ex 1`) with spaces replaced by `_` '
    + '(`Ex_1`); letters with accents and umlauts are kept (`Mü 5539` becomes `Mü_5539`). `{document_id}` is the ID of a chant '
    + 'in the same form. Names with a trailing `-2`, `-3` mark IDs that were otherwise identical.', '',
    'The table lists every file and folder that this dataset can contain. A file marked `no` under Required is written only if '
    + 'its data exist (for example a chant without notes has no MEI file).', '',
    ...rows, '',
    'Lossless files (`*.meta.json`, `*.notes.json`) hold the data exactly as Monodi stores it. '
    + 'The MEI files are views of the same data in a standard format.', '',
    'Check integrity with `sha256sum -c checksums.sha256` (run it inside this folder).', ''].join('\n');
}

export function licenseText(p: Project): string {
  if (!p.licenseUri) return 'DRAFT: no licence is set for this dataset. It is not for publication.\n';
  return [`Licence: ${p.licenseLabel || p.licenseUri}`, p.licenseUri, '',
    `Attribution: when you use this dataset, name ${p.seriesTitle ? `the ${p.seriesTitle}` : 'it'} and the people listed in docs/CONTRIBUTORS.md and cite it as in CITATION.cff.`,
    'The licence covers the data of the dataset. It does not cover images of manuscripts: the IIIF links point to images of the libraries.', ''].join('\n');
}

/** CITATION.cff (Citation File Format). The authors are the contributors of the publication settings; without any, the publisher or the title stands for them. */
export function citationCff(p: Project, contributors: PublicationContributor[], version: string, date: string, name: string): string {
  const out = ['cff-version: 1.2.0', 'message: "If you use this dataset, please cite it as below."', `title: "${cffText(p.seriesTitle || name)}"`,
    `version: "${version}"`, `date-released: "${date}"`, 'authors:'];
  for (const c of contributors) {
    const parts = c.name.trim().split(/\s+/);
    const family = parts.length > 1 ? parts.pop()! : parts[0];
    out.push(`  - family-names: "${cffText(family)}"`, `    given-names: "${cffText(parts.join(' '))}"`);
    if (c.orcid) out.push(`    orcid: "https://orcid.org/${cffText(c.orcid)}"`);
  }
  if (!contributors.length) out.push(`  - name: "${cffText(p.publisher || p.seriesTitle || name)}"`);
  if (p.licenseUri) out.push(`license-url: "${cffText(p.licenseUri)}"`);
  return out.join('\n') + '\n';
}

function cffText(s: string): string { return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

/** docs/CONTRIBUTORS.md from the contributors of the publication settings (name, role, identifiers). */
export function contributorsMd(contributors: PublicationContributor[], version: string, seriesTitle: string): string {
  const rows = [...contributors].sort((a, b) => a.name.localeCompare(b.name))
    .map(c => `| ${c.name} | ${c.role || ''} | ${[c.orcid && `ORCID ${c.orcid}`, c.gnd && `GND ${c.gnd}`].filter(Boolean).join(', ')} |`);
  return ['# Contributors', '',
    `Dataset version \`${version}\`. This file names the contributors of ${seriesTitle ? `the ${seriesTitle}` : 'this dataset'}, as set in the publication settings of Monodi-Zero.`, '',
    ...(rows.length ? ['| Person | Role | Identifiers |', '|---|---|---|', ...rows, ''] : ['No contributors are set in the publication settings.', ''])].join('\n');
}

export interface ReadmeInput {
  name: string; version: string; present: Set<string>; status: 'draft' | 'candidate' | 'release'; sources: number; documents: number;
  project: Project; notGenerated: { id: string; reason: string }[];
}

/** README.md of the dataset. `present`: layout ids of the files that were written; the text describes only those. */
export function readmeMd(r: ReadmeInput): string {
  const title = r.project.seriesTitle || r.name, has = (id: string) => r.present.has(id);
  const lines = [`# ${title} Dataset`, ''];
  if (r.status === 'draft') lines.push('> **DRAFT: not for publication.** No licence is set for this dataset.', '');
  else if (r.status === 'candidate') lines.push(`> **CANDIDATE: not for publication.** The licence (${r.project.licenseLabel || r.project.licenseUri}) is a working choice that the project has not confirmed.`, '');
  lines.push(`${title} is a digital edition of medieval monophonic chant.` + (r.project.funderName ? ` It is funded by the ${r.project.funderName}.` : ''), '',
    'This dataset is a self-contained copy of the edition data. It contains:', '',
    `- **${r.documents} chants**, each transcribed syllable by syllable and neume by neume from its manuscript, with the text, comments and variant readings, plus the metadata of the chant (genre, feast, folio).`,
    `- **${r.sources} sources**: the manuscripts that transmit the chants, with library, shelfmark, dating, place of origin and links to digital images (IIIF).`,
    '- **Contributors**: the persons named in the publication settings, with roles.', '',
    'The edition is made with Monodi, the project\'s editing software. Everything that Monodi stores is kept here unchanged in JSON files (*lossless*). The same data also exist in standard formats for tools that do not know Monodi:', '');
  if (has('ds.site_index')) lines.push('- **Static pages** (`index.html`): a page for every source (its metadata as a table, its description, its chants) and for every chant (its metadata, then its notation as an SVG picture), all linked, without script; open `index.html` in a browser.');
  if (has('ds.document_mei')) lines.push('- **MEI** (Music Encoding Initiative, the standard for encoding music notation, here with its neumes module): one file per chant, containing the metadata header and the transcribed music.');
  if (has('ds.rdf_turtle')) lines.push('- **RDF** (Resource Description Framework, the web standard for linked data): `rdf/dataset.ttl` (Turtle) and `rdf/dataset.jsonld` (JSON-LD) state the dataset, its sources and its chants as linked data. The identifiers are relative IRIs (addresses) that resolve inside the dataset folder; the dataset states no address outside itself. The terms with the prefix `ds:` are defined at the end of the Turtle file.');
  lines.push('', 'In this text, a *source* is a manuscript, identified by its *siglum* (short name, for example `Ex 1`), a *document* (or *chant*) is one chant as transcribed from a source, and a *neume* is a note sign of medieval chant notation. Monophonic means one melodic line without accompaniment. The version of the dataset is in `dataset.json` and `CITATION.cff`.', '',
    '## Where to start', '');
  if (has('ds.site_index')) lines.push('- `index.html` (open it in a browser) links every source, chant and file: the pages are a static walk through the dataset.');
  lines.push('- `docs/STRUCTURE.md` explains every file and folder.',
    '- `sources/index.csv` lists all sources with their main metadata; open it in a spreadsheet program to browse.');
  if (has('ds.volpiano_csv')) lines.push('- `sources/volpiano.csv` gives every chant with its sung text and its melody as Volpiano (the letter notation of the Cantus Database) and as the pitch letters alone, for melodic searches; `site/volpiano.html` shows the same in the browser.');
  lines.push('- `sources/<source>/<source>.meta.json` holds the metadata of one manuscript.',
    '- `sources/<source>/documents/<document>/` holds one chant: `<document>.mei` (MEI, if present), and the complete Monodi data in `<document>.meta.json` (metadata) and `<document>.notes.json` (music text, comments, readings).',
    '- `docs/CONTRIBUTORS.md` names the contributors.',
    '- `dataset.json` records version, time, tool versions, counts and anything that could not be generated.', '',
    '`<source>` is the siglum with spaces replaced by `_` (`Ex 1` becomes `Ex_1`); accents and umlauts are kept (`Mü_5539`). `.mei` files are XML.', '');
  if (r.notGenerated.length) lines.push('Not generated:', '', ...r.notGenerated.map(n => `- \`${n.id}\`: ${n.reason}`), '');
  return lines.join('\n');
}
