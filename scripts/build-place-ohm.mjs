#!/usr/bin/env node
/**
 * Converts administrative boundaries of medieval Europe from OpenHistoricalMap (OHM, https://www.openhistoricalmap.org,
 * data in the public domain under CC0) into a region-library pack for the place-and-date lab
 * (`src/app/place-date/region-library.ts`, `documentation/PLACE-DATE-LAB.md`). The pack holds secular territories
 * (kingdoms, duchies, counties, margraviates, free cities) with the years in which each holds.
 *
 * Usage:
 *   node --max-old-space-size=6144 scripts/build-place-ohm.mjs --in <ohm-medieval-europe.json> [--out src/assets/place-date/atlas]
 *                                                              [--tolerance-km 3] [--verbose true]
 *
 * Input: the answer of the Overpass API of OHM (https://overpass-api.openhistoricalmap.org/api/interpreter) to this
 * query, which returns every relation with its way geometry (about 340 MB as of 2026-12-15, hence not part of the repository):
 *
 *   [out:json][timeout:300];
 *   relation["boundary"="administrative"]["admin_level"~"^[2-5]$"]
 *           ["start_date"~"^(0?[89][0-9]{2}|1[0-4][0-9]{2})"]["end_date"](35,-12,66,35);
 *   out geom;
 *
 * That is: administrative relations of the levels 2 to 5 (kingdom, duchy, county and the like) that began between the years
 * 800 and 1499 and have an end date, inside the box from 35 to 66 degrees north and from 12 degrees west to 35 degrees east.
 *
 * Output: `territories.geojson`, a GeoJSON FeatureCollection of `Polygon` features that `libraryFromGeoJson` reads
 * (properties `id`, `name`, `aliases`, `from`, `to`, `note`, `source`). `aliases` holds the names of the relation in the
 * languages that catalogues use (name, name:en, name:de, name:fr, name:la, name:it, name:es, name:nl, name:pt, name:ca and
 * the alternative names); the loader in the app (`expandTerritoryAliases`) adds the bare region names ("Aquitaine" for
 * "Duchy of Aquitaine") where they do not collide with a city.
 *
 * Lossy steps, all stated in the `note` of the feature: the outer ways of a relation are joined into rings; only the largest
 * ring is kept (islands and exclaves are dropped, with their share of the area), holes are dropped, and the outline is
 * simplified (Douglas-Peucker, tolerance in kilometres) and rounded to 0.001 degree. Relations that are defined only through
 * sub-areas (no outer ways of their own), whose ways do not close into a ring, whose ways do not close and whose largest ring covers
 * less than a quarter of the relation's bounding box (a fragment), whose largest part holds less than half of its area (scattered), or whose end date is before the start date are skipped and counted.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs, ringArea, roundRing, simplify } from './lib/place-pack-utils.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.in) {
  console.error('usage: node --max-old-space-size=6144 scripts/build-place-ohm.mjs --in <ohm-medieval-europe.json> [--out <folder>] [--tolerance-km 3]');
  process.exit(1);
}
const OUT = args.out ?? 'src/assets/place-date/atlas';
const TOLERANCE_KM = Number(args['tolerance-km'] ?? 3);
const NAME_LANGS = ['en', 'de', 'fr', 'la', 'it', 'es', 'nl', 'pt', 'ca', 'pl'];

/** First year of an OHM date (`0933`, `1032-09-06`, `1180`); `null` if there is none. */
const yearOf = (s) => {
  const m = /^(-?\d{1,4})/.exec(String(s ?? ''));
  return m ? Number(m[1]) : null;
};

/** Joins the way segments (arrays of [lon, lat]) into closed rings; segments that do not close are returned apart. */
function joinRings(segments) {
  const key = (p) => `${p[0]},${p[1]}`;
  const ends = new Map();
  const add = (k, i) => (ends.has(k) ? ends.get(k).push(i) : ends.set(k, [i]));
  segments.forEach((s, i) => { add(key(s[0]), i); add(key(s[s.length - 1]), i); });
  const used = new Uint8Array(segments.length);
  const rings = [];
  let open = 0;
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let ring = segments[i].slice();
    for (;;) {
      if (key(ring[0]) === key(ring[ring.length - 1]) && ring.length >= 4) break;
      const tail = key(ring[ring.length - 1]);
      const next = (ends.get(tail) ?? []).find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      const seg = segments[next];
      ring = ring.concat(key(seg[0]) === tail ? seg.slice(1) : seg.slice().reverse().slice(1));
    }
    if (key(ring[0]) === key(ring[ring.length - 1]) && ring.length >= 4) rings.push(ring); else open++;
  }
  return { rings, open };
}

function namesOfRelation(tags) {
  const out = [];
  const take = (v) => v && String(v).split(';').forEach((x) => { const t = x.trim(); if (t) out.push(t); });
  take(tags.name);
  take(tags.alt_name);
  for (const l of NAME_LANGS) { take(tags[`name:${l}`]); take(tags[`alt_name:${l}`]); }
  return [...new Set(out)];
}

const SOURCE = 'OpenHistoricalMap contributors (https://www.openhistoricalmap.org), CC0; simplified';
const json = JSON.parse(readFileSync(args.in, 'utf8'));
const features = [];
const skipped = { noName: 0, noOuterWays: 0, notClosed: 0, badDates: 0, mostlyLost: 0, scattered: 0 };
let vertices = 0;
for (const rel of json.elements) {
  const t = rel.tags ?? {};
  const names = namesOfRelation(t);
  const display = t['name:en'] || t.name;
  if (!display) { skipped.noName++; continue; }
  const from = yearOf(t.start_date);
  const to = yearOf(t.end_date);
  if (from === null || to === null || to < from) { skipped.badDates++; continue; }
  const segments = rel.members.filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '') && m.geometry?.length > 1).map((m) => m.geometry.map((p) => [p.lon, p.lat]));
  if (!segments.length) { skipped.noOuterWays++; continue; }
  const { rings, open } = joinRings(segments);
  if (!rings.length) { skipped.notClosed++; continue; }
  const sized = rings.map((r) => ({ r, a: ringArea(r) })).sort((x, y) => y.a - x.a);
  const total = sized.reduce((s, x) => s + x.a, 0) || 1;
  const dropped = sized.length - 1;
  // a relation whose largest part holds less than half of its area is scattered (islands, enclaves): one part is no outline of it
  if (dropped && sized[0].a / total < 0.5) { skipped.scattered++; if (args.verbose) console.log('scattered:', display, t.start_date, t.end_date); continue; }
  // when some boundary pieces did not close, the kept ring must still cover a fair part of the relation's own bounding box;
  // otherwise it is a fragment and would be a wrong outline (islands and exclaves that are dropped on purpose do not count)
  const b = rel.bounds;
  if (b && open) {
    const xs = sized[0].r.map((p) => p[0]);
    const ys = sized[0].r.map((p) => p[1]);
    const ringBox = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    const relBox = (b.maxlon - b.minlon) * (b.maxlat - b.minlat);
    if (relBox > 0 && ringBox / relBox < 0.25) { skipped.mostlyLost++; if (args.verbose) console.log('fragment:', display, t.start_date, t.end_date, Math.round((ringBox / relBox) * 100) + ' %'); continue; }
  }
  const simple = roundRing(simplify(sized[0].r, TOLERANCE_KM / 111));
  vertices += simple.length;
  const notes = [`OpenHistoricalMap relation ${rel.id}, administrative level ${t.admin_level}, ${t.start_date} to ${t.end_date}.`];
  if (dropped) notes.push(`Only the largest part is kept; ${dropped} further ${dropped === 1 ? 'part' : 'parts'} (${Math.round((1 - sized[0].a / total) * 100)} % of the area) omitted.`);
  if (open) notes.push(`${open} boundary ${open === 1 ? 'piece does' : 'pieces do'} not close into a ring and ${open === 1 ? 'is' : 'are'} left out.`);
  const about = t['description:en'] || t.description;
  if (about) notes.push(String(about).slice(0, 240));
  features.push({
    type: 'Feature',
    properties: { id: `ohm:r${rel.id}`, name: display, aliases: names, from, to, note: notes.join(' '), source: SOURCE },
    geometry: { type: 'Polygon', coordinates: [simple] },
  });
}
mkdirSync(OUT, { recursive: true });
const text = JSON.stringify({ type: 'FeatureCollection', features });
writeFileSync(join(OUT, 'territories.geojson'), text);
console.log(`territories: ${features.length} outlines of ${json.elements.length} relations, ${vertices} vertices, ${(text.length / 1024).toFixed(0)} KB; skipped`, skipped);
