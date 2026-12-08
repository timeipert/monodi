import { canSetLigatures, pdfTextString, registerLigatureGlyphs, setLigatures, withLigatures } from './ligatures';

describe('setLigatures (the setter)', () => {
  const ffi = 'ﬃ', ffl = 'ﬄ', ff = 'ﬀ', fi = 'ﬁ', fl = 'ﬂ';

  it('sets ff, fi, fl, ffi and ffl, the longest ligature first', () => {
    expect(setLigatures('fides')).toBe(`${fi}des`);
    expect(setLigatures('flos')).toBe(`${fl}os`);
    expect(setLigatures('offero')).toBe(`o${ff}ero`);
    expect(setLigatures('officium')).toBe(`o${ffi}cium`);
    expect(setLigatures('afflictus')).toBe(`a${ffl}ictus`);
    expect(setLigatures('Waffle')).toBe(`Wa${ffl}e`);
  });

  it('returns a text without f unchanged', () => {
    const t = 'Dominus vobiscum';
    expect(setLigatures(t)).toBe(t);
  });

  it('leaves other letters after f alone', () => {
    expect(setLigatures('fa fe fo fu fr ft')).toBe('fa fe fo fu fr ft');
    expect(setLigatures('Fi')).toBe('Fi');
  });

  it('does not set a ligature where a zero-width non-joiner stands, and removes the joiner', () => {
    expect(setLigatures('Schilf\u200Cfischer')).toBe(`Schilf${fi}scher`);
    expect(setLigatures('Stif\u200Ct')).toBe('Stift');
  });

  it('keeps the compound boundary of the German prefix "auf"', () => {
    expect(setLigatures('Auffassung')).toBe('Auffassung');
    expect(setLigatures('Aufführung')).toBe('Aufführung');
    expect(setLigatures('Auflage')).toBe('Auflage');
    expect(setLigatures('(Aufl.)')).toBe('(Aufl.)');
    expect(setLigatures('auffällig und fides')).toBe(`auffällig und ${fi}des`);
    // "auf" inside a longer word is no prefix
    expect(setLigatures('Kauffrau')).toBe(`Kau${ff}rau`);
  });
});

describe('the ligature glyphs of Crimson Text', () => {
  /** A jsPDF document reduced to what the setter touches: one font entry per cut, found by `internal.getFont(name, style)`. */
  const fakeDoc = (fontName: string, codeMap: Record<number, number>) => {
    const calls: { text: any[]; width: string[]; split: string[]; written: string[] } = { text: [], width: [], split: [], written: [] };
    const fonts: Record<string, any> = {};
    for (const style of ['normal', 'bold', 'italic', 'bolditalic']) fonts[`${fontName}|${style}`] = { fontName, metadata: { cmap: { unicode: { codeMap: { ...codeMap } } } } };
    const active = fonts[`${fontName}|normal`];
    const doc: any = {
      internal: { getFont: (name?: string, style?: string) => (name === undefined ? active : fonts[`${name}|${style}`]), write: (s: string) => calls.written.push(s) },
      getCharSpace: () => 0,
      text: (t: any) => { calls.text.push(t); calls.written.push('<drawn>'); return doc; },
      getTextWidth: (t: string) => { calls.width.push(t); return t.length; },
      splitTextToSize: (t: string) => { calls.split.push(t); return [t]; },
    };
    return { doc, calls, fonts };
  };
  const crimson = () => ({ 0xf100: 11, 0xf101: 12, 0xf102: 13, 0xf103: 14, 0xf104: 15 } as Record<number, number>);

  it('registers U+FB00…U+FB04 at the glyphs of the private-use code points, in every cut', () => {
    const { doc, fonts } = fakeDoc('CrimsonText', crimson());
    expect(registerLigatureGlyphs(doc)).toBe(4);
    for (const font of Object.values(fonts)) {
      const codeMap = font.metadata.cmap.unicode.codeMap;
      expect(codeMap[0xfb00]).toBe(11);
      expect(codeMap[0xfb01]).toBe(12);
      expect(codeMap[0xfb03]).toBe(13);
      expect(codeMap[0xfb02]).toBe(14);
      expect(codeMap[0xfb04]).toBe(15);
    }
  });

  it('registers nothing for another font or a font without the ligature glyphs', () => {
    expect(registerLigatureGlyphs(fakeDoc('NotoSans', crimson()).doc)).toBe(0);
    expect(registerLigatureGlyphs(fakeDoc('CrimsonText', {}).doc)).toBe(0);
  });

  it('sets ligatures in text, width and line breaking when the active font has them', () => {
    const { doc, calls } = fakeDoc('CrimsonText', crimson());
    registerLigatureGlyphs(doc);
    expect(canSetLigatures(doc)).toBeTrue();
    withLigatures(doc);
    doc.text('fides', 1, 2);
    doc.text(['flos', 'ora'], 1, 2);
    doc.getTextWidth('offero');
    doc.splitTextToSize('fi fi', 100);
    expect(calls.text).toEqual(['ﬁdes', ['ﬂos', 'ora']]);
    expect(calls.width).toEqual(['oﬀero']);
    expect(calls.split).toEqual(['ﬁ ﬁ']);
  });

  it('wraps a text with ligatures in an ActualText span holding the letters as written, and no other text', () => {
    const { doc, calls } = fakeDoc('CrimsonText', crimson());
    registerLigatureGlyphs(doc);
    withLigatures(doc);
    doc.text('fides', 1, 2);
    doc.text('Dominus', 1, 2);
    doc.text(['flos', 'ora'], 1, 2);
    expect(calls.written).toEqual([
      `/Span <</ActualText ${pdfTextString('fides')}>> BDC`, '<drawn>', 'EMC',
      '<drawn>',
      `/Span <</ActualText ${pdfTextString('flos\nora')}>> BDC`, '<drawn>', 'EMC',
    ]);
  });

  it('writes a PDF text string as UTF-16BE with a byte order mark', () => {
    expect(pdfTextString('fi')).toBe('<FEFF00660069>');
    expect(pdfTextString('ä')).toBe('<FEFF00E4>');
  });

  it('leaves the text alone for fonts without the glyphs and for letter-spaced text', () => {
    const plain = fakeDoc('NotoSans', crimson());
    withLigatures(plain.doc);
    plain.doc.text('fides', 1, 2);
    expect(plain.calls.text).toEqual(['fides']);

    const spaced = fakeDoc('CrimsonText', crimson());
    registerLigatureGlyphs(spaced.doc);
    withLigatures(spaced.doc);
    spaced.doc.text('fides', 1, 2, { charSpace: 1 });
    expect(spaced.calls.text).toEqual(['fides']);
  });

  it('can be applied twice without wrapping twice', () => {
    const { doc, calls } = fakeDoc('CrimsonText', crimson());
    registerLigatureGlyphs(doc);
    withLigatures(withLigatures(doc));
    doc.text('fides', 1, 2);
    expect(calls.text.length).toBe(1);
  });
});
