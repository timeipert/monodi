/**
 * Colours of the manuscript dots on the maps and the time axis of Map & time, when one of the categories is chosen.
 * Without a choice the dots are black. Pure functions, no Angular.
 *
 * Centuries have an order, so they get one hue from light (early) to dark (late), in six steps. Other categories have
 * none: they get one of three hues and one of three shapes, so that nine can be told apart, also with a colour vision
 * deficiency; further values are grey "Other". The colours are a subset of the reference palette of the data-visualization
 * guidance used for this app and were checked for that (three hues: every pair distinct; six blues: every step distinct).
 */

export type ColourBy = 'century' | 'province' | 'order' | 'type';

export const COLOUR_CHOICES: { id: ColourBy; title: string }[] = [
  { id: 'century', title: 'Century' },
  { id: 'province', title: 'Church province' },
  { id: 'order', title: 'Order' },
  { id: 'type', title: 'Source type' },
];

export type DotShape = 'circle' | 'square' | 'diamond';

export interface Category {
  label: string;
  colour: string;
  shape: DotShape;
  count: number;
}

export interface SourceColours {
  /** Category by source id. */
  of: Map<string, Category>;
  /** The categories in the order of the legend. */
  legend: Category[];
}

export const HUES = ['#257de0', '#f47230', '#00b894'];
const SHAPES: DotShape[] = ['circle', 'square', 'diamond'];
export const OTHER_COLOUR = '#8c8c8c';
export const UNKNOWN_COLOUR = '#c4c4c4';

/** One colour and shape per value, the most frequent first; `null` or empty is "not known". */
export function colourByValue(values: ReadonlyMap<string, string | null | undefined>): SourceColours {
  const counts = new Map<string, number>();
  for (const v of values.values()) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const named = new Map<string, Category>(ranked.slice(0, HUES.length * SHAPES.length).map(([label, count], i) =>
    [label, { label, count, colour: HUES[i % HUES.length], shape: SHAPES[Math.floor(i / HUES.length)] }]));
  const other: Category = { label: 'Other', colour: OTHER_COLOUR, shape: 'circle', count: 0 };
  const unknown: Category = { label: 'Not known', colour: UNKNOWN_COLOUR, shape: 'circle', count: 0 };
  const of = new Map<string, Category>();
  for (const [id, v] of values) {
    const category = (v ? named.get(v) ?? other : unknown);
    if (category === other || category === unknown) category.count++;
    of.set(id, category);
  }
  return { of, legend: [...named.values(), ...[other, unknown].filter((c) => c.count)] };
}

const CENTURIES: { upTo: number; label: string; colour: string }[] = [
  { upTo: 10, label: '10th century or before', colour: '#84b9f3' },
  { upTo: 11, label: '11th century', colour: '#519ced' },
  { upTo: 12, label: '12th century', colour: '#257de0' },
  { upTo: 13, label: '13th century', colour: '#1b64be' },
  { upTo: 14, label: '14th century', colour: '#0f4a96' },
  { upTo: Infinity, label: '15th century or later', colour: '#092d5c' },
];

/** By the century of a year (`null`: not dated). The year 1200 belongs to the 12th century. */
export function colourByCentury(years: ReadonlyMap<string, number | null>): SourceColours {
  const made = CENTURIES.map((c) => ({ label: c.label, colour: c.colour, shape: 'circle' as DotShape, count: 0 }));
  const unknown: Category = { label: 'Not dated', colour: UNKNOWN_COLOUR, shape: 'circle', count: 0 };
  const of = new Map<string, Category>();
  for (const [id, year] of years) {
    const category = year === null ? unknown : made[CENTURIES.findIndex((c) => Math.ceil(year / 100) <= c.upTo)];
    category.count++;
    of.set(id, category);
  }
  return { of, legend: [...made, unknown].filter((c) => c.count) };
}

/** The outline of a dot of radius `r` as an SVG path. */
export function shapePath(shape: DotShape, x: number, y: number, r: number): string {
  if (shape === 'square') {
    const h = r * 0.89;
    return `M${x - h},${y - h}h${2 * h}v${2 * h}h${-2 * h}Z`;
  }
  if (shape === 'diamond') {
    const d = r * 1.25;
    return `M${x},${y - d}L${x + d},${y}L${x},${y + d}L${x - d},${y}Z`;
  }
  return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
}
