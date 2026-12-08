import { typo, typoPieces } from './typography';

/**
 * The apparatus' text markup and line breaking, independent of jsPDF (the caller supplies how to
 * measure and draw): plain = italic, ((quoted)) = roman, [[SIGLUM]] = bold small capitals,
 * {{boxed}} = framed.
 */
export type FontStyle = 'normal' | 'italic' | 'bold';
export interface Seg { w: string; style: FontStyle; size: number; grey?: boolean; boxed?: boolean; sep?: boolean }
/** `join`: continues the piece before it without a space (a word set in several pieces); `pad`: room inside a frame, both sides. */
export interface Word extends Seg { width: number; gapBefore: number; join?: boolean; pad?: number }
/** Room between a frame and the text inside it (pt, each side). */
export const BOX_PAD = 1.6;

export interface TextKit {
  width(text: string, style: FontStyle, size: number): number;
  draw(text: string, x: number, y: number, style: FontStyle, size: number, grey?: boolean): void;
  rect(x: number, y: number, w: number, h: number): void;
  /** Called for every framed word after it is drawn (a screen PDF makes the number of a document a link to it). */
  boxLink?(x: number, y: number, w: number, h: number, text: string): void;
}

/**
 * References to other documents of the print: inside a quote `((Aa 13-8-4))` an ID that belongs to a document of the print
 * becomes its framed number, as in the printed volume ("wie [4P]"). `refs` maps a document ID to the label of its frame;
 * IDs of documents that are not in the print stay as written.
 */
export function linkReferences(text: string, refs: ReadonlyMap<string, string> | undefined): string {
  if (!refs || !refs.size || !text.includes('((')) return text;
  const ids = [...refs.keys()].filter(Boolean).sort((a, b) => b.length - a.length).map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!ids.length) return text;
  const re = new RegExp(`(?<![\\w-])(?:${ids.join('|')})(?![\\w-])`, 'g');
  return text.replace(/\(\(.*?\)\)/g, (token) => {
    const inner = token.slice(2, -2);
    let hit = false;
    const out = inner.replace(re, (id) => { hit = true; return `))\u0001{{${refs.get(id)}}}\u0001((`; });
    if (!hit) return token;
    return ('((' + out + '))').replace(/\(\(\s*\)\)/g, '').replace(/\u0001/g, '');
  });
}

export function markupSegments(text: string, fs: number): Seg[] {
  const segs: Seg[] = [];
  for (const token of (text || '').split(/(\(\(.*?\)\)|\{\{.*?\}\}|\[\[.*?\]\])/g)) {
    if (!token) continue;
    if (token.startsWith('((')) segs.push({ w: token.replace(/\(\(|\)\)/g, ''), style: 'normal', size: fs });
    else if (token.startsWith('[[')) segs.push({ w: token.replace(/\[\[|\]\]/g, '').toUpperCase(), style: 'bold', size: fs - 1 });
    else if (token.startsWith('{{')) segs.push({ w: token.replace(/\{\{|\}\}/g, ''), style: 'normal', size: fs, boxed: true });
    else segs.push({ w: token, style: 'italic', size: fs });
  }
  return segs;
}

/** Breaks segments into lines no wider than `maxW`; segments not separated by whitespace stay glued. */
export function breakLines(segs: Seg[], maxW: number, kit: TextKit): Word[][] {
  const lines: Word[][] = [[]];
  let x = 0;
  /** Takes back the last word of a line with all its pieces. */
  const popWord = (line: Word[]): Word[] => { const out: Word[] = []; while (line.length) { const w = line.pop()!; out.unshift(w); if (!w.join) break; } return out; };
  segs.forEach((seg0, si) => {
    const seg: Seg = { ...seg0, w: typo(seg0.w) };
    const startsWithSpace = /^\s/.test(seg.w);
    const words = seg.w.split(/\s+/).filter(Boolean);
    words.forEach((w, wi) => {
      // a word may be set in several pieces (upright brackets inside italics, the commas of a number list, a framed word)
      const pad = seg.boxed ? BOX_PAD : 0;
      const pieces = (seg.boxed ? [{ text: w, style: seg.style, gapBefore: 0 }] : typoPieces(w, seg.style)).map((pc, k): Word => ({
        ...seg, w: pc.text, style: pc.style, width: kit.width(pc.text, pc.style, seg.size) + 2 * pad, gapBefore: k ? pc.gapBefore * seg.size : 0, join: k > 0, pad: pad || undefined,
      }));
      const width = pieces.reduce((a, pc) => a + pc.gapBefore + pc.width, 0);   // the first piece's gap is set below
      const spaceW = kit.width(' ', 'normal', seg.size);
      const first = lines[lines.length - 1].length === 0;
      const glue = !first && wi === 0 && si > 0 && !startsWithSpace && !seg.sep && !/\s$/.test(segs[si - 1].w) && seg.style !== 'normal';
      const gap = first ? 0 : glue ? 0 : spaceW;
      if (!first && x + gap + width > maxW) {
        // a glued word ("AH" + ")." ) never lands alone on the next line: its predecessor comes along
        const cur = lines[lines.length - 1];
        const carry = glue && cur.length > 1 ? popWord(cur) : null;
        const next: Word[] = [];
        if (carry) next.push(...carry.map((c, k) => (k ? c : { ...c, gapBefore: 0 })));
        pieces[0].gapBefore = 0;
        next.push(...pieces);
        lines.push(next);
        x = (carry ? carry.reduce((a, c) => a + c.gapBefore + c.width, 0) : 0) + width;
      }
      else { pieces[0].gapBefore = gap; lines[lines.length - 1].push(...pieces); x += gap + width; }
    });
  });
  return lines.filter((l, i) => l.length || i === 0);
}

export function linesWidth(lines: Word[][]): number {
  return Math.max(0, ...lines.map((l) => l.reduce((a, w) => a + w.gapBefore + w.width, 0)));
}

/** Draws lines with their first baseline at `y`. */
export function drawLines(lines: Word[][], x: number, y: number, lh: number, kit: TextKit): void {
  lines.forEach((line, li) => {
    let cx = x;
    const by = y + li * lh;
    for (const w of line) {
      cx += w.gapBefore;
      kit.draw(w.w, cx + (w.pad ?? 0), by, w.style, w.size, w.grey);
      if (w.boxed) {
        kit.rect(cx, by - w.size, w.width, w.size + 2);
        kit.boxLink?.(cx, by - w.size, w.width, w.size + 2, w.w);
      }
      cx += w.width;
    }
  });
}
