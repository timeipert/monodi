/**
 * Data preparation for the dataset edition: names of folders, the labels and rows of the metadata tables, the CSV files and the Volpiano text.
 *
 * What it is for: a port of the helper functions of `src/cmhub/dataset.py` (repository CM-hub, branch `dataset/site-design`) that the static
 * pages and the CSV files of the Corpus Monodicum dataset need. The functions are plain TypeScript without DOM, so a Web Worker and Node can use them.
 * Keep the two in step: the labels and the order of the table rows are part of the dataset layout.
 */
import type { FactRow } from './site-pages';
import { esc, valueHtml } from './site-pages';

/** A source or document as Monodi stores it (`meta.json` of the Monodi ZIP, or the record of the workspace): free keys. */
export type Meta = { [key: string]: any };

/** Cell value as stripped text; null, undefined and "nan" become empty. */
export function clean(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value).trim();
  return ['nan', 'none', 'nat'].includes(s.toLowerCase()) ? '' : s;
}

/** Rule 5 of the specification: spaces become `_`; letters, digits, `.`, `-` and `_` stay; every other character becomes `_`; NFC first. */
export function slug(text: string): string {
  let s = String(text).trim().normalize('NFC').replace(/\s+/g, '_');
  s = [...s].map(c => /[\p{L}\p{Nd}._-]/u.test(c) ? c : '_').join('');
  return s.replace(/^[._]+|[._]+$/g, '') || 'unnamed';
}

/** Slugs for a list of names; a repeated slug gets `-2`, `-3`, … so folder names never collide. */
export function uniqueNames(raw: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.map(r => {
    const base = slug(r);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

export function joinNonEmpty(...parts: string[]): string { return parts.filter(Boolean).join(', '); }

// --------------------------------------------------------------------------- labels of the tables

/** Keys of the metadata table of a source: the name of the MEI element that carries the value, then the meaning in plain words. */
export const SOURCE_LABELS: Record<string, [string, string]> = {
  'src.siglum': ['identifier · siglum', 'Siglum'], 'src.library': ['repository', 'Library'], 'src.library_place': ['geogName · settlement', 'Place of the library'],
  'src.shelfmark': ['identifier · shelfmark', 'Shelfmark'], 'src.date_text': ['date', 'Dating'], 'src.origin_place': ['geogName · origin', 'Place of origin'],
  'src.origin_region': ['geogName · origin-region', 'Region of origin'], 'src.origin_institution': ['corpName · origin-institution', 'Institution of origin'],
  'src.type': ['term · source type', 'Source type'], 'src.order': ['term · order tradition', 'Order tradition'], 'src.cantus_siglum': ['identifier · cantus', 'Cantus siglum'],
  'src.language': ['language', 'Language of the chants'], 'src.print_catalogue': ['bibl · catalogue', 'Print catalogue'], 'src.literature': ['bibl · literature', 'Literature'],
  'src.local_images': ['bibl · local-images', 'Local images'] };

export const DOCUMENT_LABELS: [field: string, key: string, meaning: string][] = [
  ['dokumenten_id', 'identifier', 'Chant ID'], ['gattung1', 'term · genre', 'Genre'], ['gattung2', 'term · genre (detail)', 'Genre, detail'],
  ['festtag', 'term · feast', 'Feast'], ['feier', 'term · celebration', 'Celebration'], ['textinitium', 'incipText', 'Incipit'],
  ['foliostart', 'locus · folio', 'Folio'], ['zeilenstart', 'locus · line', 'Line'], ['bibliographischerverweis', 'bibl', 'Bibliographic reference'],
  ['druckausgabe', 'bibl · printed-edition', 'Printed edition'], ['kommentar', 'annot · document', 'Comment'], ['editionsstatus', 'edition', 'Edition status'],
  ['subcorpus', 'term · subcorpus', 'Subcorpus']];

/** The language of the values of some fields, for the `lang` attribute of the pages: incipits and texts are Latin, the terms of the catalogue German. */
export const VALUE_LANGUAGE: Record<string, string> = {
  textinitium: 'la', Zusatz_zu_Textinitium: 'la', Bezugsgesang: 'la', gattung1: 'de', gattung2: 'de', festtag: 'de', feier: 'de', editionsstatus: 'de',
  subcorpus: 'de', Band_Genre: 'de', 'Überlieferungszustand': 'de', Nachtragsschicht: 'de' };

/** The free fields of a chant (`additionalData`) carry German keys in the data; the pages show them under English keys. */
export const CUSTOM_KEYS: Record<string, [string, string]> = {
  Editor: ['respStmt · editor', 'Editor'], Endseite: ['locus · end page', 'End page'], Endzeile: ['locus · end line', 'End line'],
  Startposition: ['locus · start position', 'Start position'], Band_Genre: ['term · volume genre', 'Genre of the volume'],
  Melodie_Standard: ['term · melody name', 'Melody name'], Melodie_Quelle: ['term · melody source', 'Source of the melody'],
  Melodiennummer_Katalog: ['term · melody catalogue number', 'Melody number in the catalogue'], Cantus_ID: ['identifier · cantus-id', 'Cantus ID'],
  Cantus_Melody_ID: ['identifier · cantus-melody-id', 'Cantus melody ID'], Cantus_Genre: ['term · cantus-genre', 'Genre in Cantus'],
  Referenz_auf_Spiel: ['relation · play', 'Reference to the play'], SpielName: ['term · play name', 'Play name'],
  Zusatz_zu_Textinitium: ['title · alternative', 'Addition to the incipit'], Bezugsgesang: ['relation · reference chant', 'Reference chant'],
  FestUndGattung: ['term · feast and genre', 'Feast and genre (helper column)'], 'Überlieferungszustand': ['term · transmission state', 'State of transmission'],
  Nachtragsschicht: ['term · addition layer', 'Layer of a later addition'] };

/** Columns of the chant table that exist only for some chants: label, keys tried in this order (a key of `additionalData` also works). */
export const CHANT_TABLE_COLUMNS: [label: string, keys: string[]][] = [
  ['Bibliographic reference', ['bibliographischerverweis']], ['Printed edition', ['druckausgabe']], ['Melody name', ['Melodie_Standard']],
  ['Melody catalogue number', ['Melodiennummer_Katalog']], ['Cantus ID', ['Cantus_ID']], ['Play', ['SpielName']], ['Reference chant', ['Bezugsgesang']]];
export const CHANT_EXTRA_ORDER = CHANT_TABLE_COLUMNS.map(([l]) => l);

function extraOf(d: Meta): Meta {
  const a = d['additionalData'] ?? d['custom'];
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {};
}

export function chantExtra(d: Meta): Record<string, string> {
  const extra = extraOf(d), found: Record<string, string> = {};
  for (const [label, keys] of CHANT_TABLE_COLUMNS) {
    const value = keys.flatMap(k => [clean(d[k]), clean(extra[k])]).find(Boolean) ?? '';
    if (value) found[label] = value;
  }
  return found;
}

export interface Credited { name: string; role: string }

/** The rows of the metadata table of a chant page: the metadata, the free fields, the people credited. */
export function chantRows(d: Meta, credited: Credited[] = []): FactRow[] {
  const rows: FactRow[] = DOCUMENT_LABELS.filter(([f]) => clean(d[f])).map(([f, key, meaning]) => [key, esc(clean(d[f])), meaning, VALUE_LANGUAGE[f] ?? '']);
  for (const [k, v] of Object.entries(extraOf(d))) {
    if (!clean(v)) continue;
    const [key, meaning] = CUSTOM_KEYS[k] ?? [`term · ${k.replace(/_/g, ' ')}`, k.replace(/_/g, ' ')];
    rows.push([key, esc(clean(v)), meaning, VALUE_LANGUAGE[k] ?? '']);
  }
  if (credited.length) rows.push(['respStmt · credits', credited.map(p => esc(`${p.name} (${p.role})`)).join('<br/>'), 'People credited for this chant']);
  return rows;
}

/** The line of key facts under the heading of a chant page: genre, feast, place in the source. */
export function chantSummary(d: Meta): string[] {
  const place = joinNonEmpty(clean(d['foliostart']) && 'f. ' + clean(d['foliostart']), clean(d['zeilenstart']) && 'line ' + clean(d['zeilenstart']));
  return [joinNonEmpty(clean(d['gattung1']), clean(d['gattung2'])), joinNonEmpty(clean(d['festtag']), clean(d['feier'])), place].filter(Boolean);
}

export interface SourceInfo { siglum: string; row: Meta }

/** Reads a field of a source: the Monodi field, or the CM column of the source table (`custom` of an imported source keeps them). */
export function sourceField(s: Meta, name: string, lower = name.toLowerCase()): string {
  const extra = s['custom'] ?? s['additionalData'] ?? {};
  return clean(s[name]) || clean(s[lower]) || clean(extra[name]) || clean(extra[name.replace(/ /g, '_')]);
}

export function lines(value: string): string[] { return value.split(/[\n;]+/).map(x => x.trim()).filter(Boolean); }

/**
 * The rows of the metadata table of a source page: the generic entries of the specification in its order, then the links.
 * `entries`: the entries of the mapping specification (id, entity, level, monodi field names).
 */
export function sourceRows(s: Meta, entries: { id: string; entity: string; level: number }[], level: number, defaultTextLanguage: string): FactRow[] {
  const value = (id: string): string[] => {
    const m = (...names: string[]) => names.map(n => clean(s[n])).filter(Boolean);
    switch (id) {
      case 'src.siglum': return m('quellensigle');
      case 'src.library_place': return m('bibliotheksort');
      case 'src.library': return m('bibliothek');
      case 'src.shelfmark': return m('bibliothekssignatur');
      case 'src.cantus_siglum': return [sourceField(s, 'cantus_siglum')].filter(Boolean);
      case 'src.type': return [clean(s['quellentyp']), sourceField(s, 'Quellentyp 2')].filter(Boolean);
      case 'src.order': return m('ordenstradition');
      case 'src.origin_place': return [clean(s['herkunftsort']) || sourceField(s, 'Herkunftsort raw')].filter(Boolean);
      case 'src.origin_region': return m('herkunftsregion');
      case 'src.origin_institution': return m('herkunftsinstitution');
      case 'src.date_text': return [clean(s['datierung']) || sourceField(s, 'Datierung raw')].filter(Boolean);
      case 'src.local_images': return lines(sourceField(s, 'Local images'));
      case 'src.print_catalogue': return lines(sourceField(s, 'Print catalogue not included in previous'));
      case 'src.literature': return lines(sourceField(s, 'Other important literature'));
      case 'src.language': return defaultTextLanguage ? [defaultTextLanguage] : [];
      default: return [];
    }
  };
  const rows: FactRow[] = [];
  for (const e of entries) {
    if (e.entity !== 'source' || !SOURCE_LABELS[e.id] || e.level > level) continue;
    const texts = value(e.id);
    if (texts.length) rows.push([SOURCE_LABELS[e.id][0], texts.map(valueHtml).join('<br/>'), SOURCE_LABELS[e.id][1]]);
  }
  const manifests = [...new Set([clean(s['iiifManifestUrl']), sourceField(s, 'Manifest'), sourceField(s, 'Manifest2')].filter(Boolean))];
  if (manifests.length) rows.push(['relation · hasReproduction', manifests.map(valueHtml).join('<br/>'), 'IIIF manifests']);
  const online = [...new Set(lines(sourceField(s, 'Online catalogue')))];
  if (online.length) rows.push(['bibl · catalogue-online', online.map(valueHtml).join('<br/>'), 'Online catalogue']);
  return rows;
}

const PART_OF_CENTURY: [string, number][] = [['anfang', 0.1], ['1. viertel', 0.125], ['1. hälfte', 0.25], ['2. viertel', 0.375], ['mitte', 0.5], ['3. viertel', 0.625],
  ['2. hälfte', 0.75], ['4. viertel', 0.875], ['ende', 0.9]];

/** A number to sort sources by date: the century of the first date plus the part of it; null if the text names no century. */
export function dateSortKey(text: string): number | null {
  const m = /(\d{1,2})\s*\.?\s*Jh/.exec(text ?? '');
  if (!m) return null;
  let rest = text.slice(m.index + m[0].length).toLowerCase();
  rest = rest.split(/[–-]\s*\d{1,2}\s*\.?\s*Jh/)[0];
  const part = PART_OF_CENTURY.find(([k]) => rest.slice(0, 20).includes(k))?.[1] ?? 0.5;
  return parseInt(m[1], 10) + part;
}

// --------------------------------------------------------------------------- CSV files

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV as Python `csv.DictWriter` writes it: header row, `\n` line ends, quotes only where needed. */
export function csv(columns: readonly string[], rows: Record<string, unknown>[]): string {
  return [columns.join(','), ...rows.map(r => columns.map(c => csvCell(r[c])).join(','))].join('\n') + '\n';
}

export const VOLPIANO_COLUMNS = ['source_siglum', 'source_id', 'document_id', 'folder', 'folio', 'line', 'genre', 'feast', 'incipit', 'cantus_id', 'text', 'text_plain',
  'volpiano', 'pitches', 'page', 'document_uuid', 'warnings'] as const;
export const INDEX_COLUMNS = ['source_id', 'siglum', 'library', 'place', 'shelfmark', 'dating', 'origin_place', 'type', 'documents', 'editors', 'manuscript_description'] as const;

export interface Melody { volpiano: string; pitches: string; text: string; text_plain: string; warnings: string[] }

/** One row of `sources/volpiano.csv` (and of the Volpiano page) for a chant. */
export function volpianoRow(siglum: string, sid: string, dname: string, d: Meta, melody: Melody) {
  const extra = extraOf(d);
  return {
    source_siglum: siglum, source_id: sid, document_id: clean(d['dokumenten_id']) || dname, folder: dname, folio: clean(d['foliostart']), line: clean(d['zeilenstart']),
    genre: joinNonEmpty(clean(d['gattung1']), clean(d['gattung2'])), feast: joinNonEmpty(clean(d['festtag']), clean(d['feier'])), incipit: clean(d['textinitium']),
    cantus_id: clean(extra['Cantus_ID']), text: melody.text, text_plain: melody.text_plain, volpiano: melody.volpiano, pitches: melody.pitches,
    page: `sources/${sid}/documents/${dname}/index.html`, document_uuid: String(d['id'] ?? ''), warnings: [...new Set(melody.warnings)].join('; ') };
}

// --------------------------------------------------------------------------- Volpiano details

const NORMAL = '89abcdefghjklmnopqrs', LIQUESCENT = ')ABCDEFGHJKLMNOPQRS';

/** The pitch letters of a Volpiano string, liquescents as their plain letter: `1---ab-c--d7e---` gives `abcde`. */
export function pitchLetters(volpiano: string): string {
  let out = '';
  for (const ch of volpiano) {
    const l = LIQUESCENT.indexOf(ch);
    if (l >= 0) out += NORMAL[l + 1]; else if (NORMAL.includes(ch)) out += ch;
  }
  return out;
}

function lineContainers(c: any): any[] {
  if (!c) return [];
  if (c.kind === 'ZeileContainer') return [c];
  if (['RootContainer', 'FormteilContainer', 'MiscContainer'].includes(c.kind)) return (c.children ?? []).flatMap(lineContainers);
  return [];
}

/** (syllabified, plain) sung text of a document: `Ky-ri-e e-lei-son` and `Kyrie eleison`. A syllable whose text ends with `-` continues the word. */
export function chantText(root: any): [string, string] {
  const words: string[][] = [[]];
  for (const line of lineContainers(root)) {
    for (const part of line.children ?? []) {
      if (part.kind !== 'Syllable') continue;
      const text = String(part.text ?? '').trim();
      if (!text) continue;
      words[words.length - 1].push(text.replace(/-+$/, ''));
      if (!text.endsWith('-')) words.push([]);
    }
  }
  const w = words.filter(x => x.length);
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  return [norm(w.map(x => x.join('-')).join(' ')), norm(w.map(x => x.join('')).join(' '))];
}
