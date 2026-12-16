/**
 * The sizes a person has set in Map & time, kept in the browser. A size that was never set (or was reset) is
 * absent, and the style sheet's own size applies.
 */
export interface LabLayout {
  /** Which of map and source list are shown. */
  panes?: 'both' | 'map' | 'list';
  /** Width of the source list beside the map, in pixels. */
  listW?: number;
  /** Height of map and list, in pixels. */
  rowH?: number;
  /** Height of the time axis, in pixels; it scrolls if it holds more. */
  timeH?: number;
  /** Signs: height of the map, side of a picture, height of the side-by-side table. */
  signsH?: number;
  tile?: number;
  compareH?: number;
}

const KEY = 'monodi_lab_layout';

export function loadLayout(): LabLayout {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

/** Changes some sizes and keeps the rest; `undefined` resets one. */
export function saveLayout(change: LabLayout): LabLayout {
  const next: LabLayout = { ...loadLayout(), ...change };
  for (const k of Object.keys(next) as (keyof LabLayout)[]) if (next[k] === undefined) delete next[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // a full or blocked storage only means the sizes are not remembered
  }
  return next;
}

export const clampSize = (value: number, min: number, max: number): number => Math.round(Math.min(Math.max(value, min), max));
