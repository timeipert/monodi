import { adiastematicFromSpaceds, DHelperLine, DNote, DTie, fromSpaced, fromSpaceds, maxNoteBottomOf, requiredPadBottom } from './Drawables';
import { BaseNote, Note, NoteType, Spaced } from '../types/model';

let uid = 0;
const note = (base: BaseNote, octave: number, liquescent = false): Note => ({
  uuid: 'n' + uid++, base, octave, liquescent, noteType: NoteType.Normal, focus: false,
});
/** spaced = neumes; each neume = groups; each group = notes */
const sp = (...neumes: Note[][][]): Spaced => ({
  spaced: neumes.map(groups => ({ nonSpaced: groups.map(g => ({ grouped: g })) })),
});

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const notesOf = (ds: any[]) => ds.filter(d => d instanceof DNote) as DNote[];
const helpers = (ds: any[]) => ds.filter(d => d instanceof DHelperLine) as DHelperLine[];

describe('Drawables.fromSpaced', () => {
  it('returns nothing for an empty syllable', () => {
    expect(fromSpaced({ spaced: [] }, [])).toEqual([]);
  });

  it('places one note per diatonic step 5 units apart, 35 per octave', () => {
    const [c4, d4, c5] = notesOf(fromSpaced(sp([[note(BaseNote.C, 4)]], [[note(BaseNote.D, 4)]], [[note(BaseNote.C, 5)]]), []));
    expect(c4.y - d4.y).toBe(5);
    expect(c4.y - c5.y).toBe(35);
  });

  // Normal notes sit at x = -1, so the effective gap is the nominal 35/17/16 minus 1.
  it('spaces neumes by 35 units, groups by 17 and notes in a group by 16 (each minus the -1 note offset)', () => {
    const neumes = notesOf(fromSpaced(sp([[note(BaseNote.E, 4)]], [[note(BaseNote.E, 4)]]), []));
    expect(neumes[1].x - neumes[0].x).toBeGreaterThanOrEqual(34);
    const group = notesOf(fromSpaced(sp([[note(BaseNote.E, 4), note(BaseNote.F, 4)]]), []));
    expect(group[1].x - group[0].x).toBeGreaterThanOrEqual(15);
    const groups = notesOf(fromSpaced(sp([[note(BaseNote.E, 4)], [note(BaseNote.F, 4)]]), []));
    expect(groups[1].x - groups[0].x).toBeGreaterThanOrEqual(16);
  });

  it('adds a slur for multi-note groups only', () => {
    expect(fromSpaced(sp([[note(BaseNote.E, 4)]]), []).some(d => d instanceof DTie)).toBeFalse();
    const ties = fromSpaced(sp([[note(BaseNote.E, 4), note(BaseNote.G, 4)]]), []).filter(d => d instanceof DTie) as DTie[];
    expect(ties.length).toBe(1);
    expect(ties[0].width).toBeGreaterThan(0);
  });

  it('keeps the bracket leg clear of a closing virga stem', () => {
    const tieOf = (last: Note) => fromSpaced(sp([[note(BaseNote.E, 4), last]]), []).filter(d => d instanceof DTie)[0] as DTie;
    const plain = tieOf(note(BaseNote.G, 4));
    const virga = tieOf({ ...note(BaseNote.G, 4), noteType: NoteType.Ascending });
    expect(virga.right - plain.right).toBeGreaterThanOrEqual(4);
  });

  it('adds ledger lines below C4 / A3 / F3 and above A5 / C6', () => {
    const lines = (b: BaseNote, o: number) => helpers(fromSpaced(sp([[note(b, o)]]), [])).map(h => h.y).sort((a, b2) => a - b2);
    expect(lines(BaseNote.E, 4)).toEqual([]);
    expect(lines(BaseNote.C, 4)).toEqual([90]);
    expect(lines(BaseNote.A, 3)).toEqual([90, 100]);
    expect(lines(BaseNote.F, 3)).toEqual([90, 100, 110]);
    expect(lines(BaseNote.A, 5)).toEqual([30]);
    expect(lines(BaseNote.C, 6)).toEqual([20, 30]);
  });

  it('keeps adding ledger lines however far a note lies outside the staff', () => {
    const lines = (b: BaseNote, o: number) => helpers(fromSpaced(sp([[note(b, o)]]), [])).map(h => h.y).sort((a, b2) => a - b2);
    expect(lines(BaseNote.D, 3)).toEqual([90, 100, 110, 120]);
    expect(lines(BaseNote.E, 3)).toEqual([90, 100, 110]);
    expect(lines(BaseNote.B, 2)).toEqual([90, 100, 110, 120, 130]);
    expect(lines(BaseNote.E, 6)).toEqual([10, 20, 30]);
    expect(lines(BaseNote.G, 7)).toEqual([-30, -20, -10, 0, 10, 20, 30]);
  });

  it('keeps liquescent notes on the same step (shifted +10 to match the shorter glyph)', () => {
    const n = notesOf(fromSpaced(sp([[note(BaseNote.G, 4, false)]], [[note(BaseNote.G, 4, true)]]), []));
    expect(n[1].y - n[0].y).toBe(10);
  });

  it('survives extreme input: 300 notes, octaves -3..+9', () => {
    const rand = rng(7);
    const bases = Object.values(BaseNote) as BaseNote[];
    const neumes: Note[][][] = [];
    for (let i = 0; i < 60; i++) {
      neumes.push([Array.from({ length: 5 }, () => note(bases[Math.floor(rand() * bases.length)], Math.floor(rand() * 13) - 3))]);
    }
    const ds = fromSpaced(sp(...neumes), []);
    expect(notesOf(ds).length).toBe(300);
    for (const d of ds) { expect(Number.isFinite(d.x)).toBeTrue(); expect(Number.isFinite(d.y)).toBeTrue(); }
  });

  it('fuzz: x is non-decreasing across neume boundaries', () => {
    const rand = rng(99);
    const bases = Object.values(BaseNote) as BaseNote[];
    for (let run = 0; run < 100; run++) {
      const neumes: Note[][][] = [];
      for (let i = 0; i < 1 + Math.floor(rand() * 8); i++) {
        const groups: Note[][] = [];
        for (let g = 0; g < 1 + Math.floor(rand() * 3); g++) {
          groups.push(Array.from({ length: 1 + Math.floor(rand() * 4) }, () => note(bases[Math.floor(rand() * bases.length)], 2 + Math.floor(rand() * 5))));
        }
        neumes.push(groups);
      }
      const n = notesOf(fromSpaced(sp(...neumes), []));
      for (let k = 1; k < n.length; k++) expect(n[k].x).toBeGreaterThanOrEqual(n[k - 1].x);
    }
  });
});

describe('accidentals', () => {
  const flat = (b: BaseNote, o: number): Note => ({ ...note(b, o), noteType: NoteType.Flat });
  it('stand close before the next neume, not a full neume gap away', () => {
    const [f, n] = notesOf(fromSpaced(sp([[flat(BaseNote.B, 4)]], [[note(BaseNote.C, 5)]]), []));
    expect(n.x - f.x).toBeLessThan(20);
    expect(n.x - f.x).toBeGreaterThan(10);
  });
  it('keep the neume gap after ordinary notes', () => {
    const [a, b] = notesOf(fromSpaced(sp([[note(BaseNote.B, 4)]], [[note(BaseNote.C, 5)]]), []));
    expect(b.x - a.x).toBeGreaterThanOrEqual(34);
  });
  it('close up in the two-voice layout only if every voice has an accidental there', () => {
    const [a, b] = fromSpaceds([sp([[flat(BaseNote.B, 4)]], [[note(BaseNote.C, 5)]]), sp([[note(BaseNote.D, 4)]], [[note(BaseNote.E, 4)]])], []);
    expect(notesOf(a)[1].x).toBe(notesOf(b)[1].x);
    expect(notesOf(a)[1].x).toBeGreaterThanOrEqual(34);
  });
});

describe('DTie bracket', () => {
  it('is a flat bracket: short legs, horizontal stroke, rounded corners (no curve apex)', () => {
    const t = new DTie(10, 40, { grouped: [] }, 45);
    const d = t.getPath();
    expect(d).toMatch(/^M10 40 v -3 q 0 -3 3 -3 h \d+ q 3 0 3 3 v 3$/);
    // the horizontal stroke is as long as the (width - 5) span minus both corner radii
    expect(d).toContain(`h ${45 - 5 - 6}`);
    expect(t.right).toBe(10 + 40);
  });

  it('stands higher over a liquescent than over a normal note of the same pitch (the liquescent glyph box is drawn 10 units lower)', () => {
    const tieY = (liq: boolean) => (fromSpaced(sp([[note(BaseNote.G, 4), note(BaseNote.D, 5, liq)]]), []).find((d) => d instanceof DTie) as DTie).y;
    expect(tieY(true)).toBe(tieY(false));   // the box is 10 lower, the bracket 10 higher than for a normal note: the same height
    const noteTop = (liq: boolean) => Math.min(...notesOf(fromSpaced(sp([[note(BaseNote.G, 4), note(BaseNote.D, 5, liq)]]), [])).map((d) => d.y));
    expect(tieY(true) - noteTop(true)).toBe(10);
    expect(tieY(false) - noteTop(false)).toBe(20);
  });

  it('never collapses for tiny widths', () => {
    const t = new DTie(0, 0, { grouped: [] }, 1);
    expect(t.getPath()).toMatch(/h \d+/);
    expect(t.right).toBeGreaterThan(0);
  });
});

describe('Drawables.fromSpaceds (two voices)', () => {
  it('aligns neume i of both voices at the same x', () => {
    const v1 = sp([[note(BaseNote.C, 4), note(BaseNote.D, 4), note(BaseNote.E, 4)]], [[note(BaseNote.F, 4)]]);
    const v2 = sp([[note(BaseNote.C, 4)]], [[note(BaseNote.F, 4)]]);
    const [a, b] = fromSpaceds([v1, v2], []);
    const na = notesOf(a), nb = notesOf(b);
    expect(nb[1].x).toBe(na[3].x);
  });

  it('handles voices with different neume counts', () => {
    const [a, b] = fromSpaceds([sp([[note(BaseNote.C, 4)]], [[note(BaseNote.D, 4)]]), { spaced: [] }], []);
    expect(notesOf(a).length).toBe(2);
    expect(b.length).toBe(0);
  });
});

describe('Drawables.fromSpaceds (spreadVoices)', () => {
  const C = () => note(BaseNote.C, 4), D = () => note(BaseNote.D, 4), E = () => note(BaseNote.E, 4), F = () => note(BaseNote.F, 4);
  const xs = (ds: any[]) => notesOf(ds).map(n => n.x);

  it('is off by default: the shorter neume keeps its natural spacing', () => {
    const [a, b] = fromSpaceds([sp([[C(), D(), E()]]), sp([[C(), D()]])], []);
    expect(xs(b)[1]).toBe(xs(a)[1]);
  });

  it('puts the second of two notes between the second and third of three, and keeps the first aligned', () => {
    const [a, b] = fromSpaceds([sp([[C(), D(), E()]]), sp([[C(), D()]])], [], { spreadVoices: true });
    const na = xs(a), nb = xs(b);
    expect(nb[0]).toBe(na[0]);
    expect(nb[1]).toBeGreaterThan(na[1]);
    expect(nb[1]).toBeLessThan(na[2]);
    expect(nb[1]).toBeCloseTo((na[1] + na[2]) / 2, 5);
  });

  it('divides four against three into thirds of the width of four, and four against two into halves', () => {
    const four = sp([[C(), D(), E(), F()]]);
    const [a, b] = fromSpaceds([four, sp([[C(), D(), E()]])], [], { spreadVoices: true });
    const na = xs(a), nb = xs(b);
    expect(nb[0]).toBe(na[0]);
    expect(nb[1]).toBeCloseTo(na[1] + (na[2] - na[1]) / 3, 5);
    expect(nb[2]).toBeCloseTo(na[2] + ((na[3] - na[2]) * 2) / 3, 5);
    const [c, d] = fromSpaceds([sp([[C(), D(), E(), F()]]), sp([[C(), D()]])], [], { spreadVoices: true });
    expect(xs(d)[0]).toBe(xs(c)[0]);
    expect(xs(d)[1]).toBeCloseTo(xs(c)[2], 5);
  });

  it('moves the neume bracket with the notes and keeps the width of the position', () => {
    const [a, b] = fromSpaceds([sp([[C(), D(), E()]], [[F()]]), sp([[C(), D()]], [[F()]])], [], { spreadVoices: true });
    const ties = (ds: any[]) => ds.filter(d => d instanceof DTie) as DTie[];
    expect(ties(b)[0].x).toBe(ties(a)[0].x);
    expect(ties(b)[0].right).toBeLessThanOrEqual(ties(a)[0].right);
    expect(xs(b)[2]).toBe(xs(a)[3]);                       // the next neume starts at the same x in both voices
  });

  it('leaves a neume of a single note, equal neumes and a voice alone as they are', () => {
    const [a, b] = fromSpaceds([sp([[C(), D(), E()]]), sp([[C()]])], [], { spreadVoices: true });
    expect(xs(b)[0]).toBe(xs(a)[0]);
    const equal = () => [sp([[C(), D()]]), sp([[E(), F()]])];
    const [x, y] = fromSpaceds(equal(), [], { spreadVoices: true });
    const [x0, y0] = fromSpaceds(equal(), []);
    expect([xs(x), xs(y)]).toEqual([xs(x0), xs(y0)]);
    const alone = fromSpaceds([sp([[C(), D(), E()]])], [], { spreadVoices: true })[0];
    expect(alone.map(d => [d.x, (d as any).y])).toEqual(fromSpaceds([sp([[C(), D(), E()]])], [])[0].map(d => [d.x, (d as any).y]));
  });
});

describe('Drawables.adiastematicFromSpaceds', () => {
  it('draws only direction steps and clamps to the staff box', () => {
    const ascending = Array.from({ length: 30 }, (_, i) => note(BaseNote.C, 2 + Math.floor(i / 7)));
    const [ds] = adiastematicFromSpaceds([sp([ascending])], []);
    for (const d of notesOf(ds)) { expect(d.y).toBeGreaterThanOrEqual(6); expect(d.y).toBeLessThanOrEqual(58); }
  });

  it('restarts each neume at the baseline', () => {
    const [ds] = adiastematicFromSpaceds([sp([[note(BaseNote.C, 4), note(BaseNote.G, 4)]], [[note(BaseNote.A, 2)]])], []);
    const n = notesOf(ds);
    expect(n[2].y).toBe(30);
    expect(n[1].y).toBeLessThan(n[0].y);
  });
});

describe('Drawables.requiredPadBottom', () => {
  it('needs (almost) no padding inside the staff and grows with every step below it', () => {
    expect(maxNoteBottomOf(undefined)).toBe(-Infinity);
    expect(requiredPadBottom(maxNoteBottomOf(sp([[note(BaseNote.G, 4)]])))).toBe(0);
    expect(requiredPadBottom(maxNoteBottomOf(sp([[note(BaseNote.E, 4)]])))).toBe(3);
    const d3 = requiredPadBottom(maxNoteBottomOf(sp([[note(BaseNote.D, 3)]])));
    const b2 = requiredPadBottom(maxNoteBottomOf(sp([[note(BaseNote.B, 2)]])));
    expect(d3).toBeGreaterThan(0);
    expect(b2 - d3).toBe(10);
  });

  it('covers the lowest ledger line of the note', () => {
    for (const [b, o] of [[BaseNote.C, 4], [BaseNote.F, 3], [BaseNote.D, 3], [BaseNote.G, 1]] as [BaseNote, number][]) {
      const s = sp([[note(b, o)]]);
      const lowestLedger = Math.max(-Infinity, ...helpers(fromSpaced(s, [])).map(h => h.y));
      expect(85 + requiredPadBottom(maxNoteBottomOf(s))).toBeGreaterThan(lowestLedger);
    }
  });
});
