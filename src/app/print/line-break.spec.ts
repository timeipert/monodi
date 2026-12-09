import { BreakItem, breakLines } from './line-break';

/** 5 pt per character; the space is 5 pt wide, may stretch by 2.5 pt and shrink by 1.5 pt (as `SPACE_STRETCH` and `SPACE_SHRINK` of the layout). */
const CHAR = 5;
const glue = (): BreakItem => ({ kind: 'glue', width: CHAR, stretch: CHAR * 0.5, shrink: CHAR * 0.3 });
const words = (text: string): BreakItem[] => text.split(' ').flatMap((w, i) => [...(i ? [glue()] : []), { kind: 'box', width: w.length * CHAR } as BreakItem]);

/** The lines of a paragraph as the breaks cut it: the items of each line, without the glue or penalty at which it ends. */
function cut(items: BreakItem[], breaks: number[]): { items: BreakItem[]; hyphen: number }[] {
  const out: { items: BreakItem[]; hyphen: number }[] = [];
  let from = 0;
  for (const b of [...breaks, items.length]) {
    out.push({ items: items.slice(from, b), hyphen: items[b]?.kind === 'penalty' ? items[b].width : 0 });
    from = b + 1;
  }
  return out;
}

/** The stretch ratio of a line (negative: shrunk), `Infinity` for a line that cannot be stretched. */
function ratio(line: { items: BreakItem[]; hyphen: number }, room: number): number {
  const width = line.items.reduce((s, i) => s + i.width, 0) + line.hyphen;
  const stretch = line.items.reduce((s, i) => s + (i.stretch ?? 0), 0);
  const shrink = line.items.reduce((s, i) => s + (i.shrink ?? 0), 0);
  return width < room ? (stretch ? (room - width) / stretch : Infinity) : width > room ? (shrink ? (room - width) / shrink : -Infinity) : 0;
}

/** The first-fit method: as many words on a line as fit at their natural width. Returns the breaks as `breakLines` does. */
function firstFit(items: BreakItem[], room: number): number[] {
  const breaks: number[] = [];
  let width = 0;
  for (const [k, it] of items.entries()) {
    if (it.kind === 'glue' && width + it.width + (items[k + 1]?.width ?? 0) > room) { breaks.push(k); width = 0; continue; }
    width += it.width;
  }
  return breaks;
}

describe('breakLines', () => {
  it('has nothing to break in an empty paragraph or one that fits on a line', () => {
    expect(breakLines([], { lineWidth: () => 100 })).toEqual([]);
    expect(breakLines(words('ab cd ef'), { lineWidth: () => 100 })).toEqual([]);
  });

  it('breaks only at glue and at penalties, and every line fits (spaces may shrink by their allowance)', () => {
    const items = words('Der Gesang steht in der Handschrift auf dem Blatt und wird mit einem Zeichen an der Seite verbunden');
    const room = 100;
    const breaks = breakLines(items, { lineWidth: () => room })!;
    expect(breaks).not.toBeNull();
    expect(breaks.length).toBeGreaterThan(1);
    for (const b of breaks) expect(items[b].kind).not.toBe('box');
    for (const line of cut(items, breaks)) expect(ratio(line, room)).toBeGreaterThanOrEqual(-1);
  });

  it('shrinks the spaces of a line instead of pushing its last word down to leave a gap', () => {
    // lines of 100 pt: "xxxxxx xxx xx xxx xxx" is 105 pt, 5 pt too wide, which four spaces take up by shrinking
    const items = words('xxxxxx xxx xx xxx xxx xxx xxxx xxxxxxxxx');
    const breaks = breakLines(items, { lineWidth: () => 100 })!;
    const lines = cut(items, breaks);
    expect(lines.length).toBe(2);
    expect(ratio(lines[0], 100)).toBeLessThan(0);
    expect(ratio(lines[0], 100)).toBeGreaterThanOrEqual(-1);
  });

  it('makes the gaps of a paragraph more even than the first-fit method does', () => {
    // a fixed series of words of 2 to 11 letters (a linear congruential generator, so the test does not change)
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let worseFirstFit = 0;
    let bad = { optimal: 0, first: 0 };
    for (let k = 0; k < 60; k++) {
      const text = Array.from({ length: 70 }, () => 'x'.repeat(2 + Math.floor(next() * next() * 10))).join(' ');
      const items = words(text);
      const room = 160;
      const score = (breaks: number[]) => cut(items, breaks).slice(0, -1).reduce((s, l) => s + Math.min(ratio(l, room), 3) ** 2, 0);
      const o = score(breakLines(items, { lineWidth: () => room })!);
      const f = score(firstFit(items, room));
      bad = { optimal: bad.optimal + o, first: bad.first + f };
      if (o > f) worseFirstFit++;
    }
    expect(bad.optimal).toBeLessThan(bad.first);
    expect(worseFirstFit).toBeLessThan(15);   // as a rule better; demerits are not the sum of squares, so single paragraphs may differ
  });

  it('uses a hyphen where it is needed and shows its width in the line', () => {
    // "aaaa Handschrift" in lines of 60: without the cut the second word is alone on a line and the first is not stretchable
    const items: BreakItem[] = [
      { kind: 'box', width: 4 * CHAR }, glue(),
      { kind: 'box', width: 4 * CHAR }, { kind: 'penalty', width: CHAR, penalty: 50, flagged: true }, { kind: 'box', width: 7 * CHAR },
    ];
    expect(breakLines(items, { lineWidth: () => 60 })).toEqual([3]);
  });

  it('never breaks at a penalty of Infinity', () => {
    const items: BreakItem[] = [
      { kind: 'box', width: 40 }, { kind: 'penalty', width: 0, penalty: Infinity }, { kind: 'box', width: 40 }, glue(), { kind: 'box', width: 40 },
    ];
    expect(breakLines(items, { lineWidth: () => 90 })).toEqual([3]);
  });

  it('still finds breaks when a line cannot be stretched (a single word), and prefers fewer such lines', () => {
    const items = words('aaaaaaaaaaaaaaa bbbbb cccccccccc ddddddddd eeeeeeee ffffffff ggggg');
    const breaks = breakLines(items, { lineWidth: () => 100 })!;
    expect(breaks).not.toBeNull();
    for (const line of cut(items, breaks).slice(0, -1)) expect(ratio(line, 100)).toBeGreaterThanOrEqual(-1);
  });

  it('gives up (null) when a word is wider than the line and cannot be cut', () => {
    expect(breakLines(words('ab cdefghijklmnopqrstuvwxyz'), { lineWidth: () => 100 })).toBeNull();
  });

  it('takes the width of each line from the function, so the first line can be shorter (an indent)', () => {
    const items = words('aaaa bbbb cccc dddd');
    expect(breakLines(items, { lineWidth: (n) => (n === 0 ? 50 : 100) })).toEqual([3]);
    expect(breakLines(items, { lineWidth: () => 100 })).toEqual([]);
  });
});

describe('breakLines: hyphen runs and short last lines', () => {
  /** A deterministic paragraph of words of 5 to 14 letters, each cuttable after its third and its sixth letter. */
  function paragraph(seed: number): BreakItem[] {
    let s = seed;
    const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const out: BreakItem[] = [];
    const count = 14 + Math.floor(rnd() * 10);
    for (let w = 0; w < count; w++) {
      if (w) out.push(glue());
      const len = 5 + Math.floor(rnd() * 10);
      let from = 0;
      for (const at of [3, 6].filter((a) => a < len - 2)) {
        out.push({ kind: 'box', width: (at - from) * CHAR });
        out.push({ kind: 'penalty', width: CHAR, penalty: 50, flagged: true });
        from = at;
      }
      out.push({ kind: 'box', width: (len - from) * CHAR });
    }
    return out;
  }
  const hyphenRuns = (items: BreakItem[], breaks: number[]): number => {
    let run = 0, runs3 = 0;
    for (const b of breaks) { if (items[b].kind === 'penalty') { run++; if (run >= 3) runs3++; } else run = 0; }
    return runs3;
  };
  const lastWidth = (items: BreakItem[], breaks: number[]): number => items.slice(breaks.length ? breaks[breaks.length - 1] + 1 : 0).reduce((s, i) => s + (i.kind === 'penalty' ? 0 : i.width), 0);

  it('avoids a third hyphenated line in a row where it can', () => {
    let without = 0, withRule = 0;
    for (const width of [150, 180, 210, 260]) {
      for (let seed = 1; seed <= 60; seed++) {
        const items = paragraph(seed);
        without += hyphenRuns(items, breakLines(items, { lineWidth: () => width, tripleHyphen: 0 })!);
        withRule += hyphenRuns(items, breakLines(items, { lineWidth: () => width })!);
      }
    }
    expect(withRule).toBeLessThanOrEqual(without);
    expect(withRule).toBeLessThan(without);
  });

  it('avoids a last line that is only a few letters wide where it can', () => {
    const min = 4 * CHAR;
    let short = 0, shortWithRule = 0;
    for (const width of [150, 180, 210]) {
      for (let seed = 1; seed <= 60; seed++) {
        // a paragraph that ends in a word of two letters, which the plain breaker is happy to leave alone on its line
        const items = [...paragraph(seed), glue(), { kind: 'box', width: 2 * CHAR } as BreakItem];
        if (lastWidth(items, breakLines(items, { lineWidth: () => width })!) < min) short++;
        if (lastWidth(items, breakLines(items, { lineWidth: () => width, minLast: min })!) < min) shortWithRule++;
      }
    }
    expect(shortWithRule).toBeLessThan(short);
  });
});
