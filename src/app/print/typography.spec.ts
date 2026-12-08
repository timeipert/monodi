import { typo, typoPieces } from './typography';

describe('typo: ranges and dashes', () => {
  it('sets a hyphen between numbers as an en dash', () => {
    expect(typo('1-4, 6-19: Hexameter')).toBe('1–4, 6–19: Hexameter');
    expect(typo('1.-2. Note singuläre Graphie')).toBe('1.–2. Note singuläre Graphie');
    expect(typo('((1a-4b:))')).toBe('((1a–4b:))');
    expect(typo('f. 3-5 und S. 12-15 und Takt 12-14')).toBe('f. 3–5 und S. 12–15 und Takt 12–14');
  });
  it('leaves IDs, shelfmarks and web addresses alone', () => {
    expect(typo('vgl. Pa 1235-206-6')).toBe('vgl. Pa 1235-206-6');
    expect(typo('wie in Bo 7-15v-4.')).toBe('wie in Bo 7-15v-4.');
    expect(typo('Ba 12-47')).toBe('Ba 12-47');
    expect(typo('https://example.org/a/1-2')).toBe('https://example.org/a/1-2');
    expect(typo('ab9c280c-51e7-4145-ae6a')).toBe('ab9c280c-51e7-4145-ae6a');
  });
  it('turns a hyphen with spaces around it into a dash', () => {
    expect(typo('Mensur - ein Zeichen')).toBe('Mensur – ein Zeichen');
    expect(typo('Kyrie-Eleison')).toBe('Kyrie-Eleison');
  });
});

describe('typoPieces: italic text', () => {
  it('sets brackets inside italics upright', () => {
    const p = typoPieces('(vgl.', 'italic');
    expect(p.map((x) => [x.text, x.style])).toEqual([['(', 'normal'], ['vgl.', 'italic']]);
    const q = typoPieces('1300).', 'italic');
    expect(q.map((x) => [x.text, x.style])).toEqual([['1300', 'italic'], [')', 'normal'], ['.', 'italic']]);
    expect(q[1].gapBefore).toBeGreaterThan(0);
  });
  it('leaves roman text as one piece, brackets included', () => {
    expect(typoPieces('(vgl.', 'normal')).toEqual([{ text: '(vgl.', style: 'normal', gapBefore: 0 }]);
  });
  it('gives the commas of a list of numbers a thin space, but not "1,5"', () => {
    const p = typoPieces('1,3,4,6:', 'normal');
    expect(p.map((x) => x.text)).toEqual(['1,', '3,', '4,', '6:']);
    expect(p[1].gapBefore).toBeGreaterThan(0);
    expect(typoPieces('1,5', 'normal').length).toBe(1);
  });
  it('airs the plus between clef signs and moves an apostrophe off the letter in italics', () => {
    expect(typoPieces('c4+F2', 'italic').map((x) => x.text)).toEqual(['c4', '+', 'F2']);
    const a = typoPieces("c'", 'italic');
    expect(a.map((x) => x.text)).toEqual(['c', "'"]);
    expect(a[1].gapBefore).toBeGreaterThan(0);
  });
});
