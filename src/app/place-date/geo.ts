/**
 * Geography helpers of the place-and-date lab: distances, the map projection, and the *fuzzy place*, a circle with a
 * likely core and a soft edge. Pure functions, no Angular. See `documentation/PLACE-DATE-LAB.md`.
 *
 * Terms.
 * - **Fuzzy place**: a centre (`lat`, `lon` in degrees) with two radii. Inside `coreKm` the place is likely; between
 *   `coreKm` and `outerKm` it is possible, with falling likelihood (the "blur" drawn as a soft edge); beyond
 *   `outerKm` it is excluded. An exact place is a fuzzy place with a small outer radius.
 * - **Geo URI** (RFC 5870): the text form `geo:47.42,9.37;u=15000`; `u` is the uncertainty in metres. The lab stores
 *   the outer radius there, because that is what the standard means by it.
 */

/**
 * `point`: an exact place. `region`: a vague place drawn as a circle with a soft edge ("somewhere around").
 * `area`: a known extent with a sharp edge, drawn as a polygon (a historical territory such as Aquitaine, a diocese).
 * Blur says "not known exactly where"; an area says "known, but not along today's borders".
 */
export type PlaceKind = 'point' | 'region' | 'area';

/** A vertex of a polygon: `[latitude, longitude]`. */
export type LatLon = [number, number];
export type PlaceCertainty = 'high' | 'medium' | 'low';

export interface FuzzyPlace {
  lat: number;
  lon: number;
  /** Radius of the likely area, in kilometres (0 for an exact point). */
  coreKm: number;
  /** Radius beyond which the place is excluded, in kilometres. */
  outerKm: number;
  kind: PlaceKind;
  certainty: PlaceCertainty;
  /** Name of the place, region or the text it was read from. */
  label: string;
  /**
   * The outline of an `area`, one ring of vertices (not closed: the last vertex joins the first). For an area `lat`,
   * `lon` is the centroid and `outerKm` the distance to the farthest vertex, so that readers that only know a Geo URI
   * still get a valid circle around it.
   */
  polygon?: LatLon[];
  /** Id of the entry in the region library that the outline was taken from, if any. */
  regionId?: string;
  /** The place is a rough circle from the built-in gazetteer for a region; a drawn outline would be better. */
  rough?: boolean;
  /** Wikidata item of the place (`Q70` is Bern), when it is known. */
  wikidata?: string;
  /** Where the item was attached, while the place is edited; not stored. */
  wikidataAt?: LatLon;
}

const EARTH_RADIUS_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance between two points, in kilometres (haversine formula). */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The point at `km` kilometres from the start in the compass direction `bearingDeg` (0 = north). */
export function destination(lat: number, lon: number, km: number, bearingDeg: number): { lat: number; lon: number } {
  const d = km / EARTH_RADIUS_KM;
  const b = rad(bearingDeg);
  const phi1 = rad(lat);
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(d) + Math.cos(phi1) * Math.sin(d) * Math.cos(b));
  const lam2 = rad(lon) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(phi1), Math.cos(d) - Math.sin(phi1) * Math.sin(phi2));
  return { lat: deg(phi2), lon: ((deg(lam2) + 540) % 360) - 180 };
}

/** How likely the point is inside the place: 1 in the core, falling linearly to 0 at the outer radius. */
export function membership(p: Pick<FuzzyPlace, 'lat' | 'lon' | 'coreKm' | 'outerKm' | 'polygon'>, lat: number, lon: number): number {
  if (p.polygon) return pointInPolygon(p.polygon, lat, lon) ? 1 : 0;
  const d = distanceKm(p.lat, p.lon, lat, lon);
  if (d <= p.coreKm) return 1;
  if (d >= p.outerKm) return 0;
  return 1 - (d - p.coreKm) / (p.outerKm - p.coreKm);
}

/** How two fuzzy places relate to a filter circle: `core` (the likely area touches it), `outer` (only the blur), `none`. */
export function overlapWithCircle(p: Pick<FuzzyPlace, 'lat' | 'lon' | 'coreKm' | 'outerKm' | 'polygon'>, c: { lat: number; lon: number; radiusKm: number }): 'core' | 'outer' | 'none' {
  // an area has a sharp edge: it touches the circle or it does not, there is no blur
  if (p.polygon) return distanceToPolygonKm(p.polygon, c.lat, c.lon) <= c.radiusKm ? 'core' : 'none';
  const d = distanceKm(p.lat, p.lon, c.lat, c.lon);
  if (d <= p.coreKm + c.radiusKm) return 'core';
  if (d <= p.outerKm + c.radiusKm) return 'outer';
  return 'none';
}

/** The smallest circle (centre and radius) that holds all points; used when a text names several candidate places. */
export function enclosingCircle(points: { lat: number; lon: number }[]): { lat: number; lon: number; radiusKm: number } {
  if (points.length === 1) return { lat: points[0].lat, lon: points[0].lon, radiusKm: 0 };
  // centre of the bounding box on the sphere; good enough for places a few hundred kilometres apart
  const lat = (Math.min(...points.map((p) => p.lat)) + Math.max(...points.map((p) => p.lat))) / 2;
  const lon = (Math.min(...points.map((p) => p.lon)) + Math.max(...points.map((p) => p.lon))) / 2;
  const radiusKm = Math.max(...points.map((p) => distanceKm(lat, lon, p.lat, p.lon)));
  return { lat, lon, radiusKm };
}

// ---------------------------------------------------------------- polygons (areas with a sharp edge)

const KM_PER_DEGREE = 111.195;

/** Local flat coordinates in kilometres around a reference latitude and longitude; good for regions up to a few hundred kilometres. */
function flat(lat0: number, lon0: number, lat: number, lon: number): [number, number] {
  return [(lon - lon0) * Math.cos(rad(lat0)) * KM_PER_DEGREE, (lat - lat0) * KM_PER_DEGREE];
}

/** Whether the point lies inside the ring (ray casting). */
export function pointInPolygon(ring: LatLon[], lat: number, lon: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Centroid of the ring (area-weighted); the mean of the vertices for a degenerate ring. */
export function polygonCentroid(ring: LatLon[]): { lat: number; lon: number } {
  const lat0 = ring.reduce((a, p) => a + p[0], 0) / ring.length;
  const lon0 = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = flat(lat0, lon0, ring[i][0], ring[i][1]);
    const [x2, y2] = flat(lat0, lon0, ring[(i + 1) % ring.length][0], ring[(i + 1) % ring.length][1]);
    const cross = x1 * y2 - x2 * y1;
    a2 += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(a2) < 1e-9) return { lat: lat0, lon: lon0 };
  const x = cx / (3 * a2);
  const y = cy / (3 * a2);
  return { lat: lat0 + y / KM_PER_DEGREE, lon: lon0 + x / (Math.cos(rad(lat0)) * KM_PER_DEGREE) };
}

/** Area of the ring in square kilometres. */
export function polygonAreaKm2(ring: LatLon[]): number {
  const lat0 = ring.reduce((a, p) => a + p[0], 0) / ring.length;
  const lon0 = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  let a2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = flat(lat0, lon0, ring[i][0], ring[i][1]);
    const [x2, y2] = flat(lat0, lon0, ring[(i + 1) % ring.length][0], ring[(i + 1) % ring.length][1]);
    a2 += x1 * y2 - x2 * y1;
  }
  return Math.abs(a2) / 2;
}

/** Distance from the point to the ring in kilometres: 0 inside, else the distance to the nearest edge. */
export function distanceToPolygonKm(ring: LatLon[], lat: number, lon: number): number {
  if (pointInPolygon(ring, lat, lon)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const [ax, ay] = flat(lat, lon, a[0], a[1]);
    const [bx, by] = flat(lat, lon, b[0], b[1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** A ring of `n` vertices approximating a circle; the start shape for drawing an area from a circle. */
export function circlePolygon(lat: number, lon: number, radiusKm: number, n = 32): LatLon[] {
  const out: LatLon[] = [];
  for (let i = 0; i < n; i++) {
    const d = destination(lat, lon, radiusKm, (360 * i) / n);
    out.push([d.lat, d.lon]);
  }
  return out;
}

/** The place fields that follow from an outline: centroid, and the distance to the farthest vertex as `outerKm`. */
export function areaFromRing(ring: LatLon[], label: string, certainty: PlaceCertainty = 'high', regionId?: string): FuzzyPlace {
  const c = polygonCentroid(ring);
  const outerKm = Math.max(...ring.map((v) => distanceKm(c.lat, c.lon, v[0], v[1])));
  return { lat: c.lat, lon: c.lon, coreKm: 0, outerKm, kind: 'area', certainty, label, polygon: ring, regionId };
}

/** GeoJSON (RFC 7946) `Polygon` of the ring, coordinates as `[longitude, latitude]`, rounded to 0.01 degree (about 1 km). */
export function polygonToGeoJson(ring: LatLon[]): string {
  const r = (n: number) => Math.round(n * 100) / 100;
  const coords = [...ring, ring[0]].map((v) => [r(v[1]), r(v[0])]);
  return JSON.stringify({ type: 'Polygon', coordinates: [coords] });
}

/**
 * Reads an outline from GeoJSON given as text or as an object: a `Polygon`, a `MultiPolygon` (the largest part), a
 * `Feature` or the first feature of a `FeatureCollection`. Only the outer ring is used. `null` when there is none.
 */
export function polygonFromGeoJson(value: unknown): LatLon[] | null {
  let v: any = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object') return null;
  if (v.type === 'FeatureCollection') v = v.features?.[0];
  if (v?.type === 'Feature') v = v.geometry;
  const toRing = (coords: any): LatLon[] | null => {
    if (!Array.isArray(coords) || coords.length < 3) return null;
    const ring: LatLon[] = coords.map((c: any) => [Number(c[1]), Number(c[0])] as LatLon);
    if (ring.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180)) return null;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (ring.length > 3 && first[0] === last[0] && first[1] === last[1]) ring.pop();   // GeoJSON rings are closed; ours are not
    return ring.length >= 3 ? ring : null;
  };
  if (v?.type === 'Polygon') return toRing(v.coordinates?.[0]);
  if (v?.type === 'MultiPolygon') {
    const rings = (v.coordinates ?? []).map((p: any) => toRing(p?.[0])).filter((r: LatLon[] | null): r is LatLon[] => r !== null);
    rings.sort((a: LatLon[], b: LatLon[]) => polygonAreaKm2(b) - polygonAreaKm2(a));
    return rings[0] ?? null;
  }
  return null;
}

// ---------------------------------------------------------------- Geo URI

/** `geo:47.4235,9.3748;u=15000` (RFC 5870). The radius is rounded to whole metres. */
export function toGeoUri(lat: number, lon: number, uncertaintyKm = 0): string {
  const f = (n: number) => n.toFixed(4).replace(/\.?0+$/, '');
  const u = Math.round(uncertaintyKm * 1000);
  return `geo:${f(lat)},${f(lon)}${u > 0 ? `;u=${u}` : ''}`;
}

/** Reads a Geo URI. `null` for anything else. */
export function parseGeoUri(s: string): { lat: number; lon: number; uncertaintyKm: number } | null {
  const m = /^\s*geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,-?\d+(?:\.\d+)?)?((?:;[^;\s]+)*)\s*$/.exec(s);
  if (!m) return null;
  const lat = +m[1];
  const lon = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const u = /;u=(\d+(?:\.\d+)?)/.exec(m[3]);
  return { lat, lon, uncertaintyKm: u ? +u[1] / 1000 : 0 };
}

/**
 * Coordinates typed or pasted in a free form: `47.4235, 9.3748`, `47.4235N 9.3748E`, `47°25′24″N 9°22′29″E`,
 * `N 47° 25.4' E 9° 22.5'`. Also reads a Geo URI. `null` when nothing in the text is a coordinate pair.
 */
export function parseCoordinates(text: string): { lat: number; lon: number } | null {
  const geo = parseGeoUri(text);
  if (geo) return { lat: geo.lat, lon: geo.lon };
  const t = text.replace(/[′’']/g, "'").replace(/[″”"]/g, '"').replace(/º/g, '°');
  // degrees, minutes, seconds with hemisphere letters
  const dms = /([NSns])?\s*(\d{1,3})\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*')?\s*(?:(\d{1,2}(?:\.\d+)?)\s*")?\s*([NSns])?[\s,;]+([EWOewo])?\s*(\d{1,3})\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*')?\s*(?:(\d{1,2}(?:\.\d+)?)\s*")?\s*([EWOewo])?/.exec(t);
  if (dms) {
    const latHemi = (dms[1] ?? dms[5] ?? 'N').toUpperCase();
    const lonHemi = (dms[6] ?? dms[10] ?? 'E').toUpperCase();
    const lat = (+dms[2] + (+(dms[3] ?? 0)) / 60 + (+(dms[4] ?? 0)) / 3600) * (latHemi === 'S' ? -1 : 1);
    const lon = (+dms[7] + (+(dms[8] ?? 0)) / 60 + (+(dms[9] ?? 0)) / 3600) * (lonHemi === 'W' ? -1 : 1);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  const dec = /(-?\d{1,2}\.\d+)\s*°?\s*([NSns])?[\s,;/]+(-?\d{1,3}\.\d+)\s*°?\s*([EWOewo])?/.exec(t);
  if (dec) {
    const lat = +dec[1] * (dec[2]?.toUpperCase() === 'S' ? -1 : 1);
    const lon = +dec[3] * (dec[4]?.toUpperCase() === 'W' ? -1 : 1);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  return null;
}

// ---------------------------------------------------------------- map projection

/** A view of the map: the centre, and `kmPerPixel` at the centre latitude. Web Mercator, the projection people know. */
export interface MapView {
  lat: number;
  lon: number;
  /** Zoom as map width in pixels for 360 degrees of longitude (256 · 2^z in web-map terms). */
  worldPx: number;
  width: number;
  height: number;
}

const MAX_LAT = 85.0511;

function mercatorY(lat: number): number {
  const l = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  return Math.log(Math.tan(Math.PI / 4 + rad(l) / 2));
}

function inverseMercatorY(y: number): number {
  return deg(2 * Math.atan(Math.exp(y)) - Math.PI / 2);
}

/** Geographic position → pixel in the view. */
export function project(v: MapView, lat: number, lon: number): { x: number; y: number } {
  const k = v.worldPx / (2 * Math.PI);
  return {
    x: v.width / 2 + rad(lon - v.lon) * k,
    y: v.height / 2 - (mercatorY(lat) - mercatorY(v.lat)) * k,
  };
}

/** Pixel in the view → geographic position. */
export function unproject(v: MapView, x: number, y: number): { lat: number; lon: number } {
  const k = v.worldPx / (2 * Math.PI);
  return {
    lat: inverseMercatorY(mercatorY(v.lat) - (y - v.height / 2) / k),
    lon: v.lon + deg((x - v.width / 2) / k),
  };
}

/** Pixels per kilometre at a latitude (Mercator stretches towards the poles). */
export function pixelsPerKm(v: MapView, lat: number): number {
  const k = v.worldPx / (2 * Math.PI);
  return k / (EARTH_RADIUS_KM * Math.cos(rad(lat)));
}

/** A view that holds all given points with a margin; the default (Europe) for an empty list. */
export function fitView(points: { lat: number; lon: number }[], width: number, height: number, marginPx = 40): MapView {
  if (points.length === 0) return { lat: 48, lon: 10, worldPx: width * 3.2, width, height };
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const dLon = Math.max(rad(Math.max(...lons) - Math.min(...lons)), 0.05);
  const dY = Math.max(mercatorY(Math.max(...lats)) - mercatorY(Math.min(...lats)), 0.05);
  const k = Math.min((width - 2 * marginPx) / dLon, (height - 2 * marginPx) / dY);
  return { lat, lon, worldPx: k * 2 * Math.PI, width, height };
}
