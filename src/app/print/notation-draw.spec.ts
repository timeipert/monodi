import { drawDashedNoteHead, drawSyllableNotation } from './notation-draw';
import { syllableGeometry } from './notation-geometry';
import { BaseNote, NoteType, Syllable, SyllableType } from '../types/model';

const note = (uuid: string, base: BaseNote, octave: number) => ({ uuid, base, octave, liquescent: false, noteType: NoteType.Normal, focus: false });
const syllable = (notes: any[]): Syllable => ({
  uuid: 's1', kind: 'Syllable', text: 'la', syllableType: SyllableType.Normal,
  notes: { spaced: notes.map((n) => ({ nonSpaced: [{ grouped: [n] }] })) },
} as any);

/** A jsPDF stand-in that writes down the drawing calls. */
function recorder(): { doc: any; log: string[] } {
  const log: string[] = [];
  const doc: any = new Proxy({}, { get: (_t, name: string) => (...args: any[]) => { log.push(name === 'setLineDashPattern' ? `${name}:${JSON.stringify(args[0])}` : name); return doc; } });
  return { doc, log };
}

describe('drawSyllableNotation: dashed notes (the mi sign)', () => {
  const geom = syllableGeometry(syllable([note('a', BaseNote.G, 4), note('b', BaseNote.A, 4)]), { showClef: false, adiastematic: false });
  const frame = { cellX: 0, rawTopY: 0, rawTop: 40, S: 0.25, voiceStep: 0 };
  const dashedCalls = (log: string[]) => log.filter((c) => c.startsWith('setLineDashPattern:') && c !== 'setLineDashPattern:[]');

  it('fills every note head when nothing is marked', () => {
    const { doc, log } = recorder();
    drawSyllableNotation(doc, geom, frame, [0, 0, 0]);
    expect(log.filter((c) => c === 'fillEvenOdd').length).toBe(2);
    expect(dashedCalls(log).length).toBe(0);
  });

  it('draws only the marked note as a dashed outline and fills the other', () => {
    const { doc, log } = recorder();
    drawSyllableNotation(doc, geom, { ...frame, dashedNotes: new Set(['b']) }, [0, 0, 0]);
    expect(log.filter((c) => c === 'fillEvenOdd').length).toBe(1);
    expect(log.filter((c) => c === 'stroke').length).toBe(1);
    expect(dashedCalls(log).length).toBe(1);
    // the pattern is switched off again for what is drawn next
    expect(log[log.length - 1]).toBe('setLineDashPattern:[]');
  });

  it('draws the sign of the legend as a dashed note head', () => {
    const { doc, log } = recorder();
    drawDashedNoteHead(doc, 10, 10, 4);
    expect(dashedCalls(log).length).toBe(1);
    expect(log).toContain('stroke');
    expect(log).not.toContain('fillEvenOdd');
  });
});
