import { MdInline } from './markdown';
import { FontStyle } from './rich-text';
import { BOUND_SPACE, bindSpaces, typo, typoPieces } from './typography';
import { BreakItem, breakLines } from './line-break';

/** Width of a line's pieces. */
export function lineWidth(line: MdLine): number {
  const last = line[line.length - 1];
  return last ? last.x + last.width : 0;
}

/** Raised text (`<sup>`): its size relative to the line's and how far it is lifted (in sizes of the line). */
export const SUP_SIZE = 0.68;
export const SUP_RISE = 0.36;

/** One run of text of a single style on a line, `x` relative to the line's left edge. */
export interface MdPiece { text: string; style: FontStyle; /** Small capitals: the text is measured and drawn as such. */ sc?: boolean; /** Raised and smaller, see `SUP_SIZE`. */ sup?: boolean; grey?: boolean; href?: string; x: number; width: number; /** Room in front of the text inside the piece (pt): the text is drawn at `x + lead`. */ lead?: number }
export type MdLine = MdPiece[];

type Measure = (text: string, style: FontStyle, size: number, sc?: boolean) => number;

/** Where a word may be hyphenated: the word as its fragments (`['Hand', 'schrift']`), or `null` when it stays whole. */
export type Hyphenate = (word: string) => string[] | null;

const URL_START = /^(?:https?:\/\/|www\.)/i;

interface Atom { pieces: Omit<MdPiece, 'x'>[]; width: number }
type Entry = { atom: Atom } | { newline: true };

/** Justified text: how far the space between words may grow and shrink, in space widths (the glue of the line breaker). */
export const SPACE_STRETCH = 0.5;
export const SPACE_SHRINK = 1 / 3;
/**
 * How far the glyphs of a justified line may be widened or narrowed (a fraction of their width; pdfTeX's font expansion is
 * 0.02 as well): the caller draws the line with its letters scaled horizontally. A few per cent cannot be seen, and it
 * doubles what a narrow column has to give where the words are long.
 */
export const GLYPH_EXPANSION = 0.02;
/** What a break at a hyphen costs (TeX: 50) and what a break inside a web address costs. */
const HYPHEN_PENALTY = 50;
const URL_PENALTY = 100;

/**
 * Breaks inline Markdown into lines of at most `maxW` (the first line `firstW` if given).
 * Pieces that touch without whitespace between them (`**bold**,`) stay on one line; a single
 * word wider than a line is cut by characters. `bold` sets the whole text bold (headings).
 * A single word that does not fit on the rest of a line is hyphenated where `opts.hyphenate` allows (and after a hyphen
 * it already has). Independent of jsPDF: the caller supplies how to measure.
 *
 * `opts.justify`: the text will be justified. The breaks are then chosen for the whole paragraph (`line-break.ts`: even gaps,
 * hyphens where they help), with spaces that may stretch by `SPACE_STRETCH` and shrink by `SPACE_SHRINK` of a space and letters
 * that may be drawn `GLYPH_EXPANSION` wider or narrower, all at the same ratio. A line may come out wider than `maxW`, by what
 * the spaces and letters can give back: the caller closes it up when it draws (`drawMdLines`). The pieces carry their natural
 * positions. Where no such breaking exists (a word wider than the column that cannot be cut) the first-fit method below is used.
 */
export function layoutInlines(ins: MdInline[], size: number, maxW: number, measure: Measure, opts: { bold?: boolean; firstW?: number; hyphenate?: Hyphenate; justify?: boolean } = {}): MdLine[] {
  const lines: MdLine[] = [[]];
  let x = 0;
  let limit = opts.firstW ?? maxW;
  const space = measure(' ', 'normal', size);
  let atom: Atom = { pieces: [], width: 0 };

  const newLine = () => { lines.push([]); x = 0; limit = maxW; };
  const styleOf = (i: MdInline): FontStyle => (opts.bold || i.bold ? 'bold' : i.italic ? 'italic' : 'normal');

  /** A word in the parts at which it may be cut: a web address after a slash, a dot, …; other words at their syllables (`opts.hyphenate`) and after a hyphen they have. */
  const fragmentsOf = (p: Atom['pieces'][number]): { frags: string[]; url: boolean } => {
    const frags: string[] = [];
    // A reference with a bound space ("Pa 1139", "S. 217") is never cut
    if (p.text.includes(' ')) return { frags: [p.text], url: false };
    // A web address breaks after a slash, a dot, a hyphen, "?", "&", "=" or "#" and never gets a hyphen of its own.
    const url = URL_START.test(p.text);
    if (url) frags.push(...p.text.split(/(?<=[/.\-?&=#])/).filter(Boolean));
    else for (const part of p.text.split(/(?<=[-\u2013])/)) {
      const inner = opts.hyphenate?.(part.replace(/[-\u2013]$/, ''));
      if (inner && inner.length > 1 && inner.join('') === part.replace(/[-\u2013]$/, '')) {
        inner.forEach((f, k) => frags.push(k === inner.length - 1 ? f + part.slice(inner.join('').length) : f));
      } else frags.push(part);
    }
    return { frags, url };
  };

  /** The longest start of a single word that fits in `room` with its hyphen, and what is left of the word. */
  const splitWord = (a: Atom, room: number): { head: Atom; rest: Atom } | null => {
    if (a.pieces.length !== 1) return null;
    const p = a.pieces[0];
    const { frags, url } = fragmentsOf(p);
    for (let k = frags.length - 1; k >= 1; k--) {
      const head = frags.slice(0, k).join('');
      const hyphen = url || /[-\u2013]$/.test(head) ? '' : '-';
      const w = measure(head + hyphen, p.style, p.sup ? size * SUP_SIZE : size, p.sc);
      if (w > room) continue;
      const rest = frags.slice(k).join('');
      if (head.length < 2 || rest.length < 3) continue;   // no single letter left at either end
      if (url && head.replace(URL_START, '').length < 3) continue;   // never right after "https://"
      return {
        head: { pieces: [{ ...p, text: head + hyphen, width: w }], width: w },
        rest: { pieces: [{ ...p, text: rest, width: measure(rest, p.style, p.sup ? size * SUP_SIZE : size, p.sc) }], width: measure(rest, p.style, p.sup ? size * SUP_SIZE : size, p.sc) },
      };
    }
    return null;
  };

  const place = (a: Atom) => {
    if (!a.pieces.length) return;
    const line = lines[lines.length - 1];
    const gap = line.length ? space : 0;
    if (line.length && x + gap + a.width > limit) {
      const cut = splitWord(a, limit - x - gap);   // after a hyphen the word has, and where `opts.hyphenate` allows
      if (cut) { place(cut.head); newLine(); return place(cut.rest); }
      newLine();
      return place(a);
    }
    if (!line.length && a.width > limit) {
      // a web address longer than a line breaks at its slashes and dots first
      if (a.pieces.length === 1 && URL_START.test(a.pieces[0].text)) {
        const cut = splitWord(a, limit - x);
        if (cut) { place(cut.head); newLine(); return place(cut.rest); }
      }
      // longer than a whole line: cut by characters
      for (const p of a.pieces) {
        let rest = p.text;
        while (rest) {
          const cur = lines[lines.length - 1];
          let n = rest.length;
          while (n > 1 && x + measure(rest.slice(0, n), p.style, p.sup ? size * SUP_SIZE : size, p.sc) > limit) n--;
          const part = rest.slice(0, n);
          const w = measure(part, p.style, p.sup ? size * SUP_SIZE : size, p.sc);
          if (cur.length && x + w > limit) { newLine(); continue; }
          cur.push({ ...p, text: part, x, width: w });
          x += w;
          rest = rest.slice(n);
          if (rest) newLine();
        }
      }
      return;
    }
    let cx = x + gap;
    for (const p of a.pieces) { line.push({ ...p, x: cx, width: p.width }); cx += p.width; }
    x = cx;
  };
  // the paragraph as words and hard line breaks; the lines are made from it below
  const entries: Entry[] = [];
  const flush = () => { if (atom.pieces.length) entries.push({ atom }); atom = { pieces: [], width: 0 }; };

  for (const i of ins) {
    if (i.t === '\n' && !i.bold && !i.italic && !i.code && !i.href) { flush(); entries.push({ newline: true }); continue; }
    const style = styleOf(i);
    // ranges get an en dash (not in code and not in a web address)
    const text = i.code || i.href ? i.t : bindSpaces(typo(i.t));
    for (const tok of text.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) { flush(); continue; }
      const word = tok.split(BOUND_SPACE).join(' ');   // a bound space is a plain space inside the word
      const sz = i.sup ? size * SUP_SIZE : size;
      // a word may be set in several pieces: upright brackets inside italics, the commas of a number list, a "+" in italics
      const plain = i.sc || i.sup || i.code || i.href;
      for (const pc of plain ? [{ text: word, style, gapBefore: 0 }] : typoPieces(word, style)) {
        const lead = pc.gapBefore * sz;
        const width = measure(pc.text, pc.style, sz, i.sc) + lead;
        atom.pieces.push({ text: pc.text, style: pc.style, sc: i.sc || undefined, sup: i.sup || undefined, grey: i.code || undefined, href: i.href, width, lead: lead || undefined });
        atom.width += width;
      }
    }
  }
  flush();

  /**
   * Justified text: the breaks of every stretch between hard line breaks come from the line breaker. Returns `null` when there is
   * no way to break a stretch (see `breakLines`), and the first-fit method is used for the paragraph.
   */
  const box = (width: number): BreakItem => ({ kind: 'box', width, stretch: width * GLYPH_EXPANSION, shrink: width * GLYPH_EXPANSION });
  const optimal = (): MdLine[] | null => {
    const segments: Atom[][] = [[]];
    for (const e of entries) if ('newline' in e) segments.push([]); else segments[segments.length - 1].push(e.atom);
    const out: MdLine[] = [];
    for (const [si, atoms] of segments.entries()) {
      if (!atoms.length) { out.push([]); continue; }
      // items: a box for each word (or part of a word between two places where it may be cut), glue between words
      const items: BreakItem[] = [];
      const refs: ({ atom: number; glue: true } | { atom: number; off: number; hyphen: string } | undefined)[] = [];
      atoms.forEach((a, ai) => {
        if (ai > 0) { items.push({ kind: 'glue', width: space, stretch: space * SPACE_STRETCH, shrink: space * SPACE_SHRINK }); refs.push({ atom: ai - 1, glue: true }); }
        const p = a.pieces.length === 1 && !a.pieces[0].lead ? a.pieces[0] : null;
        const cuts: { off: number; hyphen: string; url: boolean }[] = [];
        if (p) {
          const { frags, url } = fragmentsOf(p);
          let off = 0;
          for (let k = 1; k < frags.length; k++) {
            off += frags[k - 1].length;
            const head = p.text.slice(0, off);
            if (head.length < 2 || p.text.length - off < 3) continue;            // no single letter left at either end
            if (url && head.replace(URL_START, '').length < 3) continue;          // never right after "https://"
            cuts.push({ off, hyphen: url || /[-\u2013]$/.test(head) ? '' : '-', url });
          }
        }
        if (!p || !cuts.length) { items.push(box(a.width)); refs.push(undefined); return; }
        const sz = p.sup ? size * SUP_SIZE : size;
        let before = 0;
        for (const c of cuts) {
          const head = p.text.slice(0, c.off);
          const wHead = measure(head, p.style, sz, p.sc);
          items.push(box(wHead - before)); refs.push(undefined);
          items.push({ kind: 'penalty', width: measure(head + c.hyphen, p.style, sz, p.sc) - wHead, penalty: c.url ? URL_PENALTY : HYPHEN_PENALTY, flagged: !c.url });
          refs.push({ atom: ai, off: c.off, hyphen: c.hyphen });
          before = wHead;
        }
        items.push(box(a.width - before)); refs.push(undefined);
      });
      const first = si === 0 ? opts.firstW ?? maxW : maxW;
      const breaks = breakLines(items, { lineWidth: (n) => (n === 0 ? first : maxW), minLast: size * 2 });
      if (!breaks) return null;
      const glueAfter = new Set<number>();
      const cutsAt = new Map<number, { off: number; hyphen: string }[]>();
      for (const b of breaks) {
        const r = refs[b];
        if (!r) continue;
        if ('glue' in r) glueAfter.add(r.atom);
        else cutsAt.set(r.atom, [...(cutsAt.get(r.atom) ?? []), { off: r.off, hyphen: r.hyphen }]);
      }
      // the lines: the words one after the other, a gap between words, a word cut at the chosen places
      let line: MdLine = [];
      let cx = 0;
      const rows: MdLine[] = [line];
      const next = () => { line = []; rows.push(line); cx = 0; };
      atoms.forEach((a, ai) => {
        const cuts = cutsAt.get(ai);
        if (!cuts) {
          cx += line.length ? space : 0;
          for (const p of a.pieces) { line.push({ ...p, x: cx, width: p.width }); cx += p.width; }
        } else {
          const p = a.pieces[0];
          const sz = p.sup ? size * SUP_SIZE : size;
          let from = 0;
          [...cuts, { off: p.text.length, hyphen: '' }].forEach((c, j, all) => {
            const text = p.text.slice(from, c.off) + c.hyphen;
            const width = measure(text, p.style, sz, p.sc);
            cx += j === 0 && line.length ? space : 0;
            line.push({ ...p, text, x: cx, width });
            cx += width;
            if (j < all.length - 1) next();
            from = c.off;
          });
        }
        if (glueAfter.has(ai)) next();
      });
      out.push(...rows);
    }
    return out;
  };

  const justified = opts.justify ? optimal() : null;
  if (justified) return justified.filter((l, k) => l.length || k === 0);
  for (const e of entries) { if ('newline' in e) newLine(); else place(e.atom); }
  return lines.filter((l, k) => l.length || k === 0);
}
