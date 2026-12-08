import { jsPDF } from 'jspdf';
import { DHelperLine, DNote, DTie } from '../notes/Drawables';
import { GLYPH_PATHS } from '../notes/glyph-paths';
import { flagDefsOf } from '@monodi/core/document';
import { G_CLEF_PATH } from '../clef-glyph';
import { PathOp, parseSvgPath, transformOps } from './svg-path';
import { SyllableGeometry } from './notation-geometry';

export type RGB = [number, number, number];

/**
 * Where a syllable's raw coordinates land on the page: raw x maps to `cellX + x * S`, raw y
 * to `rawTopY + (y - rawTop) * S` (`rawTopY` is the page y of raw `rawTop` for voice 0;
 * further voices are `voiceStep` raw units lower).
 */
export interface NotationFrame {
  cellX: number;
  rawTopY: number;
  rawTop: number;
  S: number;
  voiceStep: number;
  /** Notes (by uuid) drawn as a dashed outline instead of a filled head: the mi signs of the edition. */
  dashedNotes?: ReadonlySet<string>;
}

const glyphCache = new Map<string, PathOp[]>();
const glyphOps = (type: string): PathOp[] => {
  const key = GLYPH_PATHS[type] ? type : 'Normal';
  let ops = glyphCache.get(key);
  if (!ops) { ops = parseSvgPath(GLYPH_PATHS[key]); glyphCache.set(key, ops); }
  return ops;
};
let clefOps: PathOp[] | null = null;

/** Draws the notes, brackets and ledger lines of one syllable (or its placeholder box). */
export function drawSyllableNotation(doc: jsPDF, g: SyllableGeometry, f: NotationFrame, color: RGB): void {
  const { S } = f;
  const px = (x: number) => f.cellX + x * S;
  doc.setFillColor(color[0], color[1], color[2]);
  doc.setDrawColor(color[0], color[1], color[2]);
  // a syllable without notes (the box marker of the edition view) draws nothing: its space stays
  if (!g.isNormal) return;
  g.voices.forEach((ds, v) => {
    const py = (y: number) => f.rawTopY + (y - f.rawTop + v * f.voiceStep) * S;
    for (const d of ds) {
      if (d instanceof DNote) {
        const k = d.ref.liquescent ? 8 / 12 : 1;
        const ops = transformOps(glyphOps(d.ref.noteType), (gx, gy) => [px(g.shiftUnits + d.x + (gx - 24) * k), py(d.y + gy * k)]);
        if (f.dashedNotes?.has(d.ref.uuid)) drawDashedHead(doc, ops, S, color);
        else { doc.path(ops); doc.fillEvenOdd(); }
        drawNoteFlags(doc, d, g.shiftUnits, px, py, S);
      } else if (d instanceof DTie) {
        const ops = transformOps(parseSvgPath(d.getPath()), (x, y) => [px(g.shiftUnits + x), py(y)]);
        doc.setLineWidth(2 * S);
        doc.setLineJoin('round');
        doc.path(ops);
        doc.stroke();
      } else if (d instanceof DHelperLine) {
        doc.rect(px(g.shiftUnits + d.x - 3), py(d.y - 0.5), 15 * S, 1 * S, 'F');
      }
    }
  });
}

/** Dash, gap and line width of a dashed note head, in raw units of the notation (a head is about 11 wide). */
export const DASHED_HEAD = { dash: 2.6, gap: 1.5, line: 2 };
/** Width of the Normal head in raw units and the centre of its glyph: for drawing it as a sign in running text. */
export const NORMAL_HEAD = { width: 10.8, cx: 29.9, cy: 30 };

/**
 * A note head (or special sign) as a dashed outline, without fill: the mi sign of the edition. The pattern is cut to the
 * outline and restored afterwards, so that the staff lines and the brackets drawn later stay solid. `S` is the scale of
 * the raw units; `color` is the current draw colour when omitted.
 */
function drawDashedHead(doc: jsPDF, ops: PathOp[], S: number, color?: RGB): void {
  if (color) doc.setDrawColor(color[0], color[1], color[2]);
  doc.setLineWidth(DASHED_HEAD.line * S);
  doc.setLineJoin('round');
  doc.setLineDashPattern([DASHED_HEAD.dash * S, DASHED_HEAD.gap * S], 0);
  doc.path(ops);
  doc.stroke();
  doc.setLineDashPattern([], 0);
}

/** The dashed Normal note head centred at (`cx`, `cy`), `width` wide: the sign of the mi sign in the legend of the editorial signs. */
export function drawDashedNoteHead(doc: jsPDF, cx: number, cy: number, width: number): void {
  const k = width / NORMAL_HEAD.width;
  drawDashedHead(doc, transformOps(glyphOps('Normal'), (gx, gy) => [cx + (gx - NORMAL_HEAD.cx) * k, cy + (gy - NORMAL_HEAD.cy) * k]), k);
}

const flagOpsCache = new Map<string, PathOp[]>();

/** User-defined note flags (see packages/core/src/document/note-flags.ts) above the note head: SVG outline or abbreviation. */
function drawNoteFlags(doc: jsPDF, d: DNote, shift: number, px: (x: number) => number, py: (y: number) => number, S: number): void {
  const defs = flagDefsOf(d.ref.flags);
  if (defs.length === 0) return;
  const cx = shift + d.x + (d.ref.liquescent ? 4 : 6);
  defs.forEach((fd, i) => {
    const top = d.y + 12 - i * 11;
    if (fd.svgPath) {
      const vb = (fd.viewBox || '0 0 10 10').split(' ').map(Number);
      if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return;
      const k = 9 / Math.max(vb[2], vb[3]);
      let ops = flagOpsCache.get(fd.svgPath);
      if (!ops) { ops = parseSvgPath(fd.svgPath); flagOpsCache.set(fd.svgPath, ops); }
      doc.path(transformOps(ops, (gx, gy) => [px(cx + (gx - vb[0] - vb[2] / 2) * k), py(top + (gy - vb[1]) * k)]));
      doc.fillEvenOdd();
    } else {
      const font = doc.getFont();
      const size = doc.getFontSize();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9 * S);
      doc.text(fd.abbrev, px(cx), py(top + 8), { align: 'center' });
      doc.setFont(font.fontName, font.fontStyle);
      doc.setFontSize(size);
    }
  });
}

/** The G clef (vector outline) at the start of a cell; `staffTopY` is the page y of the top staff line. */
export function drawGClef(doc: jsPDF, cellX: number, staffTopY: number, S: number, color: RGB): void {
  if (!clefOps) clefOps = parseSvgPath(G_CLEF_PATH);
  doc.setFillColor(color[0], color[1], color[2]);
  doc.path(transformOps(clefOps, (x, y) => [cellX + x * S, staffTopY + (y - 40) * S]));
  doc.fillEvenOdd();
}

/** Five staff lines from x1 to x2; `staffTopY` is the page y of the top line. */
export function drawStaff(doc: jsPDF, x1: number, x2: number, staffTopY: number, S: number, color: RGB): void {
  doc.setDrawColor(color[0], color[1], color[2]);
  doc.setLineWidth(1 * S);
  for (let i = 0; i < 5; i++) doc.line(x1, staffTopY + i * 10 * S, x2, staffTopY + i * 10 * S);
}
