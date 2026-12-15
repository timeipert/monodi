/**
 * The text files of the dataset root: README.md, docs/STRUCTURE.md, docs/CONTRIBUTORS.md, LICENSE.txt, CITATION.cff.
 *
 * What it is for: port of `readme_md`, `structure_md`, `citation_cff` and `_license_text` of `src/cmhub/dataset.py` (repository CM-hub), so that the
 * dataset written in the browser explains itself like the one written by CM-hub. The README names only the files that were written (`present`).
 * Differences to CM-hub, state 2026-12-15: the credits sheet (`config/credits.csv`) is not bundled, so CONTRIBUTORS.md lists the project team without the
 * "credits by source" tables; the RDF files are an addition that the CM-hub dataset does not have yet.
 */
import type { MetadataMapping } from '@monodi/core/mei';
import { LAYOUT } from './dataset-layout.generated';

/** The files that only this generator writes (not yet in the `dataset:` block of the specification). */
export const EXTRA_LAYOUT = [
  { id: 'ds.rdf_turtle', path: 'rdf/dataset.ttl', level: 2, required: false, lossless: false, description: 'The dataset, its sources and its chants as linked data in Turtle (schema.org, Dublin Core terms, DCAT; relative IRIs, no persistent-identifier service)' },
  { id: 'ds.rdf_jsonld', path: 'rdf/dataset.jsonld', level: 2, required: false, lossless: false, description: 'The same statements as JSON-LD with an inline context (no remote context file)' },
];

export interface Project {
  seriesTitle: string; publisher: string; funderName: string; licenseUri: string; licenseLabel: string;
}

export function structureMd(level: number): string {
  const rows = ['| Path | Required | Lossless | Purpose |', '|---|---|---|---|'];
  for (const f of [...LAYOUT, ...EXTRA_LAYOUT]) if (f.level <= level) rows.push(`| \`${f.path}\` | ${f.required ? 'yes' : 'no'} | ${f.lossless ? 'yes' : 'no'} | ${f.description} |`);
  return ['# Structure of this dataset', '',
    'This file explains every file and folder of the dataset. It is generated from the `dataset:` block of '
    + '`docs/mapping/metadata-mapping.yml` of the repository CM-hub (layout version 1).', '',
    '`{source_id}` is the siglum of a source (the short name of a manuscript, for example `Ex 1`) with spaces replaced by `_` '
    + '(`Ex_1`); letters with accents and umlauts are kept (`Mü 5539` becomes `Mü_5539`). `{document_id}` is the ID of a chant '
    + 'in the same form. Names with a trailing `-2`, `-3` mark IDs that were otherwise identical.', '',
    'The table lists every file and folder that this dataset can contain. A file marked `no` under Required is written only if '
    + 'its data exist (for example a source without a notation documentation has no `notation/` folder).', '',
    ...rows, '',
    'Lossless files (`*.meta.json`, `*.notes.json`) hold the data exactly as Monodi stores it. '
    + 'The MEI files are views of the same data in a standard format.', '',
    'Check integrity with `sha256sum -c checksums.sha256` (run it inside this folder).', ''].join('\n');
}

export function licenseText(p: Project): string {
  if (!p.licenseUri) return 'DRAFT: no licence is set for this dataset. It is not for publication.\n';
  return [`Licence: ${p.licenseLabel || p.licenseUri}`, p.licenseUri, '',
    `Attribution: when you use this dataset, name the ${p.seriesTitle} and the people listed in docs/CONTRIBUTORS.md and cite it as in CITATION.cff.`,
    'The licence covers the data created by the project. It does not cover images of manuscripts: the IIIF links point to images of the libraries.', ''].join('\n');
}

export function citationCff(m: MetadataMapping, version: string, date: string): string {
  const skipOnly = new Set(['assistance', 'project-management']);
  const authors = m.people.filter(p => !p.roles.every(r => skipOnly.has(r)));
  const out = ['cff-version: 1.2.0', 'message: "If you use this dataset, please cite it as below."', `title: "${m.project.seriesTitle || 'Dataset'}"`,
    `version: "${version}"`, `date-released: "${date}"`, 'authors:'];
  for (const p of authors) {
    const parts = p.display.trim().split(/\s+/);
    const family = parts.length > 1 ? parts.pop()! : parts[0];
    out.push(`  - family-names: "${family}"`, `    given-names: "${parts.join(' ')}"`);
    if (p.orcid) out.push(`    orcid: "https://orcid.org/${p.orcid}"`);
  }
  if (m.project.licenseUri) out.push(`license-url: "${m.project.licenseUri}"`);
  return out.join('\n') + '\n';
}

export function contributorsMd(m: MetadataMapping, version: string): string {
  const role = (id: string) => m.roles.find(r => r.id === id)?.labelEn ?? id;
  const rows = [...m.people].sort((a, b) => (a.sort || a.display).localeCompare(b.sort || b.display))
    .map(p => `| ${p.display} | ${p.roles.map(role).join(', ')} | ${[p.orcid && `ORCID ${p.orcid}`, p.gnd && `GND ${p.gnd}`].filter(Boolean).join(', ')} |`);
  return ['# Contributors', '',
    `Dataset version \`${version}\`. This file names the project team of the ${m.project.seriesTitle}. It is generated from the list of persons and roles that is part of `
    + 'Monodi-Zero (the shared metadata mapping of the repository CM-hub).', '',
    'The credits by source (which person is credited for which manuscript) come from a credits sheet that this generator does not have; CM-hub writes them into its dataset.', '',
    '## Project team', '', '| Person | Roles | Identifiers |', '|---|---|---|', ...rows, ''].join('\n');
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
    '- **Contributors**: the project team, with roles.', '',
    'The edition is made with Monodi, the project\'s editing software. Everything that Monodi stores is kept here unchanged in JSON files (*lossless*). The same data also exist in standard formats for tools that do not know Monodi:', '');
  if (has('ds.site_index')) lines.push('- **Static pages** (`index.html`): a page for every source (its metadata as a table, its description, its chants) and for every chant (its metadata, then its notation as an SVG picture), all linked, without script; open `index.html` in a browser.');
  if (has('ds.document_mei')) lines.push('- **MEI** (Music Encoding Initiative, the standard for encoding music notation, here with its neumes module): one file per chant, containing the metadata header and the transcribed music.');
  if (has('ds.rdf_turtle')) lines.push('- **RDF** (Resource Description Framework, the web standard for linked data): `rdf/dataset.ttl` (Turtle) and `rdf/dataset.jsonld` (JSON-LD) state the dataset, its sources and its chants as linked data. The identifiers are relative IRIs (addresses) that resolve inside the dataset folder; a chant also names its address on corpus-monodicum.de with `schema:sameAs`. The terms with the prefix `ds:` are defined at the end of the Turtle file.');
  lines.push('', 'In this text, a *source* is a manuscript, identified by its *siglum* (short name, for example `Ex 1`), a *document* (or *chant*) is one chant as transcribed from a source, and a *neume* is a note sign of medieval chant notation. Monophonic means one melodic line without accompaniment. The version of the dataset is in `dataset.json` and `CITATION.cff`.', '',
    '## Where to start', '');
  if (has('ds.site_index')) lines.push('- `index.html` (open it in a browser) links every source, chant and file: the pages are a static walk through the dataset.');
  lines.push('- `docs/STRUCTURE.md` explains every file and folder.',
    '- `sources/index.csv` lists all sources with their main metadata; open it in a spreadsheet program to browse.');
  if (has('ds.volpiano_csv')) lines.push('- `sources/volpiano.csv` gives every chant with its sung text and its melody as Volpiano (the letter notation of the Cantus Database) and as the pitch letters alone, for melodic searches; `site/volpiano.html` shows the same in the browser.');
  lines.push('- `sources/<source>/<source>.meta.json` holds the metadata of one manuscript.',
    '- `sources/<source>/documents/<document>/` holds one chant: `<document>.mei` (MEI, if present), and the complete Monodi data in `<document>.meta.json` (metadata) and `<document>.notes.json` (music text, comments, readings).',
    '- `docs/CONTRIBUTORS.md` names the project team.',
    '- `dataset.json` records version, time, tool versions, counts and anything that could not be generated.', '',
    '`<source>` is the siglum with spaces replaced by `_` (`Ex 1` becomes `Ex_1`); accents and umlauts are kept (`Mü_5539`). `.mei` files are XML.', '');
  if (r.notGenerated.length) lines.push('Not generated:', '', ...r.notGenerated.map(n => `- \`${n.id}\`: ${n.reason}`), '');
  return lines.join('\n');
}
