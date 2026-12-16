/**
 * Coastlines and modern borders of the land outlines, and the fitting of historical outlines to the coastline. Pure
 * functions, no Angular. See `documentation/PLACE-DATE-LAB.md`, section "Map layers".
 *
 * The land file holds one polygon per modern country. An edge of those polygons that one country has is **coast**; an
 * edge that two countries share is a **border** of today. The maps draw the coast always and the borders only when asked.
 *
 * Outlines traced from historical atlases run near the modern coast, but not on it. `fitToCoast` replaces every stretch
 * of an outline that runs along the sea by the coastline itself, so that both meet.
 */

/** Polygons, each a list of rings of `[lon, lat]` (GeoJSON order). */
type Polygons = number[][][][];
/** A vertex of an outline: `[lat, lon]`. */
type LatLon = [number, number];

export interface LandLines {
  /** Closed rings or open lines of `[lon, lat]`. */
  coast: number[][][];
  borders: number[][][];
}

const vertex = (p: number[]) => `${p[0]},${p[1]}`;

/** Chains edges that meet end to end into lines; a line that returns to its start is closed (first equals last). */
function chain(edges: [number[], number[]][]): number[][][] {
  const at = new Map<string, number[]>();
  edges.forEach(([a, b], i) => {
    for (const k of [vertex(a), vertex(b)]) {
      const list = at.get(k);
      if (list) list.push(i); else at.set(k, [i]);
    }
  });
  const used = new Array<boolean>(edges.length).fill(false);
  const lines: number[][][] = [];
  const walk = (from: number[]): number[][] => {
    const line = [from];
    let here = from;
    for (;;) {
      const next = at.get(vertex(here))?.find((i) => !used[i]);
      if (next === undefined) return line;
      used[next] = true;
      const [a, b] = edges[next];
      here = vertex(a) === vertex(here) ? b : a;
      line.push(here);
    }
  };
  // open lines first, from their ends, so that they are not cut in the middle
  for (const [k, list] of at) {
    if (list.length === 1 && !used[list[0]]) {
      const [a, b] = edges[list[0]];
      lines.push(walk(vertex(a) === k ? a : b));
    }
  }
  edges.forEach(([a], i) => { if (!used[i]) lines.push(walk(a)); });
  return lines;
}

const split = new WeakMap<Polygons, LandLines>();

/** Coast and borders of the land polygons; worked out once. */
export function landLines(land: Polygons): LandLines {
  let lines = split.get(land);
  if (lines) return lines;
  const edges = new Map<string, { ends: [number[], number[]]; count: number }>();
  for (const polygon of land) {
    for (const ring of polygon) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        const ka = vertex(a);
        const kb = vertex(b);
        if (ka === kb) continue;
        const key = ka < kb ? `${ka} ${kb}` : `${kb} ${ka}`;
        const e = edges.get(key);
        if (e) e.count++; else edges.set(key, { ends: [a, b], count: 1 });
      }
    }
  }
  const all = [...edges.values()];
  lines = {
    coast: chain(all.filter((e) => e.count === 1).map((e) => e.ends)),
    borders: chain(all.filter((e) => e.count > 1).map((e) => e.ends)),
  };
  split.set(land, lines);
  return lines;
}

// ---------------------------------------------------------------- fitting outlines to the coast

/** An outline vertex this close to the coast runs along it, in kilometres (about the error of a traced atlas). */
const NEAR_KM = 25;
/** A vertex in the sea belongs to the coast up to this distance. */
const SEA_KM = 80;
/** A short piece away from the coast between two coastal pieces (a bay, an estuary) counts as coast. */
const GAP_KM = 40;
const KM = 111.2;
const CELL = 0.25;

const km = (a: LatLon, b: LatLon) => Math.hypot((a[0] - b[0]) * KM, (a[1] - b[1]) * KM * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180));
const lengthKm = (line: LatLon[]) => line.reduce((sum, p, i) => (i ? sum + km(line[i - 1], p) : 0), 0);

/** Points between `a` and `b` (without `b`), at most `step` kilometres apart. */
function between(a: LatLon, b: LatLon, step: number): LatLon[] {
  const n = Math.max(1, Math.ceil(km(a, b) / step));
  return Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as LatLon);
}

interface CoastPoint { ring: number; index: number; at: LatLon }

/** The coastline with points at most 4 km apart, found by grid cell. */
export class Coast {
  private rings: LatLon[][];
  private cells = new Map<string, CoastPoint[]>();

  constructor(private land: Polygons) {
    this.rings = landLines(land).coast.map((line) => {
      const out: LatLon[] = [];
      for (let i = 0; i < line.length - 1; i++) out.push(...between([line[i][1], line[i][0]], [line[i + 1][1], line[i + 1][0]], 4));
      const last = line[line.length - 1];
      if (vertex(last) !== vertex(line[0])) out.push([last[1], last[0]]);
      return out;
    });
    this.rings.forEach((ring, r) => ring.forEach((at, index) => {
      const key = `${Math.floor(at[0] / CELL)},${Math.floor(at[1] / CELL)}`;
      const list = this.cells.get(key);
      const point = { ring: r, index, at };
      if (list) list.push(point); else this.cells.set(key, [point]);
    }));
  }

  /** The nearest coast point within `maxKm`. */
  nearest(p: LatLon, maxKm: number): (CoastPoint & { km: number }) | null {
    const dLat = Math.ceil(maxKm / KM / CELL);
    const dLon = Math.ceil(maxKm / (KM * Math.cos((p[0] * Math.PI) / 180)) / CELL);
    let best: (CoastPoint & { km: number }) | null = null;
    const a = Math.floor(p[0] / CELL);
    const b = Math.floor(p[1] / CELL);
    for (let i = a - dLat; i <= a + dLat; i++) {
      for (let j = b - dLon; j <= b + dLon; j++) {
        for (const c of this.cells.get(`${i},${j}`) ?? []) {
          const d = km(p, c.at);
          if (d <= maxKm && (!best || d < best.km)) best = { ...c, km: d };
        }
      }
    }
    return best;
  }

  onLand([lat, lon]: LatLon): boolean {
    return this.land.some((polygon) => {
      let inside = false;
      const ring = polygon[0];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    });
  }

  /**
   * The coast from one point to another of the same ring. A closed ring has two ways; the one that stays closer to
   * `like` is taken. `null` for points of different rings and for a way that has nothing to do with `like`.
   */
  path(from: CoastPoint, to: CoastPoint, like: LatLon[]): LatLon[] | null {
    if (from.ring !== to.ring) return null;
    const ring = this.rings[from.ring];
    const way = (step: 1 | -1): LatLon[] => {
      const out: LatLon[] = [];
      for (let i = from.index; ; i = (i + step + ring.length) % ring.length) {
        out.push(ring[i]);
        if (i === to.index || out.length > ring.length) return out;
      }
    };
    const limit = 4 * lengthKm(like) + 200;
    // how far a way strays: the mean distance of a sample of its points from the outline
    const strays = (line: LatLon[]) => {
      const sample = line.filter((_, i) => i % Math.max(1, Math.floor(line.length / 40)) === 0);
      return sample.reduce((sum, p) => sum + Math.min(...like.map((q) => km(p, q))), 0) / sample.length;
    };
    const ways = [way(1), way(-1)].filter((line) => lengthKm(line) <= limit).map((line) => ({ line, off: strays(line) }));
    ways.sort((a, b) => a.off - b.off);
    return ways.length && ways[0].off <= 2 * NEAR_KM ? ways[0].line : null;
  }
}

const coasts = new WeakMap<Polygons, Coast>();

/** The coast of the land polygons; built once. */
export function coastOf(land: Polygons): Coast {
  let coast = coasts.get(land);
  if (!coast) coasts.set(land, (coast = new Coast(land)));
  return coast;
}

const shown = new WeakMap<LatLon[], LatLon[]>();

/**
 * How an area of the atlas is drawn: fitted to the coast, worked out once per outline. The outline itself, which may be
 * stored with a source, is not changed. Without land it is returned as it is.
 */
export function shownArea(outline: LatLon[], land: Polygons): LatLon[] {
  if (!land.length) return outline;
  let fitted = shown.get(outline);
  if (!fitted) shown.set(outline, (fitted = fitToCoast(outline, coastOf(land))));
  return fitted;
}

/** Area of a ring in square degrees, only to compare two shapes of one place. */
const area = (ring: LatLon[]) => Math.abs(ring.reduce((sum, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return sum + p[1] * q[0] - q[1] * p[0];
}, 0)) / 2;

/**
 * The outline with its coastal stretches replaced by the coastline. Unchanged where the coast cannot be followed (an
 * outline over several islands) and where the result would have a very different size (a narrow strip along the sea).
 */
export function fitToCoast(ring: LatLon[], coast: Coast): LatLon[] {
  const points = ring.flatMap((p, i) => between(p, ring[(i + 1) % ring.length], 10));
  const near = points.map((p) => {
    const hit = coast.nearest(p, SEA_KM);
    return hit && (hit.km <= NEAR_KM || !coast.onLand(p)) ? hit : null;
  });
  const n = points.length;
  const start = near.findIndex((h) => !h);
  if (start < 0) return ring; // nothing away from the coast: nothing to hold on to
  // walk once round from a point away from the coast, so that no coastal stretch is cut in two
  const order = Array.from({ length: n }, (_, k) => (start + k) % n);
  const stretches: { from: number; to: number }[] = [];
  for (let k = 0; k < n; k++) {
    if (!near[order[k]]) continue;
    const last = stretches[stretches.length - 1];
    const gap = last ? order.slice(last.to, k + 1).map((i) => points[i]) : [];
    if (last && (k === last.to + 1 || (lengthKm(gap) <= GAP_KM && near[order[last.to]]!.ring === near[order[k]]!.ring))) last.to = k;
    else stretches.push({ from: k, to: k });
  }
  const out: LatLon[] = [];
  let done = 0;
  for (const { from, to } of stretches) {
    const like = order.slice(from, to + 1).map((i) => points[i]);
    if (lengthKm(like) < NEAR_KM) continue;
    const path = coast.path(near[order[from]]!, near[order[to]]!, like);
    if (!path) continue;
    out.push(...order.slice(done, from).map((i) => points[i]), ...path);
    done = to + 1;
  }
  if (!done) return ring;
  out.push(...order.slice(done).map((i) => points[i]));
  const ratio = area(out) / area(ring);
  return ratio > 0.6 && ratio < 1.6 ? out : ring;
}
