/**
 * Places of sources as they are written in catalogues ("Limoges (Saint-Martial)", "Nordfrankreich",
 * "Metz oder Trier", "wohl Reichenau", "bei Salzburg", "47.42, 9.37") turned into a *fuzzy place* (`geo.ts`):
 * a centre with a likely core and an outer radius. Pure functions, no Angular. Part of the experimental
 * place-and-date lab (`documentation/PLACE-DATE-LAB.md`).
 *
 * How a text is read, in this order:
 * 1. Coordinates in the text win (decimal degrees, degrees-minutes-seconds, Geo URI).
 * 2. Every name of the gazetteer (`gazetteer.ts`) found in the text is a match, longest name first.
 * 3. A compass word in front of a country or region ("Nordfrankreich", "southern Germany") moves and shrinks the
 *    circle towards that side.
 * 4. One city decides the place; a region around it only adds context.
 * 5. Several cities in one text ("Metz oder Trier", "Reims, Laon") are alternatives: the place is the circle that
 *    holds them all, with low certainty.
 * 6. "wohl", "vermutlich", "?" and similar hedges lower the certainty by one step.
 */

import { areaFromRing, destination, enclosingCircle, distanceKm, parseCoordinates, polygonCentroid, FuzzyPlace, PlaceCertainty } from './geo';
import { RegionDef, chooseRegion, libraryIndex } from './region-library';
import { ALIAS_INDEX, GazetteerEntry, MAX_ALIAS_WORDS, key } from './gazetteer';

export interface PlaceMatch {
  entry: GazetteerEntry;
  /** The words of the text that matched (normalised). */
  alias: string;
  /** Compass word in front ("nord", "south"), if any. */
  compass?: string;
}

export interface PlaceParse {
  place: FuzzyPlace;
  matches: PlaceMatch[];
  /** Name of the rule that decided, for the table and for tests. */
  rule: 'coordinates' | 'city' | 'near-city' | 'region' | 'compass-region' | 'alternatives' | 'regions' | 'library-region';
  text: string;
}

/** City circle: a town is a few kilometres wide; the outer radius leaves room for the exact spot (an abbey outside the walls). */
export const CITY_OUTER_KM = 6;
/** "bei X": the place is somewhere around the city. */
export const NEAR_CORE_KM = 10;
export const NEAR_OUTER_KM = 40;

const HEDGES = new Set(['wohl', 'vermutlich', 'vielleicht', 'eventuell', 'evtl', 'moglicherweise', 'possibly', 'probably', 'prob', 'perhaps', 'presumably', 'peut etre', 'probablement', 'forse', 'ca', 'circa', 'unsicher', 'uncertain']);
const NEAR_WORDS = new Set(['bei', 'nahe', 'near', 'around', 'umgebung', 'raum', 'nordlich', 'sudlich', 'ostlich', 'westlich', 'pres', 'vicino']);
const ALTERNATIVE_WORDS = new Set(['oder', 'or', 'ou', 'bzw', 'vel', 'aut', 'o', 'sive', 'beziehungsweise']);

/** Compass words → direction as a bearing in degrees. */
const COMPASS: Record<string, number> = {
  nord: 0, north: 0, northern: 0, nordlich: 0,
  ost: 90, east: 90, eastern: 90, ostlich: 90,
  sud: 180, south: 180, southern: 180, sudlich: 180,
  west: 270, western: 270, westlich: 270,
  nordost: 45, northeast: 45, northeastern: 45,
  sudost: 135, southeast: 135, southeastern: 135,
  sudwest: 225, southwest: 225, southwestern: 225,
  nordwest: 315, northwest: 315, northwestern: 315,
  // "Oberitalien" (upper = north), "Unteritalien" (lower = south)
  ober: 0, unter: 180,
};
/** Words that mean the middle of a region: the circle is smaller, but not moved. */
const CENTRAL = new Set(['mittel', 'central', 'middle', 'zentral']);
const COMPASS_PREFIXES = [...Object.keys(COMPASS), ...CENTRAL].sort((a, b) => b.length - a.length);

/** `nordfrankreich` → `{ compass: 'nord', rest: 'frankreich' }` when the rest is a region that takes a compass word. */
function splitCompass(token: string): { compass: string; rest: string } | null {
  for (const p of COMPASS_PREFIXES) {
    if (token.startsWith(p) && token.length > p.length + 2) {
      const rest = token.slice(p.length);
      const e = ALIAS_INDEX.get(rest);
      if (e?.directional) return { compass: p, rest };
    }
  }
  return null;
}

/** `nordost` → `north-east of`; used in the label only. */
function COMPASS_LABEL(word: string): string {
  const w = word.replace(/(?:ern|lich)$/, '');
  const names: Record<string, string> = { nord: 'north', sud: 'south', ost: 'east', west: 'west', nordost: 'north-east', nordwest: 'north-west', sudost: 'south-east', sudwest: 'south-west', ober: 'north', unter: 'south', mittel: 'central', middle: 'central', zentral: 'central' };
  return names[w] ?? w;
}

function lower(c: PlaceCertainty): PlaceCertainty {
  return c === 'high' ? 'medium' : 'low';
}

function worst(a: PlaceCertainty, b: PlaceCertainty): PlaceCertainty {
  const order: PlaceCertainty[] = ['low', 'medium', 'high'];
  return order[Math.min(order.indexOf(a), order.indexOf(b))];
}

export interface ParseOptions {
  /** Named areas with a sharp outline (`region-library.ts`); their names win over the built-in rough circles. */
  library?: RegionDef[];
  /** Year the source was made, to choose among outlines that hold in different years. */
  year?: number;
}

/** A library entry as a gazetteer entry, so that the matching code treats both alike. */
function libraryEntry(def: RegionDef): GazetteerEntry {
  const c = polygonCentroid(def.polygon);
  return {
    id: 'lib:' + def.id, name: def.name, kind: 'region', lat: c.lat, lon: c.lon,
    radiusKm: Math.max(...def.polygon.map((v) => distanceKm(c.lat, c.lon, v[0], v[1]))),
    country: '', aliases: [], directional: false, weak: false, polygon: def.polygon, regionId: def.id, fromPack: !!def.pack,
  };
}

/** All gazetteer names in the text, left to right, longest name first at each position. */
export function findMatches(text: string, opts: ParseOptions = {}): { matches: PlaceMatch[]; tokens: string[] } {
  const tokens = key(text).split(' ').filter(Boolean);
  const lib = opts.library?.length ? libraryIndex(opts.library) : null;
  const lookup = (alias: string): GazetteerEntry | undefined => {
    const defs = lib?.get(alias);
    if (defs?.length) {
      const d = chooseRegion(defs, opts.year);
      if (d) return libraryEntry(d);
    }
    return ALIAS_INDEX.get(alias);
  };
  const maxWords = Math.max(MAX_ALIAS_WORDS, ...[...(lib?.keys() ?? [])].map((a) => a.split(' ').length));
  const matches: PlaceMatch[] = [];
  let i = 0;
  while (i < tokens.length) {
    let hit: PlaceMatch | null = null;
    let used = 1;
    // compass word as its own token in front: "northern france", "sud ouest frankreich"
    if (i + 1 < tokens.length && (COMPASS[tokens[i]] !== undefined || CENTRAL.has(tokens[i]))) {
      const e = ALIAS_INDEX.get(tokens[i + 1]);
      if (e?.directional) { hit = { entry: e, alias: tokens[i + 1], compass: tokens[i] }; used = 2; }
    }
    // one token with a compass prefix: "nordfrankreich"
    if (!hit) {
      const sp = splitCompass(tokens[i]);
      if (sp) hit = { entry: ALIAS_INDEX.get(sp.rest)!, alias: sp.rest, compass: sp.compass };
    }
    if (!hit) {
      for (let len = Math.min(maxWords, tokens.length - i); len >= 1; len--) {
        const alias = tokens.slice(i, i + len).join(' ');
        const e = lookup(alias);
        if (e) { hit = { entry: e, alias }; used = len; break; }
      }
    }
    if (hit) matches.push(hit);
    i += used;
  }
  return { matches, tokens };
}

function regionCircle(m: PlaceMatch): { lat: number; lon: number; coreKm: number; outerKm: number } {
  const r = m.entry.radiusKm;
  if (m.compass && CENTRAL.has(m.compass)) return { lat: m.entry.lat, lon: m.entry.lon, coreKm: r * 0.25, outerKm: r * 0.5 };
  if (m.compass) {
    const c = destination(m.entry.lat, m.entry.lon, r * 0.45, COMPASS[m.compass]);
    return { lat: c.lat, lon: c.lon, coreKm: r * 0.3, outerKm: r * 0.65 };
  }
  return { lat: m.entry.lat, lon: m.entry.lon, coreKm: r * 0.6, outerKm: r };
}

export function parsePlace(input: string, opts: ParseOptions = {}): PlaceParse | null {
  const text = input.trim();
  if (!text) return null;

  const coords = parseCoordinates(text);
  if (coords) {
    return { text, rule: 'coordinates', matches: [], place: { ...coords, coreKm: 0, outerKm: 1, kind: 'point', certainty: 'high', label: `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}` } };
  }

  const { matches, tokens } = findMatches(text, opts);
  if (matches.length === 0) return null;

  const hedged = text.includes('?') || tokens.some((t) => HEDGES.has(t)) || /peut etre/.test(tokens.join(' '));
  const near = tokens.some((t) => NEAR_WORDS.has(t));
  const alternative = tokens.some((t) => ALTERNATIVE_WORDS.has(t)) || /[/|]/.test(text);

  // one entry may be found twice ("Limoges, Saint-Martial"): count it once
  const unique = matches.filter((m, i) => matches.findIndex((o) => o.entry.id === m.entry.id && o.compass === m.compass) === i);
  const points = unique.filter((m) => m.entry.kind === 'point');
  const regions = unique.filter((m) => m.entry.kind === 'region');

  // cities that are the same place under two names ("Limoges" and "Saint-Martial") are 1 point; distinct = more than 8 km apart
  const distinctPoints = points.filter((m, i) => points.findIndex((o) => distanceKm(o.entry.lat, o.entry.lon, m.entry.lat, m.entry.lon) < 8) === i);

  const finish = (p: FuzzyPlace, rule: PlaceParse['rule'], used: PlaceMatch[]): PlaceParse => ({
    text, rule, matches: used,
    place: { ...p, certainty: hedged ? lower(p.certainty) : p.certainty },
  });

  if (distinctPoints.length === 1) {
    const m = distinctPoints[0];
    const cert: PlaceCertainty = m.entry.weak ? 'medium' : 'high';
    if (near) {
      return finish({ lat: m.entry.lat, lon: m.entry.lon, coreKm: NEAR_CORE_KM, outerKm: NEAR_OUTER_KM, kind: 'region', certainty: worst(cert, 'medium'), label: `near ${m.entry.name}` }, 'near-city', [m]);
    }
    return finish({ lat: m.entry.lat, lon: m.entry.lon, coreKm: 0, outerKm: CITY_OUTER_KM, kind: 'point', certainty: cert, label: m.entry.name, ...(m.entry.wikidata ? { wikidata: m.entry.wikidata } : {}) }, 'city', [m]);
  }

  if (distinctPoints.length > 1) {
    const c = enclosingCircle(distinctPoints.map((m) => ({ lat: m.entry.lat, lon: m.entry.lon })));
    return finish({
      lat: c.lat, lon: c.lon, coreKm: c.radiusKm, outerKm: c.radiusKm * 1.2 + 15, kind: 'region',
      certainty: 'low', label: distinctPoints.map((m) => m.entry.name).join(alternative ? ' or ' : ' / '),
    }, 'alternatives', distinctPoints);
  }

  if (regions.length === 1) {
    const m = regions[0];
    // an outline from the library: a known extent with a sharp edge
    if (m.entry.polygon) {
      return finish(areaFromRing(m.entry.polygon, m.entry.name, m.entry.fromPack ? 'medium' : 'high', m.entry.regionId), 'library-region', [m]);
    }
    const c = regionCircle(m);
    // "Nordfrankreich" is not France: only a region named without a compass word is the item
    return finish({ ...c, ...(m.entry.wikidata && !m.compass ? { wikidata: m.entry.wikidata } : {}), kind: 'region', certainty: 'medium', rough: true, label: m.compass ? `${COMPASS_LABEL(m.compass)} ${m.entry.name}` : m.entry.name }, m.compass ? 'compass-region' : 'region', [m]);
  }

  // several regions: the circle that holds all of them
  const circles = regions.map(regionCircle);
  const centre = enclosingCircle(circles.map((c) => ({ lat: c.lat, lon: c.lon })));
  const reach = centre.radiusKm + Math.max(...circles.map((c) => c.outerKm));
  return finish({ lat: centre.lat, lon: centre.lon, coreKm: reach * 0.7, outerKm: reach, kind: 'region', certainty: 'low', label: regions.map((m) => m.entry.name).join(' / ') }, 'regions', regions);
}

/** A short human label: `Limoges (point, ±6 km)` or `Nordfrankreich (region, 120–200 km)`. */
export function describePlace(p: FuzzyPlace): string {
  if (p.kind === 'point') return `${p.label} (point, ±${Math.round(p.outerKm)} km)`;
  if (p.kind === 'area') return `${p.label} (area, ${p.polygon?.length ?? 0} corners, sharp edge)`;
  if (p.rough) return `${p.label} (rough circle, ${Math.round(p.outerKm)} km)`;
  return `${p.label} (region, ${Math.round(p.coreKm)}–${Math.round(p.outerKm)} km)`;
}
