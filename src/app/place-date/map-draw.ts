/**
 * The drawing of the land outlines, shared by the map and time view (`place-date-lab.component.ts`) and the small
 * locator map of the source page (`place-mini-map.component.ts`). The outlines are Natural Earth (public domain),
 * bundled in `assets/place-date/europe.geojson`; no map server is contacted.
 */

import { MapView, project } from './geo';
import { landLines } from './coast';
import { DrawnLayer, neighboursOf } from './map-layers';
import { PlacedSite, placeSites, Site, TOWN_YEARS } from './sites';

/** Polygons, each a list of rings of `[lon, lat]`. */
export type Land = number[][][][];

let land: Promise<Land> | null = null;

/** The outlines, loaded once. An empty list if the file cannot be read: a map still works without them. */
export function loadLand(): Promise<Land> {
  if (!land) {
    land = fetch('assets/place-date/europe.geojson')
      .then((res) => res.json())
      .then((gj) => {
        const polys: Land = [];
        for (const f of gj.features) {
          const g = f.geometry;
          const list = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
          for (const p of list) polys.push(p);
        }
        return polys;
      })
      .catch(() => {
        land = null; // the next map tries again
        return [] as Land;
      });
  }
  return land;
}

/** The places a map shows besides the sources, and the year they are shown for. */
export interface DrawnPlaces {
  sites: Site[];
  year: number;
  /** How strongly the marks are drawn, 15 to 100. */
  strength: number;
  /** The seats where a source of the list is from; the other seats are drawn fainter. */
  used: ReadonlySet<Site>;
}

export interface MapExtras {
  places?: DrawnPlaces;
  /** The outlines of a layer, drawn over the land. */
  layer?: DrawnLayer;
  /** Index of the outline under the pointer, -1 for none. */
  hovered?: number;
  /** Draw the borders of today's countries. */
  borders?: boolean;
}

/**
 * Clears the canvas and draws a graticule every five degrees, the land with its coastline and, as asked, the borders of
 * today, the outlines of a layer and places. Returns the marks of the places drawn, to find the one under the pointer.
 */
export function drawLand(canvas: HTMLCanvasElement | undefined, view: MapView, polygons: Land, extras: MapExtras = {}): PlacedSite[] {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return [];
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = 'rgba(0,0,0,0.05)';
  for (let lat = 30; lat <= 70; lat += 5) {
    const a = project(view, lat, view.lon - 90);
    const b = project(view, lat, view.lon + 90);
    ctx.beginPath(); ctx.moveTo(0, a.y); ctx.lineTo(view.width, b.y); ctx.stroke();
  }
  for (let lon = -20; lon <= 40; lon += 5) {
    const a = project(view, 75, lon);
    const b = project(view, 25, lon);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const trace = (line: number[][]) => line.forEach((pt, i) => {
    const p = project(view, pt[1], pt[0]);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  // the land, country by country; the thin white outline closes the hairline gaps between neighbours
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (const poly of polygons) {
    ctx.beginPath();
    for (const ring of poly) { trace(ring); ctx.closePath(); }
    ctx.fill('evenodd');
    ctx.stroke();
  }
  const lines = landLines(polygons);
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = '#a8a8a8';
  ctx.beginPath();
  lines.coast.forEach(trace);
  ctx.stroke();
  if (extras.borders) {
    // dashed, so that a border of today is not taken for one of a historical layer
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    lines.borders.forEach(trace);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (extras.layer) drawOutlines(ctx, view, extras.layer, extras.hovered ?? -1);
  const marks = extras.places ? drawSites(ctx, view, extras.places) : [];
  // where the outlines and places are from, above the credit of the land
  const credits = [extras.layer?.credit, extras.places && 'Places: Wikidata (not checked), Buringh 2021, Stanford atlas. Point at a mark for its source.'];
  credits.filter((c): c is string => !!c).reverse().forEach((c, i) => write(ctx, c, 8, view.height - 29 - 13 * i, '11px', '#666', 'left'));
  return marks;
}

/** Text with a white halo, so that it reads over lines. */
function write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'center'): void {
  ctx.font = `${font} system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/** Small and as faint as set, under the black dots of the sources: a square for a seat, a ring for a town, a cross for a monastery. */
function drawSites(ctx: CanvasRenderingContext2D, view: MapView, places: DrawnPlaces): PlacedSite[] {
  const marks = placeSites(places.sites, (s) => project(view, s.at[0], s.at[1]), view.width, view.height);
  const at = Math.max(0, TOWN_YEARS.findIndex((y) => y >= places.year - 50));
  ctx.save();
  ctx.lineWidth = 1.2;
  for (const { site, x, y } of marks) {
    const seat = site.k === 'arch' || site.k === 'seat';
    const used = seat && places.used.has(site);
    ctx.globalAlpha = (places.strength / 100) * (seat && !used ? 0.45 : 1);
    ctx.beginPath();
    if (site.k === 'arch' || site.k === 'seat') {
      // a used seat is larger, so that it shows around the dot of its source
      const r = (site.k === 'arch' ? 3.5 : 2.2) + (used ? 3 : 0);
      ctx.fillStyle = site.k === 'arch' ? '#000000' : '#333333';
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    } else if (site.k === 'town') {
      ctx.strokeStyle = '#000000';
      ctx.arc(x, y, Math.min(5, 1.5 + Math.sqrt(site.pop?.[at] ?? 0) / 2.5), 0, 2 * Math.PI);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#444444';
      ctx.moveTo(x - 2.5, y); ctx.lineTo(x + 2.5, y);
      ctx.moveTo(x, y - 2.5); ctx.lineTo(x, y + 2.5);
      ctx.stroke();
    }
  }
  ctx.restore();
  return marks;
}
/**
 * The outlines of a layer, thin and without names. Names appear for the outline under the pointer, which is also drawn
 * more strongly, and for its neighbours.
 */
function drawOutlines(ctx: CanvasRenderingContext2D, view: MapView, layer: DrawnLayer, hovered: number): void {
  const { outlines, strength } = layer;
  if (!outlines.length) return;
  const points = outlines.map((o) => o.ring.map(([lat, lon]) => project(view, lat, lon)));
  const add = (i: number) => {
    points[i].forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000000';
  ctx.globalAlpha = strength / 100;
  ctx.lineWidth = 0.8;
  // one path for all, so that a border that two outlines share is not drawn twice as dark
  ctx.beginPath();
  outlines.forEach((_, i) => add(i));
  ctx.stroke();

  const named = hovered >= 0 && hovered < outlines.length;
  if (named) {
    ctx.beginPath();
    add(hovered);
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.globalAlpha = Math.min(1, strength / 100 + 0.4);
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  if (named) {
    const name = (i: number, font: string, color: string) => {
      // an outline that is not in the picture gets no name; a name whose place is outside moves to the edge
      const xs = points[i].map((p) => p.x);
      const ys = points[i].map((p) => p.y);
      if (Math.max(...xs) < 0 || Math.min(...xs) > view.width || Math.max(...ys) < 0 || Math.min(...ys) > view.height) return;
      const at = project(view, outlines[i].at.lat, outlines[i].at.lon);
      ctx.font = font;
      const half = ctx.measureText(outlines[i].label).width / 2 + 4;
      const x = Math.min(Math.max(at.x, half), view.width - half);
      const y = Math.min(Math.max(at.y, 10), view.height - 18);
      ctx.fillStyle = color;
      ctx.strokeText(outlines[i].label, x, y);
      ctx.fillText(outlines[i].label, x, y);
    };
    for (const i of neighboursOf(outlines)[hovered]) name(i, '11px system-ui, sans-serif', '#555555');
    name(hovered, '600 12px system-ui, sans-serif', '#000000');
  }

  ctx.restore();
}
