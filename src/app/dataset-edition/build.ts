/**
 * The dataset edition: the sources and chants of a Monodi workspace written as the dataset of the Corpus Monodicum (static pages, MEI, CSV, JSON, RDF)
 * in one ZIP file, entirely in the browser.
 *
 * What it is for: replaces the Handlebars "HTML Edition" of earlier versions. The folder layout, the pages, the CSV files and the checks mirror the
 * Python writer of the Corpus Monodicum dataset (`cm dataset package --site` in the repository CM-hub, branch `dataset/site-design`); in addition it writes
 * RDF (`rdf/dataset.ttl`, `rdf/dataset.jsonld`). Who it is for: the sources overview of Monodi-Zero (export dialog) and `scripts/dataset-edition-smoke.mjs`.
 * Where to start: `buildEdition` at the end of this file; `documentation/DATASET-EDITION.md` explains the output and what differs from CM-hub.
 *
 * How it is fast: the chants are drawn as SVG by a pool of Web Workers (one per core) while the page thread writes MEI, Volpiano and pages;
 * the ZIP is compressed on fflate's own worker threads; a bounded window of chants is in flight, so memory stays flat for tens of thousands of chants.
 */
import { defaultMeiProfile, emitMei, METADATA_MAPPING } from '@monodi/core/mei';
import type { MetadataMapping } from '@monodi/core/mei';
import { rootToVolpiano } from '../volpiano/volpiano';
import { DescriptionLinks, descriptionHtml } from './description';
import { citationCff, contributorsMd, EXTRA_LAYOUT, licenseText, readmeMd, structureMd } from './dataset-docs';
import { LAYOUT } from './dataset-layout.generated';
import {
  CHANT_EXTRA_ORDER, chantExtra, chantRows, chantSummary, chantText, clean, csv, dateSortKey, INDEX_COLUMNS, joinNonEmpty, Meta, pitchLetters, sourceField,
  sourceRows, uniqueNames, VOLPIANO_COLUMNS, volpianoRow, Melody
} from './dataset-data';
import { buildRdf, normalizeVocabulary, RdfChant, RdfSource, toJsonLd, toTurtle } from './rdf';
import { ChantEntry, FONT_FILES, FONT_LICENCE, chantPage, css, folioKey, indexPages, partPage, SORTS, SiteSource, sourcePage, volpianoPage } from './site-pages';
import { SvgPool } from './svg-pool';
import { ZipWriter } from './zip-writer';

export const TOOL_NAME = 'Monodi-Zero dataset edition';
export const TOOL_VERSION = '1.0.0';

export interface EditionInput {
  /** Sources of the workspace, as Monodi-Zero holds them (`quellensigle`, `bibliothek`, …, `custom`). */
  sources: Meta[];
  /** Documents (chants) of the workspace (`id`, `quelle_id`, `dokumenten_id`, `gattung1`, …, `custom`). */
  documents: Meta[];
  /** The notation of a document (the `RootContainer` of `data.json`), or null if it has none. */
  notes: (doc: Meta) => Promise<any | null>;
}

export interface EditionOptions {
  /** Header level of the MEI files (1 minimal, 2 standard, 3 extended). Default 2. */
  level?: 1 | 2 | 3;
  /** Version of the dataset; default the date of the run. */
  version?: string;
  /** The time of the run (ISO), written into the files; default now. */
  now?: Date;
  /** What to write. All default to true. */
  mei?: boolean; svg?: boolean; rdf?: boolean; pages?: boolean;
  /** Namespace of the dataset terms in the RDF (`ds:siglum` …), an absolute address; default `DATASET_VOCABULARY`. Checked by `normalizeVocabulary`. */
  vocabulary?: string;
  /** Licence for this run; default the licence of the mapping. */
  licenseUri?: string; licenseLabel?: string;
  /** Print settings for the pictures (colour, scale …); default the print-edition defaults. */
  svgSettings?: Record<string, unknown> | null;
  /** Publication settings of the MEI header (publisher, funder, contributors …). Default: the values of the shared mapping. */
  publication?: any;
  mapping?: MetadataMapping;
  appVersion?: string;
  /** The Crimson Text files for the pictures: file name → bytes. Without them the pictures use a fallback font. Loaded from `assets/font/crimson` if omitted. */
  fonts?: Record<string, Uint8Array> | null;
  /** Number of chants in flight; default four per worker. */
  window?: number;
  onProgress?: (p: EditionProgress) => void;
  signal?: AbortSignal;
}

export interface EditionProgress { phase: string; done: number; total: number; message: string }

export interface EditionReport {
  name: string; version: string; files: number; bytes: number; sources: number; chants: number; meiFiles: number; pictures: number; picturesMissing: number; pages: number;
  seconds: number; notGenerated: { id: string; reason: string }[];
}

const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
const tick = () => new Promise<void>(r => setTimeout(r));

async function loadFonts(): Promise<Record<string, Uint8Array> | null> {
  try {
    const out: Record<string, Uint8Array> = {};
    for (const f of [...FONT_FILES, FONT_LICENCE]) {
      const res = await fetch(`assets/font/crimson/${f}`);
      if (!res.ok) return null;
      out[f] = new Uint8Array(await res.arrayBuffer());
    }
    return out;
  } catch { return null; }
}

/** Writes the dataset ZIP. Resolves with the file and a report. */
export async function buildEdition(input: EditionInput, o: EditionOptions = {}): Promise<{ blob: Blob; report: EditionReport; name: string }> {
  const t0 = performance.now();
  const mapping = o.mapping ?? METADATA_MAPPING;
  const level = o.level ?? 2;
  const now = o.now ?? new Date();
  const date = now.toISOString().slice(0, 10);
  const version = o.version || date;
  const project = { ...mapping.project, ...(o.licenseUri !== undefined ? { licenseUri: o.licenseUri, licenseLabel: o.licenseLabel ?? o.licenseUri } : {}) };
  const name = `${(mapping.project.seriesTitle || 'dataset').toLowerCase().replace(/\s+/g, '-')}-${version}`;
  const status = project.licenseUri ? 'candidate' : 'draft';
  const vocabulary = normalizeVocabulary(o.vocabulary); // before any work starts, so a wrong address fails at once
  const want = { mei: o.mei !== false, svg: o.svg !== false, rdf: o.rdf !== false, pages: o.pages !== false };
  const progress = (phase: string, done: number, total: number, message = '') => o.onProgress?.({ phase, done, total, message });
  const aborted = () => { if (o.signal?.aborted) throw new DOMException('The export was cancelled.', 'AbortError'); };

  const sources = [...input.sources].sort((a, b) => cmpStr(clean(a['quellensigle']), clean(b['quellensigle'])) || cmpStr(String(a['id']), String(b['id'])));
  const folders = new Map(uniqueNames(sources.map(s => clean(s['quellensigle']) || String(s['id']))).map((n, i) => [sources[i]['id'] as string, n]));
  const docsBySource = new Map<string, Meta[]>();
  for (const d of [...input.documents].sort((a, b) => cmpStr(clean(a['dokumenten_id']), clean(b['dokumenten_id'])) || cmpStr(String(a['id']), String(b['id'])))) {
    if (!folders.has(d['quelle_id'])) continue;
    const list = docsBySource.get(d['quelle_id']);
    if (list) list.push(d); else docsBySource.set(d['quelle_id'], [d]);
  }
  const names = new Map<string, string[]>();
  for (const [sid, docs] of docsBySource) names.set(sid, uniqueNames(docs.map(d => clean(d['dokumenten_id']) || String(d['id']))));
  const chantPages = new Map<string, [string, string]>();
  for (const s of sources) (docsBySource.get(s['id']) ?? []).forEach((d, i) => chantPages.set(String(d['id']).toLowerCase(), [folders.get(s['id'])!, names.get(s['id'])![i]]));

  const zip = new ZipWriter(name);
  const notGenerated: { id: string; reason: string }[] = [];
  const fonts = want.pages ? (o.fonts !== undefined ? o.fonts : await loadFonts()) : null;
  const pool = want.svg ? new SvgPool() : null;
  const win = o.window ?? (pool ? pool.size * 4 : 8);
  const entries = mapping.entries.map(e => ({ id: e.id, entity: e.entity, level: e.level }));
  const profile = defaultMeiProfile();
  profile.headerLevel = level;
  profile.schemaConformant = true;

  // From here on, a failure or a cancel must end the worker threads.
  try { return await (async () => {
  const total = sources.reduce((n, s) => n + (docsBySource.get(s['id'])?.length ?? 0), 0);
  const jobs = sources.flatMap(s => (docsBySource.get(s['id']) ?? []).map((d, i) => ({ s, d, dname: names.get(s['id'])![i], i })));
  const stats = { mei: 0, svg: 0, svgMissing: 0, pages: 0, meiErrors: 0, noNotes: 0 };
  const volpianoRows: ReturnType<typeof volpianoRow>[] = [];
  const indexRows: Record<string, unknown>[] = [];
  const siteSources: SiteSource[] = [];
  const rdfSources: RdfSource[] = [];
  const rdfChants: RdfChant[] = [];
  const siteTitle = project.seriesTitle || name;

  // One chant ahead of the writer: its notes and its picture are requested before the writer needs them.
  type Prepared = { notes: any | null; svg: Promise<string | null> };
  const prepared = new Map<number, Promise<Prepared>>();
  const prepare = (k: number) => {
    if (k >= jobs.length || prepared.has(k)) return;
    const { s, d } = jobs[k];
    prepared.set(k, input.notes(d).then(notes => ({ notes, svg: notes && pool ? pool.draw({ root: notes, document: d, source: s, settings: o.svgSettings }) : Promise.resolve(null) })));
  };
  for (let k = 0; k < Math.min(win, jobs.length); k++) prepare(k);

  let k = 0, lastYield = performance.now();
  for (const s of sources) {
    aborted();
    const sid = folders.get(s['id'])!, siglum = clean(s['quellensigle']) || sid;
    const docs = docsBySource.get(s['id']) ?? [], dnames = names.get(s['id']) ?? [];
    const sdir = `sources/${sid}`;
    const sourceFiles: { path: string; type: string }[] = [];
    // long texts get their own file and leave the metadata file
    const descriptionMd = sourceField(s, 'beschreibung');
    const meta: Meta = { ...s };
    if (descriptionMd) {
      zip.write(`${sdir}/${sid}.description.md`, descriptionMd);
      sourceFiles.push({ path: `${sdir}/${sid}.description.md`, type: 'text/markdown' });
      if (meta['custom']) { meta['custom'] = { ...meta['custom'] }; delete meta['custom']['beschreibung']; }
      meta['dataset_external_files'] = { beschreibung: `${sid}.description.md` };
    }
    zip.write(`${sdir}/${sid}.meta.json`, json(meta));
    sourceFiles.push({ path: `${sdir}/${sid}.meta.json`, type: 'application/json' });
    const manifests = [...new Set([clean(s['iiifManifestUrl']), sourceField(s, 'Manifest'), sourceField(s, 'Manifest2')].filter(Boolean))];
    if (manifests.length) { zip.write(`${sdir}/${sid}.iiif.json`, json({ manifests })); sourceFiles.push({ path: `${sdir}/${sid}.iiif.json`, type: 'application/json' }); }

    const chants: { dname: string; d: Meta; melody: Melody | null; written: Set<string>; svg: string | null }[] = [];
    for (let i = 0; i < docs.length; i++, k++) {
      aborted();
      const d = docs[i], dname = dnames[i];
      const prep = await prepared.get(k)!;
      prepared.delete(k);
      prepare(k + win);
      const notes = prep.notes;
      progress('chants', k + 1, total, clean(d['dokumenten_id']) || dname);
      if (!notes) { stats.noNotes++; void prep.svg; continue; }
      const dir = `${sdir}/documents/${dname}`;
      const written = new Set<string>();
      const put = (ext: string, data: string) => { zip.write(`${dir}/${dname}.${ext}`, data); written.add(ext); };
      put('meta.json', json(d));
      put('notes.json', JSON.stringify(notes) + '\n');
      if (want.mei) {
        try {
          put('mei', emitMei(notes, profile, d as any, siglum, { sourceMeta: s as any, publication: o.publication, appVersion: o.appVersion ?? TOOL_VERSION, now }));
          stats.mei++;
        } catch { stats.meiErrors++; }
      }
      const result = rootToVolpiano(notes);
      const [text, textPlain] = chantText(notes);
      const melody: Melody = { volpiano: result.volpiano, pitches: pitchLetters(result.volpiano), text, text_plain: textPlain, warnings: result.warnings };
      volpianoRows.push(volpianoRow(siglum, sid, dname, d, melody));
      const svg = await prep.svg;
      if (want.pages) { if (svg) stats.svg++; else stats.svgMissing++; }
      chants.push({ dname, d, melody, written, svg });
      if (performance.now() - lastYield > 30) { await tick(); lastYield = performance.now(); }
    }

    // pages of the chants (neighbours are known now) and of the source
    const entriesOfChants: ChantEntry[] = chants.map(c => ({
      path: `documents/${c.dname}/index.html`, id: clean(c.d['dokumenten_id']) || c.dname, folio: clean(c.d['foliostart']), line: clean(c.d['zeilenstart']),
      incipit: clean(c.d['textinitium']), genre: joinNonEmpty(clean(c.d['gattung1']), clean(c.d['gattung2'])), genre1: clean(c.d['gattung1']),
      feast: joinNonEmpty(clean(c.d['festtag']), clean(c.d['feier'])), extra: chantExtra(c.d) }));
    if (want.pages) {
      chants.forEach((c, j) => {
        const dir = `${sdir}/documents/${c.dname}`;
        const prev = j ? chants[j - 1] : null, next = j + 1 < chants.length ? chants[j + 1] : null;
        const label = (x: Meta, dn: string) => clean(x['dokumenten_id']) || dn;
        const files = ([['mei', 'MEI', 'the chant in MEI, with the metadata header'], ['meta.json', 'metadata (JSON)', 'as Monodi stores it'],
          ['notes.json', 'notes (JSON)', 'music text, comments and readings as Monodi stores them']] as const).filter(([e]) => c.written.has(e)).map(([e, l, w]) => [`${c.dname}.${e}`, l, w] as [string, string, string]);
        const svg: string | null = c.svg ? c.svg.replace(/^\s*<\?xml[^>]*\?>\s*/, '') : null;
        zip.write(`${dir}/index.html`, chantPage({
          title: label(c.d, c.dname), sourceTitle: siglum, metadata: chantRows(c.d), svg, files,
          previous: prev ? [`../${prev.dname}/index.html`, '← ' + label(prev.d, prev.dname)] : null,
          following: next ? [`../${next.dname}/index.html`, label(next.d, next.dname) + ' →'] : null,
          datasetTitle: siteTitle, summary: chantSummary(c.d), incipit: clean(c.d['textinitium']), volpiano: c.melody ? { text: c.melody.text, volpiano: c.melody.volpiano } : null,
          online: project.documentBaseUri ? `${project.documentBaseUri}${c.d['id']}` : '' }));
        stats.pages++;
      });
      const rewriter = new DescriptionLinks(sid, siglum, chantPages);
      const description = descriptionHtml(descriptionMd, (u, t, c) => rewriter.rewrite(u, t, c));
      const parts = [...rewriter.parts.values()].map((part, j, all) => {
        const [first, last] = part.range;
        const inside = entriesOfChants.filter(c => { const key = folioKey(c.folio); return key !== null && first <= key && key <= last; });
        const nb = (n: number): [string, string] => [`../${all[n].slug}/index.html`, (n < j ? '← ' : '') + 'f. ' + all[n].folios + (n > j ? ' →' : '')];
        zip.write(`${sdir}/contents/${part.slug}/index.html`, partPage(siglum, part.folios, part.label, inside, siteTitle, CHANT_EXTRA_ORDER, part.online, j ? nb(j - 1) : null, j + 1 < all.length ? nb(j + 1) : null));
        stats.pages++;
        return { path: `contents/${part.slug}/index.html`, folios: part.folios, label: part.label, chants: inside.length };
      });
      const library = joinNonEmpty(clean(s['bibliothek']), clean(s['bibliotheksort']));
      const fileLinks = ([['meta.json', 'metadata (JSON)', 'as Monodi stores it'], ['description.md', 'description (Markdown)', 'the source description'],
        ['iiif.json', 'IIIF manifests', 'references to IIIF manifests']] as const).filter(([e]) => zipHas(zip, `${sdir}/${sid}.${e}`)).map(([e, l, w]) => [`${sid}.${e}`, l, w] as [string, string, string]);
      zip.write(`${sdir}/index.html`, sourcePage({
        title: siglum, subtitle: joinNonEmpty(clean(s['bibliothek']), clean(s['bibliotheksort']), clean(s['bibliothekssignatur'])),
        metadata: sourceRows(s, entries, level, mapping.project.defaultTextLanguage), descriptionHtml: description, chants: entriesOfChants, files: fileLinks, datasetTitle: siteTitle,
        extraOrder: CHANT_EXTRA_ORDER, parts,
        badges: [clean(s['quellentyp']), clean(s['datierung']), clean(s['herkunftsort']) && 'Origin: ' + clean(s['herkunftsort']), `${chants.length} chants`].filter(Boolean) as string[] }));
      stats.pages++;
      siteSources.push({ path: `${sdir}/index.html`, siglum, library, shelfmark: clean(s['bibliothekssignatur']), dating: clean(s['datierung']), type: clean(s['quellentyp']),
        chants: chants.length, dateKey: dateSortKey(clean(s['datierung'])), notation: '', kinds: clean(s['quellentyp']).split(/[,;]| – /).map(x => x.trim()).filter(Boolean) });
    }
    indexRows.push({ source_id: sid, siglum, library: clean(s['bibliothek']), place: clean(s['bibliotheksort']), shelfmark: clean(s['bibliothekssignatur']),
      dating: clean(s['datierung']), origin_place: clean(s['herkunftsort']), type: clean(s['quellentyp']), documents: docs.length, editors: '', manuscript_description: '' });
    if (want.rdf) {
      rdfSources.push({ folder: sdir, siglum, library: clean(s['bibliothek']), place: clean(s['bibliotheksort']), shelfmark: clean(s['bibliothekssignatur']),
        dating: clean(s['datierung']), origin: clean(s['herkunftsort']), type: clean(s['quellentyp']), manifests, files: sourceFiles });
      chants.forEach(c => {
        const files = [...c.written].map(e => ({ path: `${sdir}/documents/${c.dname}/${c.dname}.${e}`, type: e === 'mei' ? 'application/mei+xml' : 'application/json' }));
        if (want.pages) files.push({ path: `${sdir}/documents/${c.dname}/index.html`, type: 'text/html' });
        const extra = c.d['additionalData'] ?? c.d['custom'] ?? {};
        rdfChants.push({ folder: `${sdir}/documents/${c.dname}`, sourceFolder: sdir, uuid: String(c.d['id']), id: clean(c.d['dokumenten_id']) || c.dname, incipit: clean(c.d['textinitium']),
          genre: clean(c.d['gattung1']), genre2: clean(c.d['gattung2']), feast: clean(c.d['festtag']), celebration: clean(c.d['feier']), folio: clean(c.d['foliostart']),
          line: clean(c.d['zeilenstart']), cantusId: clean(extra['Cantus_ID']), volpiano: c.melody?.volpiano ?? '', pitches: c.melody?.pitches ?? '', text: c.melody?.text ?? '', files });
      });
    }
  }
  pool?.close();
  if (pool?.failures.length) notGenerated.push({ id: 'ds.document_page', reason: `${pool.failures.length} pictures could not be drawn: ${[...new Set(pool.failures)].slice(0, 3).join('; ')}` });
  if (stats.noNotes) notGenerated.push({ id: 'ds.document_notes', reason: `${stats.noNotes} documents have no notation and are left out` });
  if (stats.meiErrors) notGenerated.push({ id: 'ds.document_mei', reason: `the MEI export failed for ${stats.meiErrors} documents` });
  if (want.mei && stats.mei === 0 && total) notGenerated.push({ id: 'ds.document_mei', reason: 'no MEI file was written' });
  notGenerated.push({ id: 'ds.source_tei', reason: 'the TEI description of a source is written by CM-hub only (the browser generator has no TEI writer yet)' });

  // files of the dataset root
  progress('files', 0, 1, 'writing the root files');
  zip.write('sources/index.csv', csv(INDEX_COLUMNS, indexRows));
  if (volpianoRows.length) zip.write('sources/volpiano.csv', csv(VOLPIANO_COLUMNS, volpianoRows));
  if (want.pages) {
    zip.write('site/site.css', css(!!fonts));
    const ds = siteTitle + ' Dataset';
    const intro = `${siteSources.length} sources (manuscripts) with ${siteSources.reduce((n, x) => n + x.chants, 0)} chants. Every page links to the next level; the files of the dataset are linked from the pages.`;
    const pages = indexPages(ds, intro, siteSources, [['README.md', 'README', 'what this dataset is'], ['docs/STRUCTURE.md', 'STRUCTURE', 'every file and folder'],
      ['docs/CONTRIBUTORS.md', 'CONTRIBUTORS', 'who contributed'], ['LICENSE.txt', 'LICENSE', 'the licence'], ['CITATION.cff', 'CITATION', 'how to cite'],
      ['dataset.json', 'dataset.json', 'version, counts, tools'], ['sources/index.csv', 'sources/index.csv', 'one row per source, for spreadsheets'],
      ...(volpianoRows.length ? [['sources/volpiano.csv', 'sources/volpiano.csv', 'one row per chant: text and melody as Volpiano'] as [string, string, string]] : []),
      ...(want.rdf ? [['rdf/dataset.ttl', 'rdf/dataset.ttl', 'the dataset as linked data (Turtle)'] as [string, string, string]] : [])]);
    for (const [, , file] of SORTS) zip.write(file, pages[file]);
    zip.write('site/volpiano.html', volpianoPage(volpianoRows, siteTitle, 'sources/volpiano.csv'));
    stats.pages += 5;
    if (fonts) {
      for (const f of FONT_FILES) zip.write(`site/fonts/${f}`, fonts[f]);
      zip.write(`site/fonts/${FONT_LICENCE}`, new TextDecoder().decode(fonts[FONT_LICENCE]).replace(/([\w.-]+)@([\w.-]+)/g, '$1 (at) $2'));
    } else notGenerated.push({ id: 'ds.site_font_regular', reason: 'the font files of the notation text were not available: the pictures use the fallback font Georgia, with other letter widths' });
  }
  if (want.rdf) {
    const graph = buildRdf({ name, version, date, licenseUri: project.licenseUri, publisher: project.publisher, textLanguage: project.defaultTextLanguage,
      documentBaseUri: project.documentBaseUri, sources: rdfSources, chants: rdfChants });
    zip.write('rdf/dataset.ttl', toTurtle(graph, '../', vocabulary));
    zip.write('rdf/dataset.jsonld', toJsonLd(graph, '../', vocabulary));
  }
  zip.write('docs/mapping/metadata-mapping.json', json(mapping));
  zip.write('docs/CONTRIBUTORS.md', contributorsMd(mapping, version));
  zip.write('LICENSE.txt', licenseText({ seriesTitle: project.seriesTitle, publisher: project.publisher, funderName: project.funderName, licenseUri: project.licenseUri, licenseLabel: project.licenseLabel }));
  zip.write('CITATION.cff', citationCff({ ...mapping, project }, version, date));
  zip.write('docs/STRUCTURE.md', structureMd(level));
  const present = new Set<string>();
  for (const f of [...LAYOUT, ...EXTRA_LAYOUT]) if (zipHas(zip, f.path) || [...zip.files.keys()].some(p => matches(f.path, p))) present.add(f.id);
  const readme = readmeMd({ name, version, present, status, sources: sources.length, documents: stats.mei || total - stats.noNotes, project: { seriesTitle: project.seriesTitle, publisher: project.publisher,
    funderName: project.funderName, licenseUri: project.licenseUri, licenseLabel: project.licenseLabel }, notGenerated });
  zip.write('README.md', readme);
  const seconds = (performance.now() - t0) / 1000;
  zip.write('dataset.json', json({ layout_version: 1, name, version, created: now.toISOString(), profile_level: level, status, counts: { sources: sources.length, documents: total - stats.noNotes },
    site: want.pages ? { pages: stats.pages, chants_with_svg: stats.svg, chants_without_svg: stats.svgMissing, picture_engine: want.svg ? 'monodi-zero (web workers)' : 'none' } : null,
    tools: { name: TOOL_NAME, version: TOOL_VERSION, mapping_spec_version: mapping.specVersion }, not_generated: notGenerated, licence: project.licenseUri || null, licence_confirmed: false, ...(want.rdf ? { rdf_vocabulary: vocabulary } : {}) }));
  const sums = await zip.checksums();
  progress('zip', 0, 1, 'compressing');
  const blob = await finishWith(zip, sums);
  return { blob, name, report: { name, version, files: zip.files.size, bytes: blob.size, sources: sources.length, chants: total - stats.noNotes, meiFiles: stats.mei, pictures: stats.svg,
    picturesMissing: stats.svgMissing, pages: stats.pages, seconds, notGenerated } };
  })(); } catch (e) { pool?.close(); zip.abort(); throw e; }
}

function cmpStr(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }
function zipHas(zip: ZipWriter, path: string): boolean { return zip.files.has(path); }
/** A layout path with placeholders (`sources/{source_id}/…`) against a written path. */
function matches(pattern: string, path: string): boolean {
  if (!pattern.includes('{')) return pattern === path;
  const re = new RegExp('^' + pattern.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[a-z_]+\}/g, '[^/]+') + '$');
  return re.test(path);
}

/** `checksums.sha256` is the last file: it lists every other file, so it is written after all of them and not listed itself. */
async function finishWith(zip: ZipWriter, sums: string): Promise<Blob> {
  zip.writeUnlisted('checksums.sha256', sums);
  return zip.finish();
}
