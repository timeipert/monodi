/**
 * The place and date of a source as the list of sources uses them: a column text, a filter and a search term.
 *
 * What is it for? The list (page Sources) finds sources by the words in their columns. The catalogue texts are
 * written in many ways ("St. Lambrecht", "Sankt Lambrecht", "Ende 12. Jh.", "s. XII ex."), so a word match misses
 * sources that mean the same. This module reads the place and the date of a source (the stored structured value if
 * there is one, else the parser's reading of the text) and compares what a person types after the same reading:
 * a place typed in a filter matches every source whose place is at or around it, a date typed in a filter matches
 * every source whose date can fall into it.
 *
 * Who is it for? `sources-overview.component.ts` (columns "Place (read)" and "Date (read)", the filter under each
 * heading, the search field). The map and time view (`place-date-lab.component.ts`) uses the same reading.
 *
 * How is it checked? `list-reading.spec.ts`.
 */

import type { Source } from '../api.service';
import { FuzzyDate, overlapWithWindow, parseDate } from './date-parse';
import { FuzzyPlace, distanceKm, membership, pointInPolygon } from './geo';
import { buildRows } from './lab-data';
import { parsePlace } from './place-parse';

/** The reading of one source. */
export interface ListReading {
  place: FuzzyPlace | null;
  date: FuzzyDate | null;
}

const readings = new WeakMap<Source, ListReading>();

/** The stored structured place and date of the source, or else what the parser reads from its texts. Cached per source object. */
export function readingOf(source: Source): ListReading {
  let r = readings.get(source);
  if (!r) {
    const row = buildRows([source])[0];
    r = { place: row.place, date: row.date };
    readings.set(source, r);
  }
  return r;
}

/** Column text of the place: its name, with "(area)" or "(region)" where it is not a single place. */
export function placeText(r: ListReading): string {
  const p = r.place;
  if (!p) return '';
  return p.kind === 'point' ? p.label : `${p.label} (${p.kind})`;
}

/** Column text of the date: the likely span, "1176–1200"; an open end reads "before 1350" or "after 1200". */
export function dateText(r: ListReading): string {
  const d = r.date;
  if (!d) return '';
  if (d.earliest === null) return `before ${d.coreTo}`;
  if (d.latest === null) return `after ${d.coreFrom}`;
  return d.coreFrom === d.coreTo ? String(d.coreFrom) : `${d.coreFrom}–${d.coreTo}`;
}

/** The century of the likely span, "12th century", or "12th–13th century" for a span that reaches into two. */
export function centuryText(d: FuzzyDate): string {
  const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
  const to = Math.ceil(d.coreTo / 100);
  const from = Math.min(to, Math.floor(d.coreFrom / 100) + 1);
  return from === to ? `${ordinal(to)} century` : `${ordinal(from)}–${ordinal(to)} century`;
}

/** True when the place of a source is at or around the place that was typed (or the typed region contains it). */
function placeNear(q: FuzzyPlace, p: FuzzyPlace): boolean {
  if (q.polygon) return pointInPolygon(q.polygon, p.lat, p.lon) || (!!p.polygon && pointInPolygon(p.polygon, q.lat, q.lon));
  if (q.kind === 'point') {
    if (p.kind === 'point') return distanceKm(p.lat, p.lon, q.lat, q.lon) <= p.outerKm + q.outerKm;
    return membership(p, q.lat, q.lon) > 0;
  }
  // a typed region (circle): the source's place touches it
  if (p.polygon) return pointInPolygon(p.polygon, q.lat, q.lon) || distanceKm(p.lat, p.lon, q.lat, q.lon) <= q.outerKm;
  return distanceKm(p.lat, p.lon, q.lat, q.lon) <= p.outerKm + q.outerKm;
}

/**
 * A test for sources whose place is at or around the place named in `text`, or `null` when the text is no place
 * the parser knows. "Sankt Gallen" and "St. Gallen" give the same test.
 */
export function placeMatcher(text: string): ((r: ListReading) => boolean) | null {
  const q = parsePlace(text)?.place;
  if (!q) return null;
  return (r) => !!r.place && placeNear(q, r.place);
}

/**
 * A test for sources whose date can fall into the dates named in `text` ("1150", "1150-1250", "12. Jh."), or `null`
 * when the text is no date. The outer limits of a source count: a source dated "ca. 1200" matches a filter for 1190.
 */
export function dateMatcher(text: string): ((r: ListReading) => boolean) | null {
  const q = parseDate(text);
  if (!q) return null;
  return (r) => !!r.date && overlapWithWindow(r.date, q.coreFrom, q.coreTo) !== 'none';
}

/** A search word that is a year or a span of years ("1180", "1150-1250"): safe to read as a date on its own. */
const YEAR_WORD = /^\d{3,4}([-–/]\d{2,4})?$/;
/** A phrase that names a century in some way; only then is a whole search phrase read as a date. */
const CENTURY_PHRASE = /\b(jh|jhd|jahrhundert|saec|saeculum|century|cent|siecle|siècle|sec)\b|\bs\.\s*[ivxl]+\b/i;

/**
 * The test of the search field. Every word must be found in the row's texts, or be a year that the date can fall into.
 * A phrase that is a place ("Sankt Gallen") or names a century ("Ende 12. Jh.") also matches by its reading.
 */
export function searchMatcher(query: string): (r: ListReading, rowText: string) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const wordTests = words.map((w) => {
    const dm = YEAR_WORD.test(w) ? dateMatcher(w) : null;
    return (r: ListReading, rowText: string) => rowText.includes(w) || (dm ? dm(r) : false);
  });
  const phrase = query.trim();
  // a place phrase stands alone: a digit means the person also asks for a year or a siglum, which the words test
  const pm = words.length && words.length <= 4 && !/\d/.test(phrase) ? placeMatcher(phrase) : null;
  const dm = words.length && CENTURY_PHRASE.test(phrase) ? dateMatcher(phrase) : null;
  return (r, rowText) => wordTests.every((t) => t(r, rowText)) || !!pm?.(r) || !!dm?.(r);
}
