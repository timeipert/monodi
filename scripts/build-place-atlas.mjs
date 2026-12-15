#!/usr/bin/env node
/**
 * Converts the GeoJSON files of the "Digital Atlas of Dioceses and Ecclesiastical Provinces in Late Medieval Europe
 * (1200-1500)" (Dorin, Romani, Womack, Schlansky; Stanford Digital Repository 2021, https://doi.org/10.25740/rh195hm5975,
 * licence CC BY 3.0) into two compact region-library packs for the place-and-date lab
 * (`src/app/place-date/region-library.ts`, `documentation/PLACE-DATE-LAB.md`).
 *
 * Usage:
 *   node scripts/build-place-atlas.mjs --in <folder with province1250.json … diocese1450.json> [--out src/assets/place-date/atlas]
 *                                      [--provinces-km 2.5] [--dioceses-km 2]
 *
 * Input: the files `province1250|1350|1450.json` and `diocese1250|1350|1450.json` of the atlas ("1250" is the map of the
 * 13th century, "1350" of the 14th, "1450" of the 15th; where boundaries changed within a century the atlas shows the
 * longest-lasting ones). Each file holds about 450,000 to 700,000 vertices, far too many for a browser, so the outlines are
 * simplified (Douglas-Peucker, tolerance in kilometres) and rounded to 0.001 degree (about 100 m).
 *
 * Output: `provinces.geojson` and `dioceses.geojson`, each a GeoJSON FeatureCollection of `Polygon` features that
 * `libraryFromGeoJson` reads (properties `id`, `name`, `aliases`, `from`, `to`, `note`, `source`). One feature per jurisdiction
 * and century map, valid in the years of that map's century, cut to the founding and suppression years of the jurisdiction.
 *
 * Lossy steps, all stated in the `note` of the feature: only the largest part of a multi-part outline is kept (islands and
 * exclaves are dropped, with their share of the area), holes are dropped, and the outline is simplified.
 *
 * Names: the atlas gives modern vernacular names, sometimes with alternatives in brackets ("Koper (Capodistria)"). The files
 * hold these bare names in `aliases`. They are not meant to be matched as they are: the app's loader
 * (`expandAtlasAliases` in `src/app/place-date/region-library.ts`) adds the words for diocese or province in several languages
 * ("Diocese of Utrecht", "Bistum Utrecht", "diocèse de Utrecht") and the other names that the built-in gazetteer knows for the
 * place ("Lüttich" for "Liège"). The bare place name alone must keep reading as the city.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
if (!args.in) {
  console.error('usage: node scripts/build-place-atlas.mjs --in <folder> [--out <folder>] [--provinces-km 2.5] [--dioceses-km 2]');
  process.exit(1);
}
const OUT = args.out ?? 'src/assets/place-date/atlas';
const TOLERANCE_KM = { provinces: Number(args['provinces-km'] ?? 2.5), dioceses: Number(args['dioceses-km'] ?? 2) };
/** Years covered by each century map. */
const WINDOW = { 1250: [1200, 1299], 1350: [1300, 1399], 1450: [1400, 1500] };
const SOURCE = 'Dorin, Romani, Womack, Schlansky: Digital Atlas of Dioceses and Ecclesiastical Provinces in Late Medieval Europe (1200-1500), Stanford Digital Repository 2021, doi:10.25740/rh195hm5975, CC BY 3.0; simplified';

/** Douglas-Peucker on a ring of [lon, lat], tolerance in degrees of latitude; iterative, so long rings do not overflow the stack. */
function simplify(ring, tol) {
  const cos = Math.cos((ring[0][1] * Math.PI) / 180);
  const pts = ring.map(([x, y]) => [x * cos, y]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  // a closed ring starts and ends at the same point, which has no direction: split it first at the vertex farthest from the start
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > farD) { farD = d; far = i; }
  }
  if (far === 0) return ring.slice(0, 4);
  keep[far] = 1;
  const stack = [[0, far], [far, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let at = -1;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring.slice(0, 4);
}

const ringArea = (r) => {
  let s = 0;
  for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s) / 2;
};

/** Largest part of a (Multi)Polygon: its outer ring, and the share of the total area that the dropped parts held. */
function largestPart(geometry) {
  const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const sized = parts.map((p) => ({ ring: p[0], area: ringArea(p[0]) })).sort((a, b) => b.area - a.area);
  const total = sized.reduce((s, p) => s + p.area, 0) || 1;
  return { ring: sized[0].ring, dropped: sized.length - 1, droppedShare: 1 - sized[0].area / total };
}

/** `Koper (Capodistria)` → [`Koper`, `Capodistria`]; `Bamberg / Bambergensis` → both. */
function namesOf(raw) {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(raw);
  const all = m ? [m[1], ...m[2].split(/[,/;]/)] : raw.split(/\s*\/\s*/);
  return [...new Set(all.map((s) => s.trim()).filter(Boolean))];
}

const round = (r) => r.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);

for (const kind of ['provinces', 'dioceses']) {
  const prefix = kind === 'provinces' ? 'province' : 'diocese';
  const features = [];
  let vertices = 0;
  for (const slice of [1250, 1350, 1450]) {
    const json = JSON.parse(readFileSync(join(args.in, `${prefix}${slice}.json`), 'utf8'));
    const [w0, w1] = WINDOW[slice];
    for (const f of json.features) {
      const p = f.properties;
      const code = p.DioceseID;
      const raw = p.Dioc_Prov_;
      if (!code || !raw || !f.geometry) continue;
      // the atlas collects the dioceses that belong to no province under this name; it is no territory
      if (/^exempt diocese$/i.test(raw.trim())) continue;
      // years of existence: first and second period, cut to the century of the map
      const spans = [[p.StartDate1, p.EndDate1], [p.StartDate2, p.EndDate2]].filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && s > 0 && e > 0);
      const hit = spans.filter(([s, e]) => s <= w1 && e >= w0);
      const from = Math.max(w0, hit.length ? Math.min(...hit.map(([s]) => s)) : w0);
      const to = Math.min(w1, hit.length ? Math.max(...hit.map(([, e]) => e)) : w1);
      const { ring, dropped, droppedShare } = largestPart(f.geometry);
      const simple = round(simplify(ring, TOLERANCE_KM[kind] / 111));
      vertices += simple.length;
      const names = namesOf(raw);
      const notes = [`Map of the ${slice === 1250 ? '13th' : slice === 1350 ? '14th' : '15th'} century (the atlas shows the longest-lasting boundaries of the century).`];
      if (dropped) notes.push(`Only the largest part is kept; ${dropped} further ${dropped === 1 ? 'part' : 'parts'} (${Math.round(droppedShare * 100)} % of the area) omitted.`);
      if (p.Notes) notes.push(`Atlas note: ${p.Notes}`);
      features.push({
        type: 'Feature',
        properties: {
          id: `stanford:${code}:${slice}`,
          name: `${kind === 'provinces' ? 'Province of' : 'Diocese of'} ${names[0]}`,
          aliases: names,
          from, to,
          note: notes.join(' '),
          source: SOURCE,
        },
        geometry: { type: 'Polygon', coordinates: [simple] },
      });
    }
  }
  mkdirSync(OUT, { recursive: true });
  const text = JSON.stringify({ type: 'FeatureCollection', features });
  writeFileSync(join(OUT, `${kind}.geojson`), text);
  console.log(`${kind}: ${features.length} outlines, ${vertices} vertices, ${(text.length / 1024).toFixed(0)} KB`);
}
