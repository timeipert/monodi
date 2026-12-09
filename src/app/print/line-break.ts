/**
 * Optimal line breaking of a paragraph (Knuth and Plass, "Breaking paragraphs into lines", 1981).
 *
 * What it is for: justified text in narrow columns. A first-fit breaker fills each line as far as it goes and leaves the
 * remainder to the next one, so a line that ends early gets wide gaps and the next one is cramped. This breaker looks at the
 * whole paragraph and chooses the breaks that make the gaps of all lines as even as possible, with hyphenation where it
 * helps, and with spaces that may shrink a little as well as stretch.
 *
 * The paragraph is a list of items: boxes (words or parts of words, of a natural width that may give a little), glue (the space
 * between words: natural width, how far it may stretch and shrink) and penalties (places where a word may be cut: the width of the hyphen that
 * appears there, what the break costs, whether it shows a hyphen). The function returns where to break; the caller builds
 * the lines. It has no dependency on a PDF library, see `line-break.spec.ts`.
 *
 * Simplifications against the paper: one kind of glue per line ratio, fitness classes as in TeX, no looseness, no
 * discretionary with pre- and post-break text (a hyphen only adds width).
 */

export interface BreakItem {
  kind: 'box' | 'glue' | 'penalty';
  /** Box and glue: the natural width. Penalty: the width added when the line breaks here (a hyphen), else 0. */
  width: number;
  /**
   * How far the item may grow and shrink (pt). Glue: the gap between words. A box may do so as well, when the letters of a word
   * may be widened or narrowed a little (the text is drawn with its glyphs scaled by a few per cent): a line is then stretched
   * by the same ratio in its glue and in its boxes.
   */
  stretch?: number;
  shrink?: number;
  /** Penalty only: the cost of breaking here (0 = free, 50 = a hyphen as TeX sets it); `Infinity` forbids the break. */
  penalty?: number;
  /** Penalty only: a break that shows a hyphen; two in a row are discouraged. */
  flagged?: boolean;
}

export interface BreakParams {
  /** The width of the n-th line (0-based). */
  lineWidth: (line: number) => number;
  /**
   * How far a line may be stretched (ratio of the stretch of its glue) at the passes: the first that finds a solution wins.
   * The last pass, `Infinity`, accepts any line that is not too wide (a line of a single word has no glue to stretch);
   * such a line costs `MAX_BADNESS`, so the breaker still avoids as many of them as it can.
   */
  tolerances?: number[];
  /** Added to the badness of every line before it is squared: more lines cost more. */
  linePenalty?: number;
  /** A hyphenated line directly above another one. */
  doubleHyphen?: number;
  /** A hyphenated line directly above the last line. */
  finalHyphen?: number;
  /** Two neighbouring lines whose looseness differs by more than one class (a tight line above a loose one). */
  adjacent?: number;
  /** A third hyphenated line in a row (on top of `doubleHyphen`). */
  tripleHyphen?: number;
  /** A last line whose natural width is below `minLast`: a word or two letters left alone at the end of a paragraph. */
  shortLast?: number;
  /** The natural width (pt) below which the last line costs `shortLast`; 0 switches it off. */
  minLast?: number;
  /**
   * At the passes up to this tolerance a short last line and a third hyphenated line in a row are not accepted at all: the breaker first
   * looks for a solution without them in which no line is stretched beyond it, and only then compares their cost with that of loose lines.
   * (Without this, the solution of the first pass always wins, whatever the later passes could find.)
   */
  strictUpTo?: number;
}

/** The badness of a line that is stretched without end (a line of one word) or far beyond the tolerance, as in TeX (`inf_bad`). */
const MAX_BADNESS = 10000;
const DEFAULTS = { tolerances: [1.5, 2, 3, 8, 40, Infinity], linePenalty: 10, doubleHyphen: 3000, finalHyphen: 5000, adjacent: 4000, tripleHyphen: 250000, shortLast: 20000, minLast: 0, strictUpTo: 2 };

interface Node { pos: number; line: number; d: number; fit: number; flagged: boolean; /** hyphenated lines in a row up to and including this one */ run: number; prev: Node | null; w: number; y: number; z: number }

/**
 * Where to break `items`: the indexes (of glue or penalty items) after which a new line starts, in order, not counting the
 * end of the paragraph. `null` when no line breaking is possible (a box wider than its line that cannot be cut): the caller
 * falls back to a simpler method. The last line is not stretched.
 */
export function breakLines(input: BreakItem[], params: BreakParams): number[] | null {
  if (!input.length) return [];
  const p = { ...DEFAULTS, ...params };
  // the paragraph ends with glue that stretches without limit (the last line is as short as it likes) and a forced break
  const items: BreakItem[] = [...input, { kind: 'glue', width: 0, stretch: 1e9, shrink: 0 }, { kind: 'penalty', width: 0, penalty: -Infinity }];
  const n = items.length;
  const SW = new Float64Array(n + 1);
  const SY = new Float64Array(n + 1);
  const SZ = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const solid = it.kind !== 'penalty';
    SW[i + 1] = SW[i] + (solid ? it.width : 0);
    SY[i + 1] = SY[i] + (solid ? it.stretch ?? 0 : 0);
    SZ[i + 1] = SZ[i] + (solid ? it.shrink ?? 0 : 0);
  }
  const nextBox = (b: number): number => { let k = b + 1; while (k < n && items[k].kind !== 'box') k++; return k; };

  const run = (tolerance: number): number[] | null => {
    let active: Node[] = [{ pos: -1, line: 0, d: 0, fit: 1, flagged: false, run: 0, prev: null, w: 0, y: 0, z: 0 }];
    for (let b = 0; b < n; b++) {
      const it = items[b];
      const legal = it.kind === 'glue' ? b > 0 && items[b - 1].kind === 'box' : it.kind === 'penalty' && (it.penalty ?? 0) < Infinity;
      if (!legal) continue;
      const forced = it.kind === 'penalty' && it.penalty === -Infinity;
      const bestD = [Infinity, Infinity, Infinity, Infinity];
      const bestA: (Node | null)[] = [null, null, null, null];
      const keep: Node[] = [];
      for (const a of active) {
        const width = SW[b] - a.w + (it.kind === 'penalty' ? it.width : 0);
        const stretch = SY[b] - a.y;
        const shrink = SZ[b] - a.z;
        const room = p.lineWidth(a.line);
        const r = width < room ? (stretch > 0 ? (room - width) / stretch : Infinity) : width > room ? (shrink > 0 ? (room - width) / shrink : -Infinity) : 0;
        if (r >= -1 && !forced) keep.push(a);                    // a line that is already overfull here never gets better
        if (r < -1 || r > tolerance) continue;
        if (tolerance <= p.strictUpTo && ((forced && p.minLast > 0 && width < p.minLast) || (it.kind === 'penalty' && it.flagged && a.run >= 2))) continue;
        const pen = it.kind === 'penalty' ? it.penalty ?? 0 : 0;
        let d = (p.linePenalty + Math.min(100 * Math.abs(r) ** 3, MAX_BADNESS)) ** 2;
        if (pen > 0) d += pen * pen; else if (pen > -Infinity) d -= pen * pen;
        const flagged = it.kind === 'penalty' && !!it.flagged;
        if (flagged && a.flagged) d += p.doubleHyphen;
        if (flagged && a.run >= 2) d += p.tripleHyphen;
        if (forced && a.flagged) d += p.finalHyphen;
        if (forced && p.minLast > 0 && width < p.minLast) d += p.shortLast;
        const fit = r < -0.5 ? 0 : r <= 0.5 ? 1 : r <= 1 ? 2 : 3;
        if (Math.abs(fit - a.fit) > 1) d += p.adjacent;
        d += a.d;
        if (d < bestD[fit]) { bestD[fit] = d; bestA[fit] = a; }
      }
      active = keep;
      const least = Math.min(...bestD);
      for (let fit = 0; fit < 4; fit++) {
        const a = bestA[fit];
        if (!a || bestD[fit] > least + p.adjacent) continue;
        const k = forced ? n : nextBox(b);
        active.push({ pos: b, line: a.line + 1, d: bestD[fit], fit, flagged: it.kind === 'penalty' && !!it.flagged, run: it.kind === 'penalty' && it.flagged ? a.run + 1 : 0, prev: a, w: SW[k], y: SY[k], z: SZ[k] });
      }
      if (!active.length) return null;
      if (forced) break;
    }
    let best: Node | null = null;
    for (const a of active) if (a.pos === n - 1 && (!best || a.d < best.d)) best = a;
    if (!best) return null;
    const out: number[] = [];
    for (let a: Node | null = best.prev; a && a.pos >= 0; a = a.prev) out.push(a.pos);
    return out.reverse();
  };

  for (const tolerance of p.tolerances) {
    const found = run(tolerance);
    if (found) return found;
  }
  return null;
}
