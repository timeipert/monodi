/**
 * The static pages of the dataset (index, a page per source, per part of a book and per chant), written as strings.
 *
 * What it is for: the browser generator of the dataset edition writes the same pages as the Python writer of the Corpus Monodicum dataset
 * (`src/cmhub/site.py` in the repository CM-hub, branch `dataset/site-design`). This file is a line-by-line port of that module, so that the
 * pages of both writers are identical for the same input; `scripts/dataset-edition-parity.mjs` compares them byte by byte.
 * Who it is for: whoever changes the look of the pages. Change `site.py` and this file together, then run the parity check.
 *
 * The functions take finished data (labels, values, lists of chants) and know nothing of the Monodi data model; `build.ts` prepares it.
 * They need no DOM, so the same code runs in a Web Worker, in the app and in Node.
 * The pages are well-formed XML in a `.html` file (XHTML syntax), have no script, and every link is relative: they work from a folder.
 */
import { FONT_CSS, SITE_CSS } from './site-css.generated';

export const FONT_FILES = ['CrimsonText-Regular.ttf', 'CrimsonText-Italic.ttf', 'CrimsonText-Bold.ttf'] as const;
export const SITE_DIR = 'site';
export const FONT_LICENCE = 'OFL-CrimsonText.txt';
export const HOME = 'Home';

/** The style sheet; the `@font-face` rules only if the font files are part of the dataset. */
export function css(withFonts: boolean): string {
  return (withFonts ? FONT_CSS : '') + SITE_CSS;
}

/** Python `html.escape(text, quote=True)`. */
export function esc(text: unknown): string {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

const SAFE = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.-~/#:@?=&'.split(''));
const utf8 = new TextEncoder();

/** A relative link, percent-encoded as Python `urllib.parse.quote(path, safe="/#:@?=&.-_~")` does (names keep umlauts: `Mü_5539` is `M%C3%BC_5539`). */
export function href(path: string): string {
  let out = '';
  for (const ch of path) {
    if (SAFE.has(ch)) { out += ch; continue; }
    for (const b of utf8.encode(ch)) out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

export function link(path: string, text: string, attrs = ''): string {
  return `<a href="${href(path)}"${attrs}>${esc(text)}</a>`;
}

/** A value of a table: a web address becomes a link, everything else is text. */
export function valueHtml(text: string): string {
  const t = String(text).trim();
  return /^https?:\/\/\S+$/.test(t) ? `<a href="${esc(t)}">${esc(t)}</a>` : esc(t);
}

function langAttr(lang?: string | null): string { return lang ? ` lang="${esc(lang)}"` : ''; }

/** Python `casefold` as far as the data needs it. */
export function casefold(s: string): string { return s.toLowerCase().replace(/ß/g, 'ss'); }

/** Python string comparison (by code point). */
function cmp(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }

export type Crumb = [path: string, label: string];

/**
 * One page. `depth`: how many folders below the dataset root (for the style sheet); `crumbs`: the navigation, the last one is the page itself
 * (path ''); `headExtra`: a `<style>` block of the page (the rules of its filter); `footer`: html of the page footer.
 */
export function page(title: string, depth: number, crumbs: Crumb[], body: string, opts: { lang?: string; headExtra?: string; footer?: string } = {}): string {
  const items = crumbs.map(([path, label]) => path ? `<li>${link(path, label)}</li>` : `<li aria-current="page">${esc(label)}</li>`).join('');
  const bar = crumbs.length ? `<header class="bar"><div><nav class="crumbs" aria-label="Breadcrumb"><ol>${items}</ol></nav></div></header>` : '';
  return '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="' + esc(opts.lang ?? 'en') + '"><head><meta charset="utf-8"/>'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"/><title>' + esc(title) + '</title>'
    + `<link rel="stylesheet" href="${'../'.repeat(depth)}${SITE_DIR}/site.css"/>${opts.headExtra ?? ''}</head><body>`
    + `<a class="skip" href="#main">Skip to content</a>${bar}<main id="main">${body}</main>`
    + `<footer><div>${opts.footer ?? ''}</div></footer></body></html>\n`;
}

function plainLength(fragment: string): number { return [...fragment.replace(/<[^>]+>/g, '')].length; }

/** A row of a list of facts: key, html of the value, plain meaning of the key, language of the value. */
export type FactRow = [key: string, value: string, meaning?: string, lang?: string];

/** A list of facts. The meaning is the label, the key (the name of the MEI element that carries the value) stands next to it in small type. */
export function facts(rows: FactRow[], allWide = false): string {
  const out = ['<dl class="facts">'];
  for (const [key, value, meaning = '', lang = ''] of rows) {
    const label = meaning ? `${esc(meaning)}<code>${esc(key)}</code>` : `<code>${esc(key)}</code>`;
    const wide = allWide || plainLength(value) > 70 ? ' class="wide"' : '';
    out.push(`<div${wide}><dt>${label}</dt><dd${langAttr(lang)}>${value}</dd></div>`);
  }
  return out.join('') + '</dl>';
}

export interface TableOptions {
  head: string[];
  numeric?: number[];
  rowClasses?: string[];
  firstRowIds?: Map<number, string>;
  caption?: string;
  columnLang?: Record<number, string>;
  columnClass?: Record<number, string>;
}

/** A table of columns; each row is an array of html cells. */
export function table(rows: string[][], o: TableOptions): string {
  const numeric = o.numeric ?? [], columnLang = o.columnLang ?? {}, columnClass = o.columnClass ?? {};
  const cls = (i: number): string => {
    const names = [numeric.includes(i) ? 'n' : '', columnClass[i] ?? ''].filter(Boolean).join(' ');
    return names ? ` class="${names}"` : '';
  };
  const out = ['<table>' + (o.caption ? `<caption class="vh">${esc(o.caption)}</caption>` : '')
    + '<thead><tr>' + o.head.map((h, i) => `<th scope="col"${cls(i)}>${esc(h)}</th>`).join('') + '</tr></thead><tbody>'];
  rows.forEach((row, k) => {
    const attrs = (o.rowClasses?.[k] ? ` class="${o.rowClasses[k]}"` : '') + (o.firstRowIds?.has(k) ? ` id="${o.firstRowIds.get(k)}"` : '');
    out.push(`<tr${attrs}>` + row.map((c, i) => `<td${cls(i)}${c ? langAttr(columnLang[i]) : ''}>${c}</td>`).join('') + '</tr>');
  });
  return out.join('') + '</tbody></table>';
}

/** A wide table in a box that scrolls sideways on a small screen; the box takes the keyboard focus so that it can be scrolled without a mouse. */
export function scroll(tableHtml: string, label: string): string {
  return `<div class="scroll" role="region" aria-label="${esc(label)}" tabindex="0">${tableHtml}</div>`;
}

/** `files`: relative path, label, what it is; the explanation stands under the link. */
export type FileLink = [path: string, label: string, what: string];

export function filesList(files: FileLink[]): string {
  return '<ul class="files">' + files.map(([p, label, what]) => `<li><a href="${href(p)}">${esc(label)}</a><span>${esc(what)}</span></li>`).join('') + '</ul>';
}

/**
 * A filter without a script: a group of radio buttons above the table, a CSS rule per choice. Returns [style block, html].
 * `options`: (label, number of rows) per choice; the rows of choice i carry the class `<name>i` (set by the caller).
 */
export function filterBlock(name: string, options: [string, number][], rowsHtml: string, unit: string, legend = 'Filter'): [string, string] {
  const region = `Table of ${unit}`;
  if (options.length < 2) return ['', scroll(rowsHtml, region)];
  const rules = options.map((_, i) => `.filter:has(#${name}${i}:checked) tbody tr:not(.${name}${i}){display:none}`);
  const choices = [`<label><input type="radio" name="${name}" id="${name}-all" checked="checked"/><span>All</span></label>`];
  options.forEach(([label, n], i) => choices.push(`<label><input type="radio" name="${name}" id="${name}${i}"/><span>${esc(label)} <small>${n}</small></span></label>`));
  return ['<style>' + rules.join('') + '</style>',
    '<div class="filter"><fieldset class="chips"><legend>' + esc(legend) + '</legend><div>' + choices.join('') + '</div></fieldset>'
    + scroll(rowsHtml, region) + `<p class="shown"><b></b> ${esc(unit)} shown</p></div>`];
}

/** The most frequent values (each row may have several), at most `limit`, most frequent first; those with fewer than `minimum` rows are left out. */
export function choices(values: string[][], limit: number, minimum = 1): string[] {
  const counts = new Map<string, number>();
  for (const row of values) for (const v of new Set(row)) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= minimum).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, limit).map(([v]) => v);
}

export function footerHtml(_datasetTitle: string, depth: number): string {
  const up = '../'.repeat(depth);
  return `<a href="${up}LICENSE.txt">Licence</a> · <a href="${up}README.md">README</a> · <a href="${up}${SITE_DIR}/volpiano.html">Melodies as Volpiano</a>`;
}

/** The sections of a page as links. */
export function toc(entries: [string, string][]): string {
  return '<nav class="toc" aria-label="On this page"><ul>' + entries.map(([t, label]) => `<li><a href="${href(t)}">${esc(label)}</a></li>`).join('') + '</ul></nav>';
}

export function metaList(items: string[]): string {
  return items.some(Boolean) ? '<ul class="meta">' + items.filter(Boolean).map(b => `<li>${esc(b)}</li>`).join('') + '</ul>' : '';
}

export const SORTS: [key: string, label: string, file: string][] = [
  ['siglum', 'Siglum', 'index.html'], ['library', 'Library', `${SITE_DIR}/by-library.html`], ['date', 'Date', `${SITE_DIR}/by-date.html`],
  ['chants', 'Number of chants', `${SITE_DIR}/by-chants.html`]];

export interface SiteSource {
  path: string; siglum: string; library: string; shelfmark: string; dating: string; dateKey: number | null; type: string; chants: number;
  kinds: string[]; notation: string;
}

/** `path` relative to a page in folder `start` ('' is the root); both are paths from the dataset root. */
export function relativeTo(name: string, start: string): string {
  const from = start ? start.split('/').filter(Boolean) : [], to = name.split('/');
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/');
}

/** The start page and its other orders: {path: html}. */
export function indexPages(title: string, intro: string, sources: SiteSource[], files: FileLink[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, , name] of SORTS) out[name] = indexPage(title, intro, sources, files, key);
  return out;
}

function indexPage(title: string, intro: string, sources: SiteSource[], files: FileLink[], order: string): string {
  const inside = order !== 'siglum';
  const up = inside ? '../' : '';
  let ordered = [...sources];
  if (order === 'library') ordered.sort((a, b) => cmp(casefold(a.library), casefold(b.library)) || cmp(casefold(a.siglum), casefold(b.siglum)));
  else if (order === 'date') ordered.sort((a, b) => Number(a.dateKey === null) - Number(b.dateKey === null) || (a.dateKey ?? 0) - (b.dateKey ?? 0) || cmp(casefold(a.siglum), casefold(b.siglum)));
  else if (order === 'chants') ordered.sort((a, b) => b.chants - a.chants || cmp(casefold(a.siglum), casefold(b.siglum)));
  const kinds = choices(sources.map(s => s.kinds), 10, 3);
  const rows: string[][] = [], classes: string[] = [], ids = new Map<number, string>(), seen = new Set<string>();
  ordered.forEach((s, k) => {
    rows.push([link(up + s.path, s.siglum), esc(s.library), esc(s.shelfmark), esc(s.dating), esc(s.type), String(s.chants),
      s.notation ? link(up + s.notation, 'view', ` aria-label="Notation documentation of ${esc(s.siglum)}"`) : '']);
    classes.push([...new Set(s.kinds)].filter(x => kinds.includes(x)).map(x => `k${kinds.indexOf(x)}`).join(' '));
    const letter = [...s.siglum][0]?.toUpperCase() ?? '';
    if (order === 'siglum' && letter && !seen.has(letter)) {
      seen.add(letter);
      ids.set(k, 'letter-' + (/^[\p{L}\p{N}]$/u.test(letter) ? letter : 'x'));
    }
  });
  const options = kinds.map((kind): [string, number] => [kind, sources.filter(s => s.kinds.includes(kind)).length]);
  const [style, block] = filterBlock('k', options, table(rows, {
    head: ['Siglum', 'Library', 'Shelfmark', 'Dating', 'Source type', 'Chants', 'Notation documentation'], numeric: [5], rowClasses: classes, firstRowIds: ids,
    caption: 'Sources', columnLang: { 1: '', 3: 'de', 4: 'de' } }), 'sources', 'Kind of book');
  const target = (name: string) => relativeTo(name, inside ? SITE_DIR : '');
  const sortbar = '<nav class="sortbar" aria-label="Order of the sources"><b>Order</b>' + SORTS.map(([key, label, name]) =>
    key === order ? `<a href="${target(name)}" aria-current="page">${esc(label)}</a>` : `<a href="${target(name)}">${esc(label)}</a>`).join('') + '</nav>';
  let letters = '';
  if (order === 'siglum' && ids.size > 1) {
    letters = '<nav class="letters" aria-label="First letter of the siglum"><b>Jump to</b>' + [...ids.values()].map(i => `<a href="#${i}">${i.slice(7).toUpperCase()}</a>`).join('') + '</nav>';
  }
  const total = sources.reduce((n, s) => n + s.chants, 0);
  const withNotation = sources.filter(s => s.notation).length;
  const body = `<h1>${esc(title)}</h1><p class="lead">${esc(intro)}</p>`
    + metaList([`${sources.length} sources`, `${total} chants`, `${withNotation} notation documentations`])
    + toc([['#sources', 'Sources'], [`${up}${SITE_DIR}/volpiano.html`, 'Melodies as Volpiano'], ['#data', 'Documentation and data']])
    + `<h2 id="sources">Sources</h2>${sortbar}${letters}${block}`
    + '<h2 id="data">Documentation and data</h2>' + filesList(files.map(([p, label, what]): FileLink => [up + p, label, what]));
  const labelOf = Object.fromEntries(SORTS.map(([k, l]) => [k, l.toLowerCase()]));
  const crumbs: Crumb[] = inside ? [[`${up}index.html`, HOME], ['', 'Sources by ' + labelOf[order]]] : [];
  return page(title, inside ? 1 : 0, crumbs, body, { headExtra: style, footer: footerHtml(title, inside ? 1 : 0) });
}

export interface ChantEntry {
  /** relative to the source folder */
  path: string; id: string; folio: string; line: string; incipit: string; genre: string; genre1: string; feast: string; extra: Record<string, string>;
}

/** The chants of a source (or of a part of it) in a table with a filter by genre: [style block, html]. `up`: the way from the page to the source folder. */
export function chantTable(chants: ChantEntry[], extraOrder: readonly string[] = [], up = '', caption = 'Chants'): [string, string] {
  const present = new Set(chants.flatMap(c => Object.keys(c.extra)));
  const optional = extraOrder.filter(l => present.has(l));
  const genres = choices(chants.map(c => c.genre1 ? [c.genre1] : []), 24);
  const rows = chants.map(c => [link(up + c.path, c.id), esc(c.folio), esc(c.line), esc(c.incipit), esc(c.genre), esc(c.feast), ...optional.map(l => esc(c.extra[l] ?? ''))]);
  const classes = chants.map(c => genres.includes(c.genre1) ? `g${genres.indexOf(c.genre1)}` : '');
  return filterBlock('g', genres.map((g): [string, number] => [g, chants.filter(c => c.genre1 === g).length]),
    table(rows, { head: ['Chant', 'Folio', 'Line', 'Incipit', 'Genre', 'Feast', ...optional], numeric: [2], rowClasses: classes, caption, columnLang: { 3: 'la', 4: 'de', 5: 'de' } }), 'chants', 'Genre');
}

export interface PartEntry { path: string; folios: string; label: string; chants: number }

export interface SourcePage {
  title: string; subtitle: string; metadata: FactRow[]; descriptionHtml: string; chants: ChantEntry[]; files: FileLink[]; datasetTitle: string;
  extraOrder?: readonly string[]; badges?: string[]; notationLink?: string; parts?: PartEntry[];
}

export function sourcePage(p: SourcePage): string {
  const [style, block] = chantTable(p.chants, p.extraOrder ?? [], '', `Chants of ${p.title}`);
  const sections: [string, string][] = [['#metadata', 'Metadata'], ['#files', 'Files']];
  if (p.parts?.length) sections.push(['#parts', 'Parts of the book']);
  if (p.descriptionHtml) sections.push(['#description', 'Description']);
  if (p.notationLink) sections.push(['notation/index.html', 'Notation documentation']);
  sections.push(['#chants', 'Chants']);
  let partsHtml = '';
  if (p.parts?.length) {
    const rows = p.parts.map(x => [link(x.path, 'f. ' + x.folios), esc(x.label), String(x.chants)]);
    partsHtml = '<h2 id="parts">Parts of the book</h2><p class="note">The sections that the content table of the description names; each page lists the chants '
      + 'of this dataset on those folios.</p>' + scroll(table(rows, { head: ['Folios', 'Content', 'Chants'], numeric: [2], caption: `Parts of ${p.title}`, columnLang: { 1: 'de' } }), 'Table of the parts of the book');
  }
  const body = `<h1>${esc(p.title)}</h1><p class="lead">${esc(p.subtitle)}</p>` + metaList(p.badges ?? []) + toc(sections)
    + '<h2 id="metadata">Metadata</h2>' + facts(p.metadata)
    + '<h2 id="files">Files</h2>' + filesList(p.files)
    + partsHtml
    + (p.descriptionHtml ? '<h2 id="description">Description</h2><p class="note">Links lead to the pages of this dataset where it has the chant or the part; '
      + '<span aria-hidden="true">↗</span> leads to the same place on corpus-monodicum.de.</p>' + p.descriptionHtml : '')
    + `<h2 id="chants">Chants (${p.chants.length})</h2>` + block;
  return page(p.title, 2, [['../../index.html', HOME], ['', p.title]], body, { headExtra: style, footer: footerHtml(p.datasetTitle, 2) });
}

export type Neighbour = [path: string, label: string] | null;

function pager(previous: Neighbour, following: Neighbour, label: string): string {
  if (!previous && !following) return '';
  return `<nav class="pager" aria-label="${esc(label)}"><ul><li>` + (previous ? link(previous[0], previous[1], ' rel="prev"') : '') + '</li><li>'
    + (following ? link(following[0], following[1], ' rel="next"') : '') + '</li></ul></nav>';
}

/** A part of a book (a section of the content table of the source description, e.g. `f. 1–215v Missale mit Tropen`): the chants on those folios. */
export function partPage(sourceTitle: string, folios: string, label: string, chants: ChantEntry[], datasetTitle: string, extraOrder: readonly string[] = [], online = '',
                         previous: Neighbour = null, following: Neighbour = null): string {
  const title = `${sourceTitle}, f. ${folios}`;
  const [style, block] = chantTable(chants, extraOrder, '../../', `Chants of ${title}`);
  const body = `<h1>${esc(title)}</h1>` + (label ? `<p class="lead" lang="de">${esc(label)}</p>` : '')
    + metaList([`${chants.length} chants in this dataset`, `part of ${sourceTitle}`]) + pager(previous, following, 'Neighbouring parts')
    + (chants.length ? block : '<p class="note">This dataset has no chant on these folios.</p>')
    + (online ? `<p class="note">The same selection on corpus-monodicum.de: <a href="${esc(online)}">search for f. ${esc(folios)}</a>.</p>` : '');
  return page(title, 4, [['../../../../index.html', HOME], ['../../index.html', sourceTitle], ['', `f. ${folios}`]], body, { headExtra: style, footer: footerHtml(datasetTitle, 4) });
}

export interface ChantPage {
  title: string; sourceTitle: string; metadata: FactRow[]; svg: string | null; files: FileLink[]; previous: Neighbour; following: Neighbour; datasetTitle: string;
  summary?: string[]; incipit?: string; volpiano?: { text: string; volpiano: string } | null; online?: string;
}

export function chantPage(p: ChantPage): string {
  const pg = pager(p.previous, p.following, 'Neighbouring chants');
  const altId = 'chant-text';
  let music: string;
  if (p.svg) {
    const svg = p.svg.replace(/^<svg\b/, `<svg role="img" aria-label="Notation of ${esc(p.title)}"` + (p.volpiano ? ` aria-describedby="${altId}"` : ''));
    music = `<figure class="notation">${svg}</figure>`;
  } else {
    music = '<p class="note">No picture: the notation of this chant could not be drawn (the chant has no notes, or the drawing failed).</p>';
  }
  const melody = p.volpiano
    ? `<div id="${altId}">` + facts([['text', esc(p.volpiano.text) || '–', 'Sung text, by syllables', 'la'],
      ['volpiano', `<span class="vp">${esc(p.volpiano.volpiano)}</span>`, 'Melody as Volpiano']], true) + '</div>' : '';
  const body = `<h1>${esc(p.title)}</h1>` + (p.incipit ? `<p class="lead"><i lang="la">${esc(p.incipit)}</i></p>` : '') + metaList(p.summary ?? []) + pg
    + '<h2 id="notation">Notation</h2>' + music + melody
    + '<h2 id="metadata">Metadata</h2>' + facts(p.metadata)
    + '<h2 id="files">Files</h2>' + filesList(p.files)
    + (p.online ? `<p class="note">This chant on corpus-monodicum.de: <a href="${esc(p.online)}">${esc(p.online)}</a></p>` : '') + pg;
  return page(p.title, 4, [['../../../../index.html', HOME], ['../../index.html', p.sourceTitle], ['', p.title]], body, { footer: footerHtml(p.datasetTitle, 4) });
}

export interface VolpianoRow {
  source_siglum: string; source_id: string; document_id: string; folder: string; folio: string; line: string; genre: string; feast: string; incipit: string;
  cantus_id: string; text: string; text_plain: string; volpiano: string; pitches: string; page: string; document_uuid: string; warnings: string;
}

/** All chants with their melody as Volpiano, in one table that the search of the browser can read (Ctrl+F or ⌘F). The page lives in `site/`. */
export function volpianoPage(rows: VolpianoRow[], datasetTitle: string, csvPath: string): string {
  const cells = rows.map(r => [link('../' + r.page, r.document_id), esc(r.source_siglum), esc(r.folio), esc(r.genre), esc(r.incipit), esc(r.volpiano), esc(r.pitches)]);
  const intro = 'Every chant of the dataset with its melody in Volpiano, the letter notation of the Cantus Database: one letter per pitch '
    + '(8 9 a b c … s for F to d″, c is middle C), letters written together form a ligature, - separates neumes, -- syllables, --- words, '
    + '7 marks a line break. The column Pitches holds the letters alone, without any separators, so that a melodic pattern is found '
    + 'whatever the neume and syllable boundaries are.';
  const how = 'To search, use the find function of the browser (Ctrl+F, on a Mac ⌘F) and type a pattern, for example ghgfg for a turn around g, '
    + 'or a word of an incipit. The same data, with the full text of each chant, is the file ';
  const body = `<h1>Melodies as Volpiano</h1><p class="lead">${esc(intro)}</p><p class="note">${esc(how)}<a href="${href('../' + csvPath)}">${esc(csvPath)}</a> `
    + '(comma-separated, UTF-8), which a spreadsheet or a script can read.</p>'
    + metaList([`${rows.length} chants`])
    + scroll(table(cells, { head: ['Chant', 'Source', 'Folio', 'Genre', 'Incipit', 'Volpiano', 'Pitches'], caption: 'Melodies of all chants as Volpiano',
      columnLang: { 3: 'de', 4: 'la' }, columnClass: { 5: 'vp', 6: 'vp' } }), 'Table of the melodies');
  return page(`Melodies as Volpiano · ${datasetTitle}`, 1, [['../index.html', HOME], ['', 'Melodies as Volpiano']], body, { footer: footerHtml(datasetTitle, 1) });
}

// --------------------------------------------------------------------------- folios and the content table of a description

const CM_DOCUMENT = /^https?:\/\/(?:www\.)?corpus-monodicum\.de\/d\/([0-9a-fA-F-]{36})\/?$/;
const CM_SEARCH = /^https?:\/\/(?:www\.)?corpus-monodicum\.de\/search\//;

/** (siglum, folio interval) of a link of the content table of a description: a search of corpus-monodicum.de for the chants of one source on some folios. */
export function searchPart(url: string): [string, string] | null {
  if (!CM_SEARCH.test(url)) return null;
  let query: unknown;
  try {
    const q = new URL(url).searchParams.get('query');
    query = JSON.parse(q ?? '[]');
  } catch { return null; }
  if (!Array.isArray(query)) return null;
  const values: Record<string, string> = {};
  for (const e of query) if (e && typeof e === 'object') values[String((e as any).uri ?? '').split('/').pop() ?? ''] = String((e as any).value ?? '').trim();
  const siglum = values['documentQuelle_id'] ?? '', interval = values['documentFolioInterval'] ?? '';
  delete values['documentQuelle_id']; delete values['documentFolioInterval'];
  if (!siglum || !interval || Object.values(values).some(Boolean)) return null;
  return [siglum, interval];
}

const FOLIO = /^\s*(\d+)\s*([a-z]?)\s*([rv]?)/i;

/** A number to compare folios: `12` and `12r` are 24, `12v` is 25; a column letter does not change it. null if the text does not start with a folio number. */
export function folioKey(text: string): number | null {
  const m = FOLIO.exec(text ?? '');
  if (!m) return null;
  const side = m[3].toLowerCase() || (/^\s*\d+\s*[a-z]?\s*v/i.test(text) ? 'v' : '');
  return parseInt(m[1], 10) * 2 + (side === 'v' ? 1 : 0);
}

/** (first, last) folio key of an interval such as `1-215v` or `13v–120`; a page without side means both sides at the end. */
export function folioRange(interval: string): [number, number] | null {
  const parts = interval.trim().split(/\s*[-–]\s*/);
  if (parts.length < 2) return null;
  const first = folioKey(parts[0]), second = folioKey(parts.slice(1).join('-'));
  if (first === null || second === null) return null;
  const last = /[rv]\s*$/i.test(parts.slice(1).join('-')) ? second : (second | 1);
  return first <= last ? [first, last] : null;
}

/** The folder name of a part page: `1-215v` gives `f1-215v`. */
export function partSlug(interval: string): string {
  return 'f' + interval.replace(/–/g, '-').replace(/[^0-9A-Za-z]+/g, '-').replace(/^-+|-+$/g, '');
}

export const CM_DOCUMENT_PATTERN = CM_DOCUMENT;
