/**
 * Data layer of the place-and-date lab: reads the sources, decides for every source what its place and date are
 * (stored values first, then the parser), turns edits back into field values, and filters by map circle and time
 * window. Pure functions, no Angular. See `documentation/PLACE-DATE-LAB.md`.
 *
 * Where the values live. The free-text fields of a source (`herkunftsort`, `herkunftsregion`, `datierung`) are never
 * changed. The structured result is written to *custom fields* of the source, which the exports can read:
 *
 * | Custom field | Content | Standard |
 * |---|---|---|
 * | `herkunft_geo` | centre and outer radius, `geo:47.423,9.377;u=6000` | Geo URI, RFC 5870 |
 * | `herkunft_geo_core` | radius of the likely area in metres, `0` for an exact point | – |
 * | `herkunft_geo_kind` | `point` (exact), `region` (vague, circle with soft edge) or `area` (known extent, polygon with sharp edge) | – |
 * | `herkunft_geo_shape` | outline of an `area`, `{"type":"Polygon","coordinates":[[[lon,lat],…]]}`; `herkunft_geo` then holds its centroid and the distance to the farthest vertex | GeoJSON, RFC 7946 |
 * | `herkunft_region_id` | id of the entry in the region library that the outline came from | – |
 * | `herkunft_geo_cert` | `high`, `medium`, `low` | TEI `@cert` values |
 * | `herkunft_geo_label` | name of the place | – |
 * | `herkunft_geo_by` | `parser` (read from the text) or `hand` (set on the map) | – |
 * | `herkunft_wikidata` | Wikidata URI of the place, `http://www.wikidata.org/entity/Q70`, if the place has an item | Wikidata, Linked Data |
 * | `datierung_edtf` | outer limits as interval, `1171/1205`, `../1350` | EDTF (ISO 8601-2) |
 * | `datierung_edtf_core` | likely span, `1176/1200` | EDTF |
 * | `datierung_cert` | `high`, `medium`, `low` | TEI `@cert` values |
 * | `datierung_by` | `parser` or `hand` | – |
 */

import type { Source } from '../api.service';
import { FuzzyDate, DateCertainty, DatePrecision, coreToEdtf, fromEdtf, overlapWithWindow, parseDate, toEdtf } from './date-parse';
import { FuzzyPlace, PlaceCertainty, overlapWithCircle, parseGeoUri, polygonFromGeoJson, polygonToGeoJson, toGeoUri } from './geo';
import { PlaceParse, parsePlace } from './place-parse';
import { wikidataId, wikidataUri } from './wikidata';
import type { RegionDef } from './region-library';

export const FIELDS = {
  geo: 'herkunft_geo',
  geoCore: 'herkunft_geo_core',
  geoKind: 'herkunft_geo_kind',
  geoShape: 'herkunft_geo_shape',
  regionId: 'herkunft_region_id',
  geoCert: 'herkunft_geo_cert',
  geoLabel: 'herkunft_geo_label',
  geoBy: 'herkunft_geo_by',
  wikidata: 'herkunft_wikidata',
  dateOuter: 'datierung_edtf',
  dateCore: 'datierung_edtf_core',
  dateCert: 'datierung_cert',
  dateBy: 'datierung_by',
} as const;

export type Origin = 'stored' | 'parsed' | 'none';

export interface LabRow {
  id: string;
  sigle: string;
  /** What the catalogue says about the place (origin place, then origin region), joined for the parser. */
  placeText: string;
  /** What the catalogue says about the date. */
  dateText: string;
  place: FuzzyPlace | null;
  placeOrigin: Origin;
  placeParse: PlaceParse | null;
  date: FuzzyDate | null;
  dateOrigin: Origin;
  /** What the parser reads from the date text now, whether or not a stored value wins over it. */
  dateParse: FuzzyDate | null;
  /** True when the stored structured value differs from what the parser reads from the text now. */
  placeChanged: boolean;
  dateChanged: boolean;
}

const certOf = (v: string | undefined): 'high' | 'medium' | 'low' => (v === 'high' || v === 'low' ? v : 'medium');

/** The structured place stored in the custom fields of a source, or `null`. */
export function storedPlace(custom: Record<string, string> | undefined): FuzzyPlace | null {
  const geo = parseGeoUri(custom?.[FIELDS.geo] ?? '');
  if (!geo) return null;
  const coreKm = Math.max(0, (parseFloat(custom?.[FIELDS.geoCore] ?? '0') || 0) / 1000);
  const polygon = polygonFromGeoJson(custom?.[FIELDS.geoShape] ?? '');
  const kind = polygon ? 'area' : custom?.[FIELDS.geoKind] === 'region' ? 'region' : 'point';
  return {
    lat: geo.lat, lon: geo.lon, coreKm: polygon ? 0 : coreKm, outerKm: Math.max(geo.uncertaintyKm, coreKm), kind,
    certainty: certOf(custom?.[FIELDS.geoCert]), label: custom?.[FIELDS.geoLabel] ?? '',
    ...(polygon ? { polygon, regionId: custom?.[FIELDS.regionId] || undefined } : {}),
    ...(wikidataId(custom?.[FIELDS.wikidata]) ? { wikidata: wikidataId(custom?.[FIELDS.wikidata]) } : {}),
  };
}

/** The structured date stored in the custom fields of a source, or `null`. */
export function storedDate(custom: Record<string, string> | undefined, text: string): FuzzyDate | null {
  const outer = custom?.[FIELDS.dateOuter];
  if (!outer) return null;
  const r = fromEdtf(outer, custom?.[FIELDS.dateCore]);
  if (!r) return null;
  const span = r.coreTo - r.coreFrom;
  const precision: DatePrecision = r.earliest === null || r.latest === null ? 'open' : span === 0 ? 'year' : 'span';
  return { ...r, precision, circa: false, certainty: certOf(custom?.[FIELDS.dateCert]), rule: 'stored', text };
}

function samePlace(a: FuzzyPlace | null, b: FuzzyPlace | null): boolean {
  if (!a || !b) return a === b;
  if ((a.polygon?.length ?? 0) !== (b.polygon?.length ?? 0)) return false;
  return Math.abs(a.lat - b.lat) < 0.001 && Math.abs(a.lon - b.lon) < 0.001 && Math.abs(a.outerKm - b.outerKm) < 0.5 && Math.abs(a.coreKm - b.coreKm) < 0.5;
}

function sameDate(a: FuzzyDate | null, b: FuzzyDate | null): boolean {
  if (!a || !b) return a === b;
  return a.earliest === b.earliest && a.latest === b.latest && a.coreFrom === b.coreFrom && a.coreTo === b.coreTo;
}

/** One row per source. A stored value wins over the parser; `placeChanged` tells that the parser now disagrees. */
export function buildRows(sources: Source[], library: RegionDef[] = []): LabRow[] {
  return sources.map((s) => {
    const placeText = [s.herkunftsort, s.herkunftsregion].map((x) => (x ?? '').trim()).filter(Boolean).join(', ');
    const dateText = (s.datierung ?? '').trim();
    const parsedDate = parseDate(dateText);
    // an outline of the library may hold only in some years: the date of the source chooses
    const year = parsedDate ? Math.round((parsedDate.coreFrom + parsedDate.coreTo) / 2) : undefined;
    const parsedPlace = parsePlace(placeText, { library, year });
    let sp = storedPlace(s.custom);
    // the stored fields do not say that a circle was only a rough stand-in for a named region; the parser still knows
    if (sp && !sp.polygon && parsedPlace?.place.rough && samePlace(sp, parsedPlace.place)) sp = { ...sp, rough: true };
    const sd = storedDate(s.custom, dateText);
    return {
      id: s.id ?? s.quellensigle,
      sigle: s.quellensigle,
      placeText,
      dateText,
      place: sp ?? parsedPlace?.place ?? null,
      placeOrigin: sp ? 'stored' : parsedPlace ? 'parsed' : 'none',
      placeParse: parsedPlace,
      date: sd ?? parsedDate,
      dateOrigin: sd ? 'stored' : parsedDate ? 'parsed' : 'none',
      dateParse: parsedDate,
      placeChanged: !!sp && !!parsedPlace && s.custom?.[FIELDS.geoBy] !== 'hand' && !samePlace(sp, parsedPlace.place),
      dateChanged: !!sd && !!parsedDate && s.custom?.[FIELDS.dateBy] !== 'hand' && !sameDate(sd, parsedDate),
    };
  });
}

// ---------------------------------------------------------------- edits → field values

/** `custom.<field>` patch entries (the key form `updateSourcesMetadata` takes) for a place. `null` clears all fields. */
export function placePatch(place: FuzzyPlace | null, by: 'parser' | 'hand'): Record<string, string> {
  const keys = [FIELDS.geo, FIELDS.geoCore, FIELDS.geoKind, FIELDS.geoShape, FIELDS.regionId, FIELDS.geoCert, FIELDS.geoLabel, FIELDS.geoBy, FIELDS.wikidata];
  const out: Record<string, string> = {};
  if (!place) {
    for (const k of keys) out['custom.' + k] = '';
    return out;
  }
  out['custom.' + FIELDS.geo] = toGeoUri(place.lat, place.lon, place.outerKm);
  out['custom.' + FIELDS.geoCore] = String(Math.round(place.coreKm * 1000));
  out['custom.' + FIELDS.geoKind] = place.kind;
  out['custom.' + FIELDS.geoShape] = place.polygon ? polygonToGeoJson(place.polygon) : '';
  out['custom.' + FIELDS.regionId] = place.regionId ?? '';
  out['custom.' + FIELDS.geoCert] = place.certainty;
  out['custom.' + FIELDS.geoLabel] = place.label;
  out['custom.' + FIELDS.geoBy] = by;
  out['custom.' + FIELDS.wikidata] = place.wikidata ? wikidataUri(place.wikidata) : '';
  return out;
}

/** `custom.<field>` patch entries for a date. `null` clears all fields. */
export function datePatch(date: FuzzyDate | null, by: 'parser' | 'hand'): Record<string, string> {
  const keys = [FIELDS.dateOuter, FIELDS.dateCore, FIELDS.dateCert, FIELDS.dateBy];
  const out: Record<string, string> = {};
  if (!date) {
    for (const k of keys) out['custom.' + k] = '';
    return out;
  }
  out['custom.' + FIELDS.dateOuter] = toEdtf(date);
  out['custom.' + FIELDS.dateCore] = coreToEdtf(date);
  out['custom.' + FIELDS.dateCert] = date.certainty;
  out['custom.' + FIELDS.dateBy] = by;
  return out;
}

// ---------------------------------------------------------------- filters

export interface LabFilter {
  /** Only sources whose place touches this circle. */
  circle: { lat: number; lon: number; radiusKm: number } | null;
  /** Only sources whose date touches this window of years. */
  window: { from: number; to: number } | null;
  /** `core`: only where the likely place or span touches the filter. `outer`: the blur counts as well. */
  reach: 'core' | 'outer';
}

export const NO_FILTER: LabFilter = { circle: null, window: null, reach: 'outer' };

export function filterActive(f: LabFilter): boolean {
  return !!f.circle || !!f.window;
}

/** How a row meets the filter: `core` (all active parts met in the likely area or span), `outer` (some only in the blur), `none`. */
export function matchRow(row: Pick<LabRow, 'place' | 'date'>, f: LabFilter): 'core' | 'outer' | 'none' {
  let result: 'core' | 'outer' = 'core';
  if (f.circle) {
    const o = row.place ? overlapWithCircle(row.place, f.circle) : 'none';
    if (o === 'none') return 'none';
    if (o === 'outer') result = 'outer';
  }
  if (f.window) {
    const o = row.date ? overlapWithWindow(row.date, f.window.from, f.window.to) : 'none';
    if (o === 'none') return 'none';
    if (o === 'outer') result = 'outer';
  }
  if (result === 'outer' && f.reach === 'core') return 'none';
  return result;
}

// ---------------------------------------------------------------- timeline numbers

/**
 * How many sources fall into each bin of years. A source gives one unit in total, spread evenly over the years of its
 * likely span; the blur on both sides gets a quarter of the weight per year, so that vague dates draw a low, wide
 * foot and exact dates a tall, narrow one. The weights of a source add up to 1 inside the range shown.
 */
export function histogram(dates: Pick<FuzzyDate, 'earliest' | 'latest' | 'coreFrom' | 'coreTo'>[], from: number, to: number, binYears: number): number[] {
  const bins = Math.max(1, Math.ceil((to - from + 1) / binYears));
  const out = new Array<number>(bins).fill(0);
  for (const d of dates) {
    const lo = Math.max(d.earliest ?? d.coreFrom - 50, from);
    const hi = Math.min(d.latest ?? d.coreTo + 50, to);
    const weights = new Map<number, number>();
    let total = 0;
    for (let y = lo; y <= hi; y++) {
      const w = y >= d.coreFrom && y <= d.coreTo ? 1 : 0.25;
      weights.set(y, w);
      total += w;
    }
    if (total === 0) continue;
    for (const [y, w] of weights) out[Math.min(bins - 1, Math.floor((y - from) / binYears))] += w / total;
  }
  return out;
}

/** Years to show on the time axis: the span of all dates, rounded out to a quarter century, with a default for no data. */
export function yearRange(dates: Pick<FuzzyDate, 'earliest' | 'latest' | 'coreFrom' | 'coreTo'>[]): { from: number; to: number } {
  if (dates.length === 0) return { from: 1000, to: 1500 };
  const lo = Math.min(...dates.map((d) => d.earliest ?? d.coreFrom));
  const hi = Math.max(...dates.map((d) => d.latest ?? d.coreTo));
  return { from: Math.floor((lo - 10) / 25) * 25, to: Math.ceil((hi + 10) / 25) * 25 };
}

/** Rows whose parser reading could be written now: those without a stored value that the parser understands. */
export function proposals(rows: LabRow[]): LabRow[] {
  return rows.filter(hasProposal);
}

/** A reading that could be written: nothing stored yet, or a stored reading of the parser that the parser now sees differently (a new region in the library). */
export function hasProposal(r: LabRow): boolean {
  return !!((r.placeOrigin === 'parsed' && r.place) || (r.dateOrigin === 'parsed' && r.date) || r.placeChanged || r.dateChanged);
}

export type { PlaceCertainty, DateCertainty };
