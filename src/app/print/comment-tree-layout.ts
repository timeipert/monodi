import * as VM from '../types/model';
import { TextKit, breakLines, drawLines, linesWidth, linkReferences, markupSegments } from './rich-text';

/** A laid-out piece of the apparatus: its size and how to draw it at a position. */
export interface Box {
  w: number;
  h: number;
  /** Takes the height of its grid row (brackets). */
  stretch?: boolean;
  /** y of the middle of its staff: text and brackets of the same row are centred on it. */
  anchor?: number;
  draw(x: number, y: number, rowH: number): void;
}

export interface TreeKit extends TextKit {
  fs: number;
  lineH: number;
  /** Widest a text cell may get before it wraps. */
  maxCellW: number;
  gapX: number;
  gapY: number;
  /** Document ID -> label of its frame: a reference to a document of the print is set as that frame. */
  refs?: ReadonlyMap<string, string>;
  bracket(x: number, y: number, h: number): void;
  /** A line of notes (the "Notes" leaf); `context` notes are set in grey. */
  notes(zeile: VM.ZeileContainer, context: boolean, maxW: number): Box;
}

/**
 * Lays out a comment tree like the edition view does: a grid whose columns are segments and
 * whose rows are witnesses, with text, brackets and short lines of notes in the cells.
 */
export function layoutCommentTree(tree: VM.CommentTree, kit: TreeKit, maxW: number): Box {
  switch (tree.kind) {
    case 'CommentTreeUndecided':
      return { w: 0, h: 0, draw: () => {} };
    case 'CommentTreeLeaf': {
      const c = tree.content;
      if (c.kind === 'Bracket') {
        return { w: 6, h: kit.fs, stretch: true, draw: (x, y, rowH) => kit.bracket(x, y, Math.max(rowH, kit.fs)) };
      }
      if (c.kind === 'Notes') return kit.notes(c.content, !!c.context, maxW);
      const lines = breakLines(markupSegments(linkReferences(c.content, kit.refs), kit.fs), Math.min(maxW, kit.maxCellW), kit);
      const w = linesWidth(lines);
      const h = lines.length * kit.lineH;
      return { w, h, draw: (x, y) => drawLines(lines, x, y + kit.fs, kit.lineH, kit) };
    }
    case 'CommentTreeGrid': {
      const rows = tree.items || [];
      const cols = Math.max(0, ...rows.map((r) => r.length));
      if (!rows.length || !cols) return { w: 0, h: 0, draw: () => {} };
      // Columns take the width their content needs; only when the row does not fit do the wide
      // columns share what is left (narrow ones keep theirs).
      const avail = Math.max(40 * cols, maxW - kit.gapX * (cols - 1));
      let boxes = rows.map((r) => r.map((t) => layoutCommentTree(t, kit, avail)));
      const natural = Array.from({ length: cols }, (_, ci) => Math.max(0, ...boxes.map((r) => r[ci]?.w ?? 0)));
      if (natural.reduce((a, b) => a + b, 0) > avail) {
        const alloc = new Array<number>(cols).fill(0);
        let left = avail, open = [...Array(cols).keys()];
        for (let guard = 0; guard < cols + 1 && open.length; guard++) {
          const share = left / open.length;
          const small = open.filter((ci) => natural[ci] <= share);
          if (!small.length) { for (const ci of open) alloc[ci] = Math.max(40, share); break; }
          for (const ci of small) { alloc[ci] = natural[ci]; left -= natural[ci]; }
          open = open.filter((ci) => !small.includes(ci));
        }
        boxes = rows.map((r) => r.map((t, ci) => layoutCommentTree(t, kit, alloc[ci])));
      }
      let colW = Array.from({ length: cols }, (_, ci) => Math.max(0, ...boxes.map((r) => r[ci]?.w ?? 0)));
      // A scheme of short cells (the melody scheme "a x a b ... / 1A 1B ...") is a table of equal cells: every column
      // is as wide as the widest cell, as long as the row still fits (there is room to the right).
      const shortTexts = cols >= 4 && rows.every((r) => r.every((t) => t.kind === 'CommentTreeUndecided' || (t.kind === 'CommentTreeLeaf' && t.content.kind === 'Text')));
      const widest = Math.max(...colW);
      if (shortTexts && widest <= kit.fs * 4.5 && widest * cols + kit.gapX * (cols - 1) <= maxW) colW = colW.map(() => widest);
      // A cell that cannot get narrower than the room it was given (a long melisma on a staff) pushes the row over the
      // margin. Then the cells of a row no longer stand in columns: they flow like words, the next cell on a new line
      // when it does not fit, and a bracket stays with the cell that follows it.
      if (colW.reduce((a, b) => a + b, 0) + kit.gapX * (cols - 1) > maxW + 0.5) {
        return flowRows(rows.map((r) => r.map((t) => layoutCommentTree(t, kit, maxW))), kit, maxW);
      }
      // Rows with a staff are centred on its middle line (text level with the notes, as printed).
      const anchors = boxes.map((r) => {
        const a = r.filter((b) => b.anchor !== undefined).map((b) => b.anchor as number);
        return a.length ? Math.max(...a) : undefined;
      });
      const offs = boxes.map((r, ri) => r.map((b) => {
        const an = anchors[ri];
        if (b.stretch || an === undefined) return 0;
        return b.anchor !== undefined ? an - b.anchor : Math.max(0, an - b.h / 2);
      }));
      const rowH = boxes.map((r, ri) => Math.max(kit.fs, ...r.map((b, ci) => (b.stretch ? 0 : offs[ri][ci] + b.h))));
      const colX: number[] = [];
      let x = 0;
      colW.forEach((w, ci) => { colX.push(x); x += w + (ci < cols - 1 ? kit.gapX : 0); });
      const rowY: number[] = [];
      let y = 0;
      rowH.forEach((h, ri) => { rowY.push(y); y += h + (ri < rows.length - 1 ? kit.gapY : 0); });
      return {
        w: x, h: y, anchor: anchors[0],
        draw: (ox, oy) => boxes.forEach((r, ri) => r.forEach((b, ci) => b.draw(ox + colX[ci], oy + rowY[ri] + offs[ri][ci], rowH[ri] - offs[ri][ci]))),
      };
    }
  }
}

/** Row cells that do not fit side by side: broken into lines of at most `maxW`, cells and rows one below the other. */
function flowRows(rows: Box[][], kit: TreeKit, maxW: number): Box {
  type Line = { cells: Box[]; xs: number[]; h: number; anchor: number | undefined; offs: number[] };
  const lines: Line[] = [];
  for (const r of rows) {
    // a bracket belongs to the cell after it: they move together
    const units: Box[][] = [];
    r.forEach((b, i) => { if (i > 0 && r[i - 1].stretch) units[units.length - 1].push(b); else units.push([b]); });
    let cur: Box[] = [];
    let x = 0;
    const flush = () => { if (cur.length) { lines.push(makeLine(cur, kit)); cur = []; x = 0; } };
    for (const u of units) {
      const uw = u.reduce((a, b, i) => a + b.w + (i ? kit.gapX : 0), 0);
      if (cur.length && x + kit.gapX + uw > maxW + 0.5) flush();
      for (const b of u) { x += (cur.length ? kit.gapX : 0) + b.w; cur.push(b); }
    }
    flush();
  }
  const ys: number[] = [];
  let y = 0;
  lines.forEach((l, li) => { ys.push(y); y += l.h + (li < lines.length - 1 ? kit.gapY : 0); });
  return {
    w: Math.max(0, ...lines.map((l) => l.xs[l.xs.length - 1] + l.cells[l.cells.length - 1].w)), h: y, anchor: lines[0]?.anchor,
    draw: (ox, oy) => lines.forEach((l, li) => l.cells.forEach((b, ci) => b.draw(ox + l.xs[ci], oy + ys[li] + l.offs[ci], l.h - l.offs[ci]))),
  };
}

function makeLine(cells: Box[], kit: TreeKit): { cells: Box[]; xs: number[]; h: number; anchor: number | undefined; offs: number[] } {
  const a = cells.filter((b) => b.anchor !== undefined).map((b) => b.anchor as number);
  const anchor = a.length ? Math.max(...a) : undefined;
  const offs = cells.map((b) => (b.stretch || anchor === undefined ? 0 : b.anchor !== undefined ? anchor - b.anchor : Math.max(0, anchor - b.h / 2)));
  const h = Math.max(kit.fs, ...cells.map((b, i) => (b.stretch ? 0 : offs[i] + b.h)));
  const xs: number[] = [];
  let x = 0;
  cells.forEach((b) => { xs.push(x); x += b.w + kit.gapX; });
  return { cells, xs, h, anchor, offs };
}
