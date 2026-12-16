/**
 * Data and layout of the "Signs" view of Map & time: which sign snippets a manuscript has, and where the
 * cards that show them stand on the map and on the time axis. Pure functions; the component draws them.
 * A *sign* here is one snippet of the notation documentation (`annotationItems` of a source: a polygon on a
 * line of a page image, with its pattern code).
 */

import { boundsOf, Rect } from '../../iiif-crop';
import { compareFolios, folioOf, lineNumberOf } from '../../notation-doc';
import { baseCode, compareForTable } from '../../notation-order';
import type * as VM from '../../types/model';
import { FuzzyDate } from '../date-parse';
import { FuzzyPlace } from '../geo';

export interface SignSample {
  itemId: string;
  pattern: string;
  variant: string;
  region: VM.AnnotationRegion;
  /** Outline of the sign and its rectangle, in percent of the page. */
  points: string;
  rect: Rect;
  /** `fol. 8r, line 6` */
  where: string;
}

export interface SignSource {
  id: string;
  sigle: string;
  manifestUrl: string;
  place: FuzzyPlace | null;
  placeText: string;
  date: FuzzyDate | null;
  dateText: string;
  /** Per pattern code, the snippets in book order; snippets without a variant letter first. */
  signs: Map<string, SignSample[]>;
}

/** What the view needs to know about a source (a row of Map & time, and the stored source). */
export interface SignRow { id: string; sigle: string; place: FuzzyPlace | null; placeText: string; date: FuzzyDate | null; dateText: string }
export interface SignSourceData {
  id: string;
  iiifManifestUrl?: string;
  annotationRegions?: VM.AnnotationRegion[];
  annotationItems?: VM.AnnotationItem[];
}

/** The manuscripts among `rows` that have at least one sign snippet. */
export function signSources(rows: readonly SignRow[], sources: readonly SignSourceData[]): SignSource[] {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const out: SignSource[] = [];
  for (const row of rows) {
    const source = byId.get(row.id);
    if (!source?.annotationItems?.length) continue;
    const regions = new Map((source.annotationRegions ?? []).map((r): [string, VM.AnnotationRegion] => [r.id, r]));
    const found: { sample: SignSample; folio: string; line: number }[] = [];
    for (const item of source.annotationItems) {
      const region = regions.get(item.regionId);
      const pattern = baseCode(item.pattern);
      const rect = boundsOf(item.points);
      if (!region || !pattern || !rect) continue;
      const folio = folioOf(region);
      const line = lineNumberOf(region);
      const where = [folio ? 'fol. ' + folio : '', line === null ? '' : 'line ' + line].filter(Boolean).join(', ');
      found.push({ sample: { itemId: item.id, pattern, variant: (item.variant ?? '').trim(), region, points: item.points, rect, where }, folio, line: line ?? 0 });
    }
    if (!found.length) continue;
    found.sort((a, b) => a.sample.variant.localeCompare(b.sample.variant) || compareFolios(a.folio, b.folio) || a.line - b.line || a.sample.rect.x - b.sample.rect.x);
    const signs = new Map<string, SignSample[]>();
    for (const f of found) signs.set(f.sample.pattern, [...(signs.get(f.sample.pattern) ?? []), f.sample]);
    out.push({ id: row.id, sigle: row.sigle || '(no siglum)', manifestUrl: source.iiifManifestUrl ?? '', place: row.place, placeText: row.placeText, date: row.date, dateText: row.dateText, signs });
  }
  return out;
}

/** The patterns of the manuscripts with the number of manuscripts that have each: the most widespread first. */
export function patternCounts(sources: readonly SignSource[]): { pattern: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of sources) for (const p of s.signs.keys()) counts.set(p, (counts.get(p) ?? 0) + 1);
  return [...counts].map(([pattern, count]) => ({ pattern, count }))
    .sort((a, b) => b.count - a.count || compareForTable(a.pattern, b.pattern));
}

/**
 * A rectangle around the sign that is square in pixels, so that every tile has the same shape. `pageW`/`pageH`
 * are the page's size in pixels; without them a portrait page (3 : 4) is assumed.
 */
export function squareAround(r: Rect, pageW?: number, pageH?: number, grow = 1.4): Rect {
  const W = pageW && pageW > 0 ? pageW : 3;
  const H = pageH && pageH > 0 ? pageH : 4;
  const side = Math.min(Math.max((r.w / 100) * W, (r.h / 100) * H) * grow, W, H);
  const w = (side / W) * 100;
  const h = (side / H) * 100;
  const x = Math.min(Math.max(r.x + r.w / 2 - w / 2, 0), 100 - w);
  const y = Math.min(Math.max(r.y + r.h / 2 - h / 2, 0), 100 - h);
  return { x, y, w, h };
}

/** The year a date is placed at on the time axis: the middle of its likely span. */
export function middleYear(d: FuzzyDate): number {
  return Math.round((d.coreFrom + d.coreTo) / 2);
}

/** Items that stand closer than `radius` pixels to the first of a group form one node, at their mean position. */
export function cluster<T>(items: readonly T[], at: (t: T) => { x: number; y: number }, radius: number): { x: number; y: number; items: T[] }[] {
  const groups: { first: { x: number; y: number }; items: T[]; sx: number; sy: number }[] = [];
  for (const item of items) {
    const p = at(item);
    const g = groups.find((c) => Math.hypot(c.first.x - p.x, c.first.y - p.y) <= radius);
    if (g) { g.items.push(item); g.sx += p.x; g.sy += p.y; }
    else groups.push({ first: p, items: [item], sx: p.x, sy: p.y });
  }
  return groups.map((g) => ({ x: g.sx / g.items.length, y: g.sy / g.items.length, items: g.items }));
}

export interface Box { left: number; top: number; w: number; h: number }

const overlap = (a: Box, b: Box, gap: number): boolean =>
  a.left < b.left + b.w + gap && b.left < a.left + a.w + gap && a.top < b.top + b.h + gap && b.top < a.top + a.h + gap;

/**
 * A free place beside each node for its card, in the order of the nodes (put the important ones first). A card
 * stays inside the area and covers neither another card nor another node; `null` if there is no room for it.
 */
export function placeCards(nodes: readonly { x: number; y: number; w: number; h: number }[], width: number, height: number): (Box | null)[] {
  const taken: Box[] = nodes.map((n) => ({ left: n.x - 6, top: n.y - 6, w: 12, h: 12 }));
  return nodes.map(({ x, y, w, h }) => {
    for (const d of [10, 40, 80]) {
      const spots: [number, number][] = [
        [x + d, y - h / 2], [x - w - d, y - h / 2], [x - w / 2, y - h - d], [x - w / 2, y + d],
        [x + d, y - h - d], [x + d, y + d], [x - w - d, y - h - d], [x - w - d, y + d],
      ];
      for (const [left, top] of spots) {
        const box = { left, top, w, h };
        if (left < 4 || top < 4 || left + w > width - 4 || top + h > height - 4) continue;
        if (taken.some((t) => overlap(box, t, 4))) continue;
        taken.push(box);
        return box;
      }
    }
    // the button that stands for the node takes room too
    taken.push({ left: x + 6, top: y - 10, w: 48, h: 20 });
    return null;
  });
}

/**
 * Columns for the time axis: items whose positions are closer than a column's width form one column. The columns
 * are kept apart (`gap`), so a column may stand a little beside its own year.
 */
export function columns<T>(items: readonly T[], x: (t: T) => number, width: number, gap = 6): { x: number; left: number; items: T[] }[] {
  const sorted = [...items].sort((a, b) => x(a) - x(b));
  const groups: { first: number; items: T[] }[] = [];
  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && x(item) - last.first < width + gap) last.items.push(item);
    else groups.push({ first: x(item), items: [item] });
  }
  let right = -Infinity;
  return groups.map((g) => {
    const mean = g.items.reduce((sum, i) => sum + x(i), 0) / g.items.length;
    const left = Math.max(mean - width / 2, right + gap);
    right = left + width;
    return { x: mean, left, items: g.items };
  });
}
