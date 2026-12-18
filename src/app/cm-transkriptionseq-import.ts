/**
 * Files from the Neume Viewer (neume.monodi.app, repository CM-Transcriptionseq): the whole
 * workspace (`cm-workspace-backup`) or some manuscripts of it (`cm-manuscript-export`).
 *
 *   { schemaVersion: 2, type, data: {
 *       personalTables: [{ name, source, notes, rows: [{ pattern, customId, notes }] }],
 *       regions:        { "<source>_<folio>": [{ id, name: "Line 8", points }] },
 *       regionItems:    { "<region id>": [{ id, pattern, points, variant, linkData: { sysId } }] },
 *       iiifLinks:      { "<source>": manifest url },
 *       directSnippets: [{ source, name, notes, patterns: [{ code, label, notes }],
 *                          snippets: [{ id, pattern, image, caption, refId, variant }] }] } }
 *
 * `directSnippets` are collections of loose screenshots without IIIF page or line region (see
 * `convertDirectCollection`).
 *
 * They are turned into the annotation exchange file of the Neumen-Editor, so that one preview
 * and one merge (`annotation-exchange.ts`) serve both: a neume table row becomes an
 * `equivalents` row (the `customId` is the Reference ID), a line region and its snippets keep
 * their ids. Pure functions on plain data.
 */

import * as VM from './types/model';
import { EXCHANGE_FORMAT, EXCHANGE_VERSION, ExchangeFile, ExchangeSource, parseExchange } from './annotation-exchange';
import { convertNeumeDocs, isNeumeDocs, readAnnotationFiles } from './neume-docs-import';

export const CM_BACKUP_TYPES = ['cm-workspace-backup', 'cm-manuscript-export'];

/** True for a file the Neume Viewer wrote. */
export function isCmTranscriptionFile(data: any): boolean {
  return !!data && typeof data === 'object' && CM_BACKUP_TYPES.includes(data.type) && !!data.data;
}

/** Splits a key `"Source_Folio"` at its LAST underscore: a source's name can contain one (`WiSch 4_5`). */
export function splitRegionKey(key: string): { source: string; folio: string } | null {
  const at = key.lastIndexOf('_');
  if (at <= 0 || at === key.length - 1) return null;
  return { source: key.slice(0, at), folio: key.slice(at + 1) };
}

const text = (v: unknown): string => (v === undefined || v === null ? '' : String(v)).trim();

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[a-z0-9+/=]+$/i;
/** A Reference ID such as `10a`: the table row `10` and the variant letter `a`. */
const REF_ID_WITH_VARIANT = /^(\d+)([a-z])$/;
/** A snippet caption `<folio>-<line>` (`138-1`, `467-a-17`): the folio label and the line number. */
const CAPTION_FOLIO_LINE = /^(.+)-(\d+)$/;
const MAX_DIRECT_SNIPPETS = 30000;

/** The outline of a snippet that covers its whole picture, in percent of the picture. */
const WHOLE_PICTURE = '0,0 100,0 100,100 0,100';

/**
 * One collection of direct snippets (loose screenshots of a manuscript's notation, each with a pattern and a
 * Reference ID, no IIIF page and no line) as the data of one source of the exchange file. The same convention
 * as for the screenshot collections of a documentation (`neume-docs-import.ts`):
 *
 *  - a snippet is a line region of its own (id `<snippet id>_line`) whose picture is the snippet picture
 *    (`regionImages`), with one snippet that covers the whole picture;
 *  - a caption `<folio>-<line>` gives the region's folio label and its name `Line <n>`; any other caption is the name;
 *  - a Reference ID `10a` is the table row `10` and the snippet's variant `a` (the table holds one Reference ID per
 *    pattern, the collection tells the realisations apart by a letter); any other Reference ID is kept whole;
 *    `-` and an empty one say nothing. The first Reference ID of a pattern gives its table row.
 */
function convertDirectCollection(c: any, s: ExchangeSource): void {
  const declared = new Map<string, any>();
  for (const p of Array.isArray(c?.patterns) ? c.patterns : []) if (text(p?.code)) declared.set(text(p.code), p);
  const table = new Map<string, string>();
  const regionIds = new Set<string>();
  const itemIds = new Set<string>();
  for (const sn of (Array.isArray(c?.snippets) ? c.snippets : []).slice(0, MAX_DIRECT_SNIPPETS)) {
    const id = text(sn?.id), pattern = text(sn?.pattern), image = text(sn?.image);
    if (!id || !pattern || !IMAGE_DATA_URL.test(image) || itemIds.has(id)) continue;   // nothing to show or to place
    const ref = text(sn.refId);
    const split = REF_ID_WITH_VARIANT.exec(ref);
    const refId = ref === '-' ? '' : split ? split[1] : ref;
    const variant = split ? split[2] : text(sn.variant);
    if (refId && !table.has(pattern)) table.set(pattern, refId);

    const regionId = `${id}_line`;
    if (regionIds.has(regionId)) continue;
    const caption = text(sn.caption);
    const cap = CAPTION_FOLIO_LINE.exec(caption);
    const region: VM.AnnotationRegion = { id: regionId, name: cap ? `Line ${cap[2]}` : caption, points: WHOLE_PICTURE, folio: '' };
    if (cap) region.folioLabel = cap[1];
    regionIds.add(regionId);
    itemIds.add(id);
    s.annotationRegions!.push(region);
    (s.regionImages ??= {})[regionId] = image;
    const item: VM.AnnotationItem = { id, regionId, pattern, points: WHOLE_PICTURE };
    if (variant) item.variant = variant;
    s.annotationItems!.push(item);
  }
  const have = new Set((s.equivalents ?? []).map(e => e.pattern));
  for (const [pattern, refId] of table) {
    if (have.has(pattern)) continue;   // a table of the same source wins
    const eq: VM.EquivalentMetadata = { pattern, refId };
    const note = [text(declared.get(pattern)?.label), text(declared.get(pattern)?.notes)].filter(Boolean).join(' ');
    if (note) eq.notes = note;
    s.equivalents!.push(eq);
  }
  const notes = [text(c?.name), text(c?.notes)].filter(Boolean).join('\n');
  if (notes && !s.notationNotes) s.notationNotes = notes;
}

/** The newest schema this reader knows; a newer file may hold things it would silently skip. */
const KNOWN_SCHEMA = 2;

export function convertCmTranscriptionFile(file: any): ExchangeFile {
  if (!isCmTranscriptionFile(file)) throw new Error('This is not a file from the Neume Viewer.');
  if (typeof file.schemaVersion === 'number' && file.schemaVersion > KNOWN_SCHEMA) {
    throw new Error('This file was written by a newer version of the Neume Viewer. Update monodi to read it.');
  }
  const d = file.data;
  const bySource = new Map<string, ExchangeSource>();
  const sourceOf = (name: string): ExchangeSource => {
    let s = bySource.get(name);
    if (!s) {
      s = { quellensigle: name, equivalents: [], annotationRegions: [], annotationItems: [] };
      bySource.set(name, s);
    }
    return s;
  };

  // --- neume tables: a row says which Reference ID a pattern has in this manuscript ---
  for (const table of Array.isArray(d.personalTables) ? d.personalTables : []) {
    const name = text(table?.source) || text(table?.name);
    if (!name) continue;
    const s = sourceOf(name);
    const seen = new Set((s.equivalents ?? []).map(e => e.pattern));
    for (const row of Array.isArray(table.rows) ? table.rows : []) {
      const pattern = text(row?.pattern);
      if (!pattern || seen.has(pattern)) continue;   // the first row of a pattern wins
      seen.add(pattern);
      const eq: VM.EquivalentMetadata = { pattern, refId: text(row.customId) };
      if (text(row.notes)) eq.notes = text(row.notes);
      s.equivalents!.push(eq);
    }
    if (text(table.notes)) s.notationNotes = text(table.notes);
  }

  // --- line regions and their snippets ---
  const regionIds = new Set<string>();
  for (const [key, list] of Object.entries<any>(d.regions ?? {})) {
    if (!Array.isArray(list) || !list.length) continue;       // pages that were opened and left empty
    const k = splitRegionKey(key);
    if (!k) continue;
    const s = sourceOf(k.source);
    for (const r of list) {
      const id = text(r?.id);
      if (!id || !text(r.points)) continue;
      regionIds.add(id);
      // `folioLabel` is the folio the writer knew ("33r"). Newer exports also say on which scan the line was drawn
      // (`canvas: { index, label }`): the scan's own label ("0071") places the line exactly where the folio alone is a
      // guess. The index is not taken over: it counts in the Viewer's own pages (a manifest of openings has half as
      // many canvases), so on another manifest reading it would put the line on the wrong page. Only when the scan has
      // no label to go by (a manifest whose canvases are all called "-") the index is all there is, and is kept.
      const region: VM.AnnotationRegion = { id, name: text(r.name), points: text(r.points), folio: '', folioLabel: k.folio };
      const scanLabel = text(r.canvas?.label);
      if (scanLabel) region.canvasLabel = scanLabel;
      if (!/[a-z0-9]/i.test(scanLabel) && Number.isInteger(r.canvas?.index) && r.canvas.index >= 0) region.folio = String(r.canvas.index);
      s.annotationRegions!.push(region);
      for (const it of Array.isArray(d.regionItems?.[id]) ? d.regionItems[id] : []) {
        const itemId = text(it?.id);
        if (!itemId || !text(it.points)) continue;
        const item: VM.AnnotationItem = { id: itemId, regionId: id, pattern: text(it.pattern), points: text(it.points) };
        if (text(it.variant)) item.variant = text(it.variant);
        if (text(it.linkData?.sysId)) item.sysId = text(it.linkData.sysId);
        s.annotationItems!.push(item);
      }
    }
  }

  // --- collections of loose screenshots ---
  for (const c of Array.isArray(d.directSnippets) ? d.directSnippets : []) {
    const name = text(c?.source);
    if (name) convertDirectCollection(c, sourceOf(name));
  }

  // --- manifests ---
  for (const [name, url] of Object.entries<any>(d.iiifLinks ?? {})) {
    if (text(url)) sourceOf(name).iiifManifestUrl = text(url);
  }

  // a source named only by a manifest link says nothing else: leave it out
  const sources = [...bySource.values()].filter(s =>
    s.equivalents!.length || s.annotationRegions!.length || s.notationNotes);
  return { format: EXCHANGE_FORMAT, version: EXCHANGE_VERSION, generator: 'Neume Viewer', exportedAt: file.exportedAt, sources };
}

/**
 * Reads an annotation file of any of the kinds: the Neumen-Editor's exchange file, a Neume Viewer backup, or a
 * documentation published by the Neumen-Editor (`neume-docs.json` with its manuscript files in it, see
 * `readAnnotationFiles`).
 */
export function parseAnnotationFile(json: string | any): ExchangeFile {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (isCmTranscriptionFile(data)) return convertCmTranscriptionFile(data);
  if (isNeumeDocs(data)) return convertNeumeDocs(data);
  try {
    return parseExchange(data);
  } catch (e: any) {
    if (data?.format === EXCHANGE_FORMAT) throw e;   // the right kind of file, but unreadable: say why
    throw new Error('This is neither an annotation file or documentation from the Neumen-Editor nor a backup or manuscript export from the Neume Viewer.');
  }
}

const sigleText = (s: ExchangeSource): string => (Array.isArray(s.quellensigle) ? s.quellensigle.join(', ') : text(s.quellensigle));

/** Puts the sources of several files into one list; a manuscript that is in more than one file is joined, not dropped. */
export function combineExchangeFiles(files: ExchangeFile[]): ExchangeSource[] {
  const bySigle = new Map<string, ExchangeSource>();
  const out: ExchangeSource[] = [];
  for (const file of files) {
    for (const src of file.sources) {
      const key = src.id ? `id:${src.id}` : `sigle:${sigleText(src)}`;
      const have = bySigle.get(key);
      if (!have) {
        const copy: ExchangeSource = { ...src, equivalents: [...(src.equivalents ?? [])], annotationRegions: [...(src.annotationRegions ?? [])], annotationItems: [...(src.annotationItems ?? [])] };
        if (src.regionImages) copy.regionImages = { ...src.regionImages };
        bySigle.set(key, copy);
        out.push(copy);
        continue;
      }
      // the first file's records stay; the later file adds what is new (by pattern, by id)
      const patterns = new Set(have.equivalents!.map(e => e.pattern));
      for (const e of src.equivalents ?? []) if (!patterns.has(e.pattern)) { patterns.add(e.pattern); have.equivalents!.push(e); }
      const regionIds = new Set(have.annotationRegions!.map(r => r.id));
      for (const r of src.annotationRegions ?? []) if (!regionIds.has(r.id)) { regionIds.add(r.id); have.annotationRegions!.push(r); }
      const itemIds = new Set(have.annotationItems!.map(i => i.id));
      for (const i of src.annotationItems ?? []) if (!itemIds.has(i.id)) { itemIds.add(i.id); have.annotationItems!.push(i); }
      for (const [id, picture] of Object.entries(src.regionImages ?? {})) {
        if (!have.regionImages?.[id]) (have.regionImages ??= {})[id] = picture;
      }
      if (!have.iiifManifestUrl && src.iiifManifestUrl) have.iiifManifestUrl = src.iiifManifestUrl;
      if (!have.notationNotes && src.notationNotes) have.notationNotes = src.notationNotes;
    }
  }
  return out;
}

/**
 * What a person chose in "Import annotations", read into one exchange file. One file, a ZIP, or the files of a
 * documentation chosen together are read by `readAnnotationFiles`. Several other JSON files (a bulk import: one
 * export per manuscript) are read one by one and put together; a file that cannot be read does not stop the
 * others, it is named in the warnings of the preview.
 */
export async function parseAnnotationFileSet(files: File[]): Promise<ExchangeFile> {
  if (!files.length) throw new Error('No file was chosen.');
  const isZip = (f: File) => /\.zip$/i.test(f.name) || f.type === 'application/zip';
  const jsons = files.filter(f => /\.(json|monodijson)$/i.test(f.name));
  if (files.length === 1 || files.some(isZip) || jsons.length < 2) return parseAnnotationFile(await readAnnotationFiles(files));

  const parsed: ExchangeFile[] = [];
  const warnings: string[] = [];
  for (const f of jsons) {
    let data: any;
    try { data = JSON.parse(await f.text()); } catch { warnings.push(`${f.name}: not a JSON file.`); continue; }
    // the index of a documentation chosen with its parts: those files belong together, not one by one
    if (isNeumeDocs(data)) return parseAnnotationFile(await readAnnotationFiles(files));
    try {
      const one = parseAnnotationFile(data);
      if (!one.sources.length) warnings.push(`${f.name}: holds nothing to import.`);
      warnings.push(...(one.warnings ?? []).map(w => `${f.name}: ${w}`));
      parsed.push(one);
    } catch (e: any) {
      warnings.push(`${f.name}: ${e?.message || e}`);
    }
  }
  const left = files.length - jsons.length;
  if (left > 0) warnings.push(`${left} file${left === 1 ? '' : 's'} that ${left === 1 ? 'is' : 'are'} not JSON ${left === 1 ? 'was' : 'were'} left out.`);
  return {
    format: EXCHANGE_FORMAT, version: EXCHANGE_VERSION, generator: 'several files',
    sources: combineExchangeFiles(parsed), ...(warnings.length ? { warnings } : {})
  };
}
