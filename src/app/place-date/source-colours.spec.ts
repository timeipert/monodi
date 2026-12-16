import { colourByCentury, colourByValue, HUES, shapePath } from './source-colours';

describe('colours of the manuscript dots', () => {
  it('gives nine values a colour and a shape of their own, the most frequent first, and folds the rest', () => {
    const values = new Map<string, string | null>([['none', null], ['a1', 'a'], ['a2', 'a']]);
    'bcdefghijk'.split('').forEach((v) => values.set(v, v));
    const got = colourByValue(values);
    expect(got.legend.map((c) => c.label)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'Other', 'Not known']);
    expect(new Set(got.legend.slice(0, 9).map((c) => c.colour + c.shape)).size).toBe(9);
    expect(got.of.get('a2')).toBe(got.legend[0]);
    expect(got.of.get('a1')!.colour).toBe(HUES[0]);
    expect(got.of.get('k')!.label).toBe('Other');
    expect(got.legend[9].count).toBe(2);
    expect(got.of.get('none')!.label).toBe('Not known');
  });

  it('goes from light to dark with the centuries', () => {
    const got = colourByCentury(new Map([['late', 1502], ['turn', 1200], ['early', 880], ['open', null]]));
    expect(got.legend.map((c) => c.label)).toEqual(['10th century or before', '12th century', '15th century or later', 'Not dated']);
    expect(got.of.get('turn')!.label).toBe('12th century');
  });

  it('draws the three shapes', () => {
    expect(shapePath('square', 10, 10, 4)).toContain('h');
    expect(shapePath('diamond', 10, 10, 4).startsWith('M10,5')).toBeTrue();
    expect(shapePath('circle', 10, 10, 4)).toContain('a4,4');
  });
});
