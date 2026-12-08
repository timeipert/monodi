import { Comment, Spaced, NonSpaced, Grouped, Note, NoteType, baseNotes } from '../types/model';
import { flatten, maxOf } from '../../utils';

export type Drawable = DNote | DTie | DCommentEnd | DCommentStart | DHelperLine
export type Ref = Note | Grouped

export class DNote {
  constructor(public x: number, public y: number, public ref: Note) { }

  addOffset(x: number): DNote { return new DNote(this.x + x, this.y, this.ref); }
}

export class DTie {
  constructor(public x: number, public y: number, public ref: Grouped, public width: number) { }

  addOffset(x: number): DTie { return new DTie(this.x + x, this.y, this.ref, this.width); }
  /** Right edge of the bracket (same coordinate space as `x`). */
  get right(): number { return this.x + Math.max(this.width - 5, 2 * DTie.R + 2); }

  /**
   * Neume bracket as in the printed edition: a flat horizontal stroke with short
   * legs at both ends and rounded corners (not an arc).
   */
  getPath(): string {
    const r = DTie.R, leg = DTie.LEG;
    const span = Math.max(this.width - 5, 2 * r + 2);
    return `M${this.x} ${this.y} v ${-(leg - r)} q 0 ${-r} ${r} ${-r} h ${span - 2 * r} q ${r} 0 ${r} ${r} v ${leg - r}`;
  }
  static readonly R = 3;
  static readonly LEG = 6;
}

export class DCommentStart {
  constructor(public x: number, public y: number, public ref: Note, public text: String) { }
  addOffset(x: number): DCommentStart { return new DCommentStart(this.x + x, this.y, this.ref, this.text); }
}

export class DCommentEnd {
  constructor(public x: number, public y: number, public ref: Note, public text: String) { }
  addOffset(x: number): DCommentEnd { return new DCommentEnd(this.x + x, this.y, this.ref, this.text); }
}

export class DHelperLine {
  constructor(public x: number, public y: number, public ref: Note) { }
  addOffset(x: number): DHelperLine { return new DHelperLine(this.x + x, this.y, this.ref); }
}

export function fromSpaced(sd: Spaced, comments: Comment[]): Drawable[] {
  const mapped = sd.spaced.map(x => fromNonSpaced(x, comments));
  return flatten(spacedWith(NEUME_SPACE, mapped));
}

/** Options of the layout of several voices of one syllable. */
export interface VoiceLayoutOptions {
  /**
   * Divide the width of the widest of the aligned neumes among the notes of the other neumes. The neumes of the voices that stand at
   * the same position of the syllable always start at the same x. With this option, a neume with fewer notes than the widest one of
   * its position keeps its first note aligned and puts note i of n at the place of note i * m / n of the m notes of the widest neume,
   * between two of its notes where that is not a whole number: three notes in voice 1 and two in voice 2 give the places 0 and 1.5
   * (the second note stands between the second and third note above it); four against three give 0, 1.33 and 2.67; four against two
   * give 0 and 2. A neume of a single note stays at the start. Off by default.
   */
  spreadVoices?: boolean;
}

/** Distance of the glyph of a note from its place in the neume: DNote.x is the place minus this (see fromNote). */
const noteGlyphOffset = (n: Note) => (n.liquescent ? 0 : 1);

/** The notes of a neume with their places (x relative to the start of the neume), in reading order. */
function placesOf(ds: Drawable[]): { note: Note; place: number }[] {
  return ds
    .filter((x): x is DNote => x instanceof DNote)
    .map(d => ({ note: d.ref, place: d.x + noteGlyphOffset(d.ref) }))
    .sort((a, b) => a.place - b.place);
}

/** Place of the point `t` (in notes, may be fractional) on the row of places of the widest neume: linear between two notes. */
function placeAt(reference: { place: number }[], t: number): number {
  const i = Math.min(Math.floor(t), reference.length - 2);
  return reference[i].place + (t - i) * (reference[i + 1].place - reference[i].place);
}

/**
 * Moves the notes of a neume to the places `targets` (same order as `placesOf`). Everything that belongs to a note (glyph, ledger
 * lines, comment marks) moves with the note, so the glyphs keep their shape. A neume bracket (DTie) starts with its first note and
 * grows by the distance its notes were moved apart.
 */
function moveNotes(ds: Drawable[], own: { note: Note; place: number }[], targets: number[]): Drawable[] {
  const shifts = new Map<Note, number>(own.map((o, i) => [o.note, targets[i] - o.place]));
  const shift = (n: Note) => shifts.get(n) ?? 0;
  return ds.map(d => {
    if (d instanceof DTie) {
      const first = d.ref.grouped[0], last = d.ref.grouped[d.ref.grouped.length - 1];
      if (!first || !last) return d;
      return new DTie(d.x + shift(first), d.y, d.ref, d.width + shift(last) - shift(first));
    }
    return d.addOffset(shift(d.ref as Note));
  });
}

export function fromSpaceds(sds: Spaced[], comments: Comment[], options: VoiceLayoutOptions = {}): Drawable[][] {
  const maxNeumes = maxOf(sds.map(s => s.spaced.length)) || 0;
  const mapped: Drawable[][][] = sds.map(s => s.spaced.map(x => fromNonSpaced(x, comments)));
  const aligned: Drawable[][][] = sds.map(() => []);

  let offset = 0;
  for (let i = 0; i < maxNeumes; i++) {
    let maxWidth = 0;
    
    for (let m = 0; m < sds.length; m++) {
      if (mapped[m][i]) {
        maxWidth = Math.max(maxWidth, getWidth(mapped[m][i]));
      }
    }
    
    // With spreadVoices: the neume with the most notes of this position is the reference for the places of the others.
    const rows = sds.map((_, m) => (mapped[m][i] ? placesOf(mapped[m][i]) : []));
    const reference = options.spreadVoices ? rows.reduce((best, r) => (r.length > best.length ? r : best), [] as typeof rows[0]) : [];

    for (let m = 0; m < sds.length; m++) {
      if (mapped[m][i]) {
        const own = rows[m];
        const spread = reference.length > own.length && own.length >= 2;
        const neume = spread
          ? moveNotes(mapped[m][i], own, own.map((_, k) => placeAt(reference, (k * reference.length) / own.length)))
          : mapped[m][i];
        aligned[m].push(neume.map(d => d.addOffset(offset)));
      }
    }

    const present = sds.map((_, m) => mapped[m][i]).filter(Boolean);
    offset += (present.length > 0 && present.every(isAccidentalOnly) ? ACCIDENTAL_SPACE : NEUME_SPACE) + maxWidth;
  }
  
  return aligned.map(a => flatten(a));
}

// --- Adiastematic (contour-only) layout ---------------------------------
// No staff, no clef, no interval scaling: only the *direction* between
// consecutive notes of a neume matters (Parsons-style patterns). Each note
// steps a fixed amount up/down/level from the previous one; every neume
// restarts at the baseline because the pitch relation between neumes is
// unknown ("unclear"). Neumes are separated by plain whitespace.
const ADIA_BASE_Y = 30;   // baseline (first note of every neume)
const ADIA_STEP = 8;      // uniform vertical step per direction
const ADIA_MIN_Y = 6;
const ADIA_MAX_Y = 58;
const ADIA_NOTE_DX = 13;  // uniform horizontal gap between heads within a neume
const ADIA_NEUME_GAP = 26; // whitespace gap between neumes

function diatonic(n: Note): number {
  return n.octave * 7 + baseNotes.indexOf(n.base);
}

export function adiastematicFromSpaceds(sds: Spaced[], comments: Comment[]): Drawable[][] {
  return sds.map(sd => {
    const out: Drawable[] = [];
    let x = 0;
    for (const ns of sd.spaced) {           // each neume
      let y = ADIA_BASE_Y;
      let prev: Note | undefined;
      for (const g of ns.nonSpaced) {       // each group (slurred run)
        const groupNotes: DNote[] = [];
        for (const n of g.grouped) {
          if (prev) {
            const d = diatonic(n) - diatonic(prev);
            if (d > 0) y -= ADIA_STEP;
            else if (d < 0) y += ADIA_STEP;
            // level (d === 0): keep y
          } else {
            y = ADIA_BASE_Y;                // neume start (unclear relation)
          }
          y = Math.max(ADIA_MIN_Y, Math.min(ADIA_MAX_Y, y));
          // A liquescent renders in a shorter (40px vs 60px) glyph box, whose
          // head sits ~10px higher — offset the draw y so it lands on the same
          // contour step as a normal note (mirrors the diastematic layout).
          const drawY = n.liquescent ? y + 10 : y;
          const dn = new DNote(x, drawY, n);
          out.push(dn);
          groupNotes.push(dn);
          const sc = comments.find(c => c.startUUID === n.uuid);
          const ec = comments.find(c => c.endUUID === n.uuid);
          if (sc) out.push(new DCommentStart(x - 4, drawY - 7, n, sc.text));
          if (ec) out.push(new DCommentEnd(x + 11, drawY - 7, n, ec.text));
          prev = n;
          x += ADIA_NOTE_DX;
        }
        // Slur connecting a multi-note group.
        if (groupNotes.length > 1) {
          const firstX = groupNotes[0].x;
          const lastX = groupNotes[groupNotes.length - 1].x;
          out.push(new DTie(firstX + 2, Math.min(...groupNotes.map(d => d.y + (d.ref.liquescent ? 10 : 20))), g, (lastX - firstX) + 12 + stemClearance(groupNotes[groupNotes.length - 1].ref)));
        }
        // No extra gap between groups: slurred and unslurred notes within a
        // neume are spaced identically — only the slur line differs.
      }
      x += ADIA_NEUME_GAP;                  // whitespace between neumes
    }
    return out;
  });
}

function fromNonSpaced(ns: NonSpaced, comments: Comment[]): Drawable[] {
  const mapped = ns.nonSpaced.map(x => fromGrouped(x, comments));
  return flatten(spacedWith(17, mapped));
}

function fromGrouped(g: Grouped, comments: Comment[]): Drawable[] {
  const mapped = g.grouped.map(x => fromNote(x, comments));
  const notes: Drawable[] = flatten(spacedWith(16, mapped));
  if (g.grouped.length > 1) {
    // A liquescent's glyph box is drawn 10 units lower (see noteY), so its head would touch a bracket at the usual
    // distance: its bracket stands 10 units higher than for a normal note.
    const bracketLift = (n: Drawable) => (n instanceof DNote && n.ref.liquescent ? 10 : 0);
    notes.push(new DTie(
      2,
      -(maxOf(notes.map(n => -n.y - 20 + bracketLift(n))) || 0),
      g,
      getWidth(notes) + 12 + stemClearance(g.grouped[g.grouped.length - 1])
    ));
  }
  return notes;
}

/**
 * Extra bracket width when the group ends on a virga: its stem stands at x + 10…11, right where
 * the bracket's closing leg would be (x + 9), and the two fuse into one stroke. Pushing the leg
 * past the stem keeps the virga readable.
 */
export function stemClearance(last: Note | undefined): number {
  return last && last.noteType === NoteType.Ascending && !last.liquescent ? 5 : 0;
}

/** Vertical position of a note's glyph box (staff lines are at y = 40..80, 5 units per step). */
export function noteY(n: Note): number {
  return 60 - ((n.octave - 4) * 35) - baseNotes.indexOf(n.base) * 5 + (n.liquescent ? 10 : 0);
}

/** Top padding (units) the read-only SVG needs so that a note at `minNoteY`, with its
 *  neume bracket, is not cut off. The visible area starts at y = 20 - padTop. */
export function requiredPadTop(minNoteY: number): number {
  return Math.max(0, Math.ceil(8 - minNoteY));
}

/** Bottom padding (units) a read-only SVG needs so that a note whose glyph ends at `maxNoteBottom`
 *  (and its ledger lines) is not cut off; the SVG's own area ends at y = 85. */
export function requiredPadBottom(maxNoteBottom: number): number {
  return Math.max(0, Math.ceil(maxNoteBottom + 2 - 85));
}

/** Lowest glyph bottom (largest y) of a voice, or -Infinity without notes. */
export function maxNoteBottomOf(sd: Spaced | undefined): number {
  let m = -Infinity;
  for (const ns of sd?.spaced || []) for (const g of ns.nonSpaced) for (const n of g.grouped) m = Math.max(m, noteY(n) + (n.noteType === NoteType.Descending ? 43 : 36));
  return m;
}

/** Highest (smallest-y) note of a voice, or +Infinity without notes. */
export function minNoteYOf(sd: Spaced | undefined): number {
  let m = Infinity;
  for (const ns of sd?.spaced || []) for (const g of ns.nonSpaced) for (const n of g.grouped) m = Math.min(m, noteY(n));
  return m;
}

function fromNote(n: Note, comments: Comment[]): Drawable[] {
  let ret: Drawable[] = [];
  let xOffset = 0;

  // Ledger lines every third step outside the staff: C4, A3, F3, D3, ... below (y = 90, 100, ...)
  // and A5, C6, E6, ... above (y = 30, 20, ...), however far the note lies from the staff.
  const step = (n.octave - 4) * 7 + baseNotes.indexOf(n.base); // C4 = 0
  if (Number.isFinite(step)) {
    for (let k = 0; step <= -2 * k && k < 40; k++) ret.push(new DHelperLine(0, 90 + 10 * k, n));
    for (let k = 0; step >= 12 + 2 * k && k < 40; k++) ret.push(new DHelperLine(0, 30 - 10 * k, n));
  }

  //ret.push(new DNote(xOffset + 5, 92 - ((n.octave - 4) * 35) - baseNotes.indexOf(n.base) * 5, n));
  ret.push(new DNote(n.liquescent ? 0 : -1, noteY(n), n));
  const startComment = comments.find(c => c.startUUID === n.uuid);
  const endComment = comments.find(c => c.endUUID === n.uuid);

  if (startComment) {
    ret.push(new DCommentStart(xOffset - 5, 92 - ((n.octave - 4) * 35) - baseNotes.indexOf(n.base) * 5 - 7, n, startComment.text));
  }
  if (endComment) {
    ret.push(new DCommentEnd(xOffset + 11, 92 - ((n.octave - 4) * 35) - baseNotes.indexOf(n.base) * 5 - 7, n, endComment.text));
  }
  return ret;
}

/** Gap after a neume that is only an accidental (flat, natural, sharp): in the printed
 *  edition it stands close before the note it applies to. */
const NEUME_SPACE = 35;
const ACCIDENTAL_SPACE = 15;
const ACCIDENTALS: NoteType[] = [NoteType.Flat, NoteType.Natural, NoteType.Sharp];

function isAccidentalOnly(ds: Drawable[]): boolean {
  const notes = ds.filter((d): d is DNote => d instanceof DNote);
  return notes.length > 0 && notes.every(n => ACCIDENTALS.includes(n.ref.noteType));
}

function spacedWith(space: number, dss: Drawable[][]): Drawable[][] {
  const ret: Drawable[][] = [];

  let offset = 0;
  for (const ds of dss) {
    const width = getWidth(ds);
    ret.push(ds.map(d => d.addOffset(offset)));
    offset += (space === NEUME_SPACE && isAccidentalOnly(ds) ? ACCIDENTAL_SPACE : space) + width;
  }

  return ret;
}

function getWidth(ds: Drawable[]): number {
  let max = maxOf(ds.map(d => d.x));

  return max || 0;
}
