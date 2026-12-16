import { cluster, columns, patternCounts, placeCards, signSources, squareAround } from './signs-data';

const region = (id: string, folioLabel: string, name: string) => ({ id, name, folio: '0', folioLabel, points: '0,0 100,0 100,100 0,100' });
const item = (id: string, regionId: string, pattern: string, x: number, variant?: string) =>
  ({ id, regionId, pattern, variant, points: `${x},10 ${x + 2},10 ${x + 2},12 ${x},12` });
const row = (id: string, sigle: string) => ({ id, sigle, place: null, placeText: '', date: null, dateText: '' });

describe('signs data', () => {
  const sources = [
    {
      id: 'a',
      annotationRegions: [region('r2', '10v', 'Line 3'), region('r1', '8r', 'Line 6')],
      annotationItems: [item('i3', 'r2', '*', 40), item('i1', 'r1', '*', 30, 'b'), item('i2', 'r1', '*', 20), item('i4', 'r1', '[*u]', 50), item('lost', 'none', '*', 5)],
    },
    { id: 'b', annotationRegions: [region('r3', '1r', 'Line 1')], annotationItems: [item('i5', 'r3', '*', 1)] },
    { id: 'c', annotationRegions: [], annotationItems: [] },
  ];

  it('groups the snippets of a manuscript by pattern, without variant letter first and then in book order', () => {
    const list = signSources([row('a', 'A 1'), row('b', ''), row('c', 'C 3')], sources);
    expect(list.map((s) => s.sigle)).toEqual(['A 1', '(no siglum)']);
    expect(list[0].signs.get('*')!.map((s) => s.itemId)).toEqual(['i2', 'i3', 'i1']);
    expect(list[0].signs.get('*')![0].where).toBe('fol. 8r, line 6');
    expect(list[0].signs.get('[*u]')!.length).toBe(1);
  });

  it('shows only the manuscripts that pass the filters', () => {
    expect(signSources([row('b', 'B 2')], sources).map((s) => s.id)).toEqual(['b']);
  });

  it('puts the most widespread pattern first', () => {
    const list = signSources([row('a', 'A'), row('b', 'B')], sources);
    expect(patternCounts(list)).toEqual([{ pattern: '*', count: 2 }, { pattern: '[*u]', count: 1 }]);
  });

  it('cuts a square in pixels around a sign and keeps it on the page', () => {
    const r = squareAround({ x: 0, y: 0, w: 4, h: 1 }, 1000, 2000, 1);
    expect(r).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    const far = squareAround({ x: 99, y: 99, w: 1, h: 1 }, 1000, 1000, 2);
    expect(far.x + far.w).toBeCloseTo(100);
    expect(far.y + far.h).toBeCloseTo(100);
  });

  it('joins manuscripts that stand close together into one node', () => {
    const groups = cluster([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 200, y: 0 }], (p) => p, 30);
    expect(groups.map((g) => [g.x, g.items.length])).toEqual([[5, 2], [200, 1]]);
  });

  it('places cards beside their nodes without covering each other, or not at all', () => {
    const node = { x: 200, y: 200, w: 100, h: 100 };
    const boxes = placeCards([node, { ...node, x: 240 }], 500, 400);
    const [a, b] = boxes.map((box) => box!);
    expect(a.left + a.w <= b.left || b.left + b.w <= a.left || a.top + a.h <= b.top || b.top + b.h <= a.top).toBeTrue();
    expect(placeCards([node], 120, 120)).toEqual([null]);
  });

  it('keeps the columns of the time axis apart', () => {
    const cols = columns([100, 500, 110, 170], (x) => x, 60, 6);
    expect(cols.map((c) => c.items)).toEqual([[100, 110], [170], [500]]);
    for (let i = 1; i < cols.length; i++) expect(cols[i].left).toBeGreaterThanOrEqual(cols[i - 1].left + 66);
  });
});
