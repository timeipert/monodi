import { layoutCommentTree, TreeKit } from './comment-tree-layout';
import { breakLines, markupSegments } from './rich-text';

const drawn: string[] = [];
const kit: TreeKit = {
  fs: 10, lineH: 13, maxCellW: 100, gapX: 8, gapY: 4,
  width: (t, _s, size) => t.length * size * 0.5,
  draw: (t, x, y) => drawn.push(`${t}@${Math.round(x)},${Math.round(y)}`),
  rect: () => {},
  bracket: (x, y, h) => drawn.push(`]@${Math.round(x)},${Math.round(y)}+${Math.round(h)}`),
  notes: () => ({ w: 50, h: 30, draw: (x, y) => drawn.push(`notes@${Math.round(x)},${Math.round(y)}`) }),
};
const leaf = (content: any): any => ({ kind: 'CommentTreeLeaf', id: Math.random() + '', content });

describe('rich text', () => {
  it('reads the markup: plain italic, ((roman)), [[BOLD]] and {{boxed}}', () => {
    const s = markupSegments('a ((b)) [[c]] {{d}}', 10);
    expect(s.map((x) => x.style)).toEqual(['italic', 'normal', 'italic', 'bold', 'italic', 'normal']);
    expect(s.find((x) => x.style === 'bold')!.w).toBe('C');
    expect(s.find((x) => x.boxed)!.w).toBe('d');
  });
  it('wraps at the given width', () => {
    const lines = breakLines(markupSegments('one two three four five six', 10), 60, kit);
    expect(lines.length).toBeGreaterThan(1);
  });
});

describe('layoutCommentTree', () => {
  beforeEach(() => (drawn.length = 0));

  it('places a 1x3 grid (text, bracket, text) side by side; the bracket spans the row', () => {
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [[leaf({ kind: 'Text', content: 'Gratuletur' }), leaf({ kind: 'Bracket' }), leaf({ kind: 'Text', content: 'Gratultur, aber Notation' })]] };
    const box = layoutCommentTree(tree, kit, 400);
    box.draw(0, 0, box.h);
    const xs = drawn.map((d) => Number(d.split('@')[1].split(',')[0]));
    expect(xs[0]).toBe(0);
    expect(drawn[1].startsWith(']@')).toBeTrue();
    expect(xs[2]).toBeGreaterThan(xs[1]);
    expect(box.w).toBeGreaterThan(50);
  });

  it('stacks rows (witnesses) and keeps columns aligned', () => {
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [
      [leaf({ kind: 'Text', content: 'A' }), leaf({ kind: 'Text', content: 'x' })],
      [leaf({ kind: 'Text', content: 'BBBBBB' }), leaf({ kind: 'Text', content: 'y' })],
    ] };
    const box = layoutCommentTree(tree, kit, 400);
    box.draw(0, 0, box.h);
    const pos = Object.fromEntries(drawn.map((d) => { const [t, p] = d.split('@'); return [t, p.split(',').map(Number)]; }));
    expect(pos['x'][0]).toBe(pos['y'][0]);   // same column
    expect(pos['y'][1]).toBeGreaterThan(pos['x'][1]); // next row
  });

  it('columns take their natural width: a wide cell is not squeezed by narrow neighbours', () => {
    const wide: TreeKit = { ...kit, notes: (_z, _c, maxW) => ({ w: Math.min(300, maxW), h: Math.ceil(300 / Math.min(300, maxW)) * 20, draw: () => {} }) };
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [[
      leaf({ kind: 'Notes', content: { kind: 'ZeileContainer', children: [] } }),
      leaf({ kind: 'Bracket' }),
      leaf({ kind: 'Text', content: 'aus' }),
    ]] };
    // 400 wide, three columns: an equal share (~130) would wrap the 300 wide notes into three rows
    const box = layoutCommentTree(tree, wide, 400);
    expect(box.h).toBe(20);
    // when it really does not fit, the wide column takes what the small ones leave
    const tight = layoutCommentTree(tree, wide, 200);
    expect(tight.h).toBeGreaterThan(20);
  });

  it('draws notes leaves through the kit and ignores undecided cells', () => {
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [[leaf({ kind: 'Notes', content: { kind: 'ZeileContainer', children: [] } }), { kind: 'CommentTreeUndecided', id: 'u' }]] };
    const box = layoutCommentTree(tree, kit, 400);
    box.draw(5, 5, box.h);
    expect(drawn).toEqual(['notes@5,5']);
    expect(box.h).toBe(30);
  });

  it('breaks a row whose cells do not fit side by side into lines inside the margin; a bracket stays with the cell after it', () => {
    const wide: TreeKit = { ...kit, notes: () => ({ w: 180, h: 30, anchor: 15, draw: (x, y) => drawn.push(`notes@${Math.round(x)},${Math.round(y)}`) }) };
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [[
      leaf({ kind: 'Notes', content: {} }), leaf({ kind: 'Text', content: 'wie 3C' }), leaf({ kind: 'Bracket' }), leaf({ kind: 'Notes', content: {} }),
    ]] };
    const box = layoutCommentTree(tree, wide, 250);
    box.draw(0, 0, box.h);
    expect(box.w).toBeLessThanOrEqual(250);                         // nothing runs over the margin
    const at = (prefix: string) => drawn.filter((d) => d.startsWith(prefix)).map((d) => d.split('@')[1].split(',').map(parseFloat));
    const [n1, n2] = at('notes');
    expect(n2[1]).toBeGreaterThan(n1[1]);                          // the second staff stands below the first
    const bracket = at(']')[0];
    expect(bracket[0]).toBe(0);                                    // the bracket opens the second line, with its cell
    expect(bracket[1]).toBeGreaterThan(n1[1]);
  });
});

describe('layoutCommentTree: a scheme of short cells', () => {
  it('gives all columns the width of the widest cell', () => {
    drawn.length = 0;
    const row = (xs: string[]) => xs.map((t) => leaf({ kind: 'Text', content: t }));
    const tree: any = { kind: 'CommentTreeGrid', id: 'g', items: [row(['a', 'x', 'a', 'b']), row(['1A', '(2A)', '', '(3A)'])] };
    const box = layoutCommentTree(tree, kit, 400);
    box.draw(0, 0, box.h);
    const xOf = (t: string) => Number(drawn.find((d) => d.startsWith(t + '@'))!.split('@')[1].split(',')[0]);
    const colX = [xOf('a'), xOf('x'), drawn.filter((d) => d.startsWith('a@'))[1], xOf('b')].map((v) => (typeof v === 'string' ? Number(v.split('@')[1].split(',')[0]) : v));
    const steps = colX.slice(1).map((v, i) => v - colX[i]);
    // equal steps (the drawn x are rounded to whole points, so they may differ by one)
    expect(Math.min(...steps)).toBeGreaterThan(20);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1);
  });
});
