/**
 * The drawing of the land outlines, shared by the map and time view (`place-date-lab.component.ts`) and the small
 * locator map of the source page (`place-mini-map.component.ts`). The outlines are Natural Earth (public domain),
 * bundled in `assets/place-date/europe.geojson`; no map server is contacted.
 */

import { MapView, project } from './geo';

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

/** Clears the canvas and draws a graticule every five degrees and the land. */
export function drawLand(canvas: HTMLCanvasElement | undefined, view: MapView, polygons: Land): void {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = '#eceae1';
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = 'rgba(120,120,120,0.12)';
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
  ctx.strokeStyle = '#b7b3a3';
  for (const poly of polygons) {
    ctx.beginPath();
    for (const ring of poly) {
      ring.forEach((pt, i) => {
        const p = project(view, pt[1], pt[0]);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.stroke();
  }
}
