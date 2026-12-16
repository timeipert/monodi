/**
 * Layers that can be shown on the maps of Map & time: the outlines of the ecclesiastical provinces (the groups of
 * dioceses under an archbishop), drawn over the land for orientation. A layer only draws; reading a place text as an
 * area is the job of the region library (`region-library.ts`). Sources and licences:
 * `assets/place-date/atlas/README.md`.
 */

import { Coast, coastOf, fitToCoast } from './coast';
import { pointInPolygon, polygonAreaKm2, polygonCentroid, polygonFromGeoJson } from './geo';

export interface MapLayerDef {
  id: string;
  /** As shown in the layer panel, under "Church provinces". */
  title: string;
  /** Path below the app's base address. */
  file: string;
  /** The file holds outlines of several periods: the layer shows one year, which can be chosen (`featuresOfYear`). */
  byYear?: boolean;
  /** Written into the corner of the map while the layer is shown. */
  credit: string;
}

export interface MapOutline {
  label: string;
  /** One ring of `[lat, lon]` vertices. */
  ring: [number, number][];
  /** Where the label is written. */
  at: { lat: number; lon: number };
}

/** A layer as `drawLand` draws it: its outlines, the credit line and the strength (15 to 100). */
export interface DrawnLayer {
  outlines: MapOutline[];
  credit: string;
  strength: number;
}

export const DEFAULT_STRENGTH = 35;

/** The years the outlines with dates cover, and the year shown when none is chosen. */
export const FIRST_YEAR = 1200;
export const LAST_YEAR = 1500;
export const DEFAULT_YEAR = 1250;

export const MAP_LAYERS: MapLayerDef[] = [
  { id: 'shepherd', title: 'Shepherd atlas, 1911', file: 'assets/place-date/atlas/provinces-shepherd.geojson', credit: "Outlines traced from W. R. Shepherd, Historical Atlas, 1911" },
  { id: 'stanford', title: 'By year, 1200–1500', file: 'assets/place-date/atlas/provinces.geojson', byYear: true,
    credit: 'Outlines: Dorin, Romani, Womack, Schlansky, Stanford 2021, CC BY 3.0; simplified' },
];

/** The year of the data that stands for `year`, `null` where they do not reach it. Up to 1510 the state of 1500 is shown. */
export function dataYear(year: number): number | null {
  return year < FIRST_YEAR || year > LAST_YEAR + 10 ? null : Math.min(year, LAST_YEAR);
}

/**
 * The features that stand for a year. Per name it is the outline that began last. It holds until its end year, and also
 * beyond it where the atlas has a later outline of the same name (the province went on, only its next shape is dated
 * later) or where it is an outline of the 15th century (the atlas ends some of them before 1500). A feature without years
 * holds always.
 */
export function featuresOfYear(features: any[], year: number): any[] {
  const names = new Map<string, any[]>();
  const always: any[] = [];
  for (const f of features) {
    if (f?.properties?.from === undefined) { always.push(f); continue; }
    const list = names.get(f.properties.name);
    if (list) list.push(f); else names.set(f.properties.name, [f]);
  }
  const out: any[] = [];
  for (const list of names.values()) {
    const begun = list.filter((f) => f.properties.from <= year).sort((a, b) => a.properties.from - b.properties.from).pop();
    if (!begun) continue;
    const p = begun.properties;
    if ((p.to ?? year) >= year || p.from >= 1400 || list.some((f) => f.properties.from > year)) out.push(begun);
  }
  return [...out, ...always];
}

const fittedRings = new WeakMap<object, [number, number][]>();

/**
 * The outlines of a GeoJSON `FeatureCollection`. The label is the property `label`, else the name
 * without "Province of". With a coast, the coastal stretches of each outline are laid onto it (`fitToCoast`).
 */
export function outlinesOf(geojson: any, coast?: Coast): MapOutline[] {
  const out: MapOutline[] = [];
  for (const f of geojson?.features ?? []) {
    const p = f?.properties ?? {};
    const ring = polygonFromGeoJson(f?.geometry);
    const label = String(p.label ?? p.name ?? '').replace(/^Province of /, '');
    if (!ring || !label) continue;
    // fitting takes a few milliseconds per outline; one outline stands for many years
    let fitted = coast ? fittedRings.get(f.geometry) : ring;
    if (!fitted) fittedRings.set(f.geometry, (fitted = fitToCoast(ring, coast!)));
    out.push({ label, ring: fitted, at: polygonCentroid(fitted) });
  }
  return out;
}

/** The outline under a position, of several the smallest; -1 where there is none. */
export function outlineAt(outlines: MapOutline[], lat: number, lon: number): number {
  let best = -1;
  let size = Infinity;
  outlines.forEach((o, i) => {
    if (!pointInPolygon(o.ring, lat, lon)) return;
    const area = polygonAreaKm2(o.ring);
    if (area < size) { best = i; size = area; }
  });
  return best;
}

const CELL = 0.1; // degrees of latitude; borders in the same or in adjacent cells count as touching
const touching = new WeakMap<MapOutline[], number[][]>();

/** The cells of a grid that the border of an outline runs through. */
function borderCells(ring: [number, number][]): Set<string> {
  const cells = new Set<string>();
  ring.forEach(([lat, lon], i) => {
    const [lat2, lon2] = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lat2 - lat), Math.abs(lon2 - lon)) / (CELL / 2)));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      cells.add(`${Math.floor((lat + (lat2 - lat) * t) / CELL)},${Math.floor((lon + (lon2 - lon) * t) / (CELL * 1.5))}`);
    }
  });
  return cells;
}

/**
 * For every outline the outlines that border it. The outlines of a layer are drawn one by one, so that common borders do
 * not coincide exactly: borders closer than roughly 10 to 20 km count. Worked out once per layer.
 */
export function neighboursOf(outlines: MapOutline[]): number[][] {
  let result = touching.get(outlines);
  if (result) return result;
  const cells = outlines.map((o) => borderCells(o.ring));
  const owners = new Map<string, number[]>();
  cells.forEach((set, i) => set.forEach((c) => {
    const list = owners.get(c);
    if (list) list.push(i); else owners.set(c, [i]);
  }));
  result = cells.map((set, i) => {
    const found = new Set<number>();
    for (const c of set) {
      const [a, b] = c.split(',').map(Number);
      for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (const j of owners.get(`${a + da},${b + db}`) ?? []) {
        if (j !== i) found.add(j);
      }
    }
    return [...found].sort((x, y) => x - y);
  });
  touching.set(outlines, result);
  return result;
}

const files = new Map<string, Promise<any>>();
const built = new Map<string, MapOutline[]>();

/** A layer file, fetched once. Rejects when it cannot be read; the next call tries again. */
function readFile(file: string): Promise<any> {
  let json = files.get(file);
  if (!json) {
    json = fetch(file).then((res) => {
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      return res.json();
    });
    json.catch(() => files.delete(file));
    files.set(file, json);
  }
  return json;
}

/**
 * The outlines of a layer fitted to the coast of the land, of the given year for a layer with years. The same outlines
 * are handed out as the same array. Without land (it could not be loaded) the outlines stay as they are in the file.
 */
export async function loadMapLayer(def: MapLayerDef, land: number[][][][], year = DEFAULT_YEAR): Promise<MapOutline[]> {
  const all: any[] = (await readFile(def.file))?.features ?? [];
  const features = def.byYear ? featuresOfYear(all, year) : all;
  const key = `${def.id}:${land.length ? 'fitted' : 'raw'}:${def.byYear ? features.map((f) => all.indexOf(f)).join() : ''}`;
  let outlines = built.get(key);
  if (!outlines) built.set(key, (outlines = outlinesOf({ features }, land.length ? coastOf(land) : undefined)));
  return outlines;
}
