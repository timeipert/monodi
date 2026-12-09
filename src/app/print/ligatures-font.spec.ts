import { jsPDF } from 'jspdf';
import { registerEmbeddedFont } from '../pdf-font';
import { withLigatures } from './ligatures';

/** The bundled Crimson Text files (not a stand-in): the glyphs must really be reachable through jsPDF. */
describe('ligatures with the bundled Crimson Text', () => {
  let doc: jsPDF;
  beforeAll(async () => {
    doc = new jsPDF({ unit: 'pt', format: [200, 100] });
    withLigatures(doc);
    await registerEmbeddedFont(doc, 'CrimsonText');
  });

  for (const style of ['normal', 'bold', 'italic']) {
    it(`sets fi, fl and ff as ligature glyphs in the ${style} cut`, () => {
      doc.setFont('CrimsonText', style);
      doc.setFontSize(10);
      for (const pair of ['fi', 'fl', 'ff']) {
        // a joiner between the letters keeps them apart (and is dropped): the ligature differs in width from the two letters
        expect(doc.getTextWidth(pair)).withContext(`${pair} ${style}`).not.toBe(doc.getTextWidth(pair[0] + '‌' + pair[1]));
      }
      const font = (doc as any).internal.getFont();
      for (const form of [0xfb00, 0xfb01, 0xfb02, 0xfb03, 0xfb04]) expect(font.metadata.characterToGlyph(form)).withContext(`U+${form.toString(16)}`).toBeGreaterThan(0);
    });
  }

  for (const style of ['normal', 'bold', 'italic']) {
    it(`sets Th and the listed fj as ligature glyphs, and leaves fb of a compound alone, in the ${style} cut`, () => {
      doc.setFont('CrimsonText', style);
      doc.setFontSize(10);
      expect(doc.getTextWidth('Thomas')).withContext(`Th ${style}`).not.toBe(doc.getTextWidth('T\u200Chomas'));
      expect(doc.getTextWidth('fjord')).withContext(`fj ${style}`).not.toBe(doc.getTextWidth('f\u200Cjord'));
      expect(doc.getTextWidth('Aufbau')).withContext(`Auf|bau ${style}`).toBe(doc.getTextWidth('Auf\u200Cbau'));
      const font = (doc as any).internal.getFont();
      for (let cp = 0xf105; cp <= 0xf10d; cp++) expect(font.metadata.characterToGlyph(cp)).withContext(`U+${cp.toString(16)} ${style}`).toBeGreaterThan(0);
    });
  }

  it('draws a text with ligatures without breaking the rest of the line', () => {
    doc.setFont('CrimsonText', 'normal');
    doc.text('Differenzierung offenbar', 10, 20);
    expect(doc.getNumberOfPages()).toBe(1);
    expect(doc.getTextWidth('Differenzierung')).toBeGreaterThan(40);
  });
});
