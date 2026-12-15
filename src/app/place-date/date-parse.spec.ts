import { fromEdtf, overlapWithWindow, parseDate, parseDates, romanToInt, toEdtf, coreToEdtf, toTei } from './date-parse';

/** Core span and outer limits of a statement, as `[coreFrom, coreTo, earliest, latest]`. */
function span(text: string): (number | null)[] | null {
  const d = parseDate(text);
  return d ? [d.coreFrom, d.coreTo, d.earliest, d.latest] : null;
}

describe('date-parse', () => {
  it('reads Roman numerals of centuries', () => {
    expect(romanToInt('XIII')).toBe(13);
    expect(romanToInt('xii')).toBe(12);
    expect(romanToInt('abc')).toBeNull();
  });

  it('reads a single year and a circa year', () => {
    expect(span('1250')).toEqual([1250, 1250, 1250, 1250]);
    expect(span('ca. 1250')).toEqual([1250, 1250, 1240, 1260]);
    expect(span('um 1300')).toEqual([1300, 1300, 1290, 1310]);
    expect(parseDate('1250?')?.circa).toBe(true);
  });

  it('reads year ranges, also the short forms', () => {
    expect(span('1250-1275')).toEqual([1250, 1275, 1250, 1275]);
    expect(span('1250–75')).toEqual([1250, 1275, 1250, 1275]);
    expect(span('1280/90')).toEqual([1280, 1290, 1280, 1290]);
    expect(span('zwischen 1250 und 1275')).toEqual([1250, 1275, 1250, 1275]);
    expect(span('between 1250 and 1275')).toEqual([1250, 1275, 1250, 1275]);
  });

  it('reads open ends', () => {
    expect(span('vor 1350')?.[3]).toBe(1350);
    expect(span('vor 1350')?.[2]).toBeNull();
    expect(span('nach 1200')?.[2]).toBe(1200);
    expect(span('nach 1200')?.[3]).toBeNull();
    expect(span('post 1214')?.[2]).toBe(1214);
    expect(parseDate('terminus ante quem 1300')?.precision).toBe('open');
  });

  it('reads decades', () => {
    expect(span('1250er Jahre')).toEqual([1250, 1259, 1250, 1259]);
    expect(span("1340s")).toEqual([1340, 1349, 1340, 1349]);
  });

  it('reads centuries in German, English, French and Latin style', () => {
    expect(span('13. Jh.')).toEqual([1201, 1300, 1201, 1300]);
    expect(span('13. Jahrhundert')).toEqual([1201, 1300, 1201, 1300]);
    expect(span('13th century')).toEqual([1201, 1300, 1201, 1300]);
    expect(span('s. XIII')).toEqual([1201, 1300, 1201, 1300]);
    expect(span('saec. XII')).toEqual([1101, 1200, 1101, 1200]);
    expect(span('XIIIe siècle')).toEqual([1201, 1300, 1201, 1300]);
  });

  it('reads the part of a century', () => {
    expect(parseDate('Ende 12. Jh.')?.coreFrom).toBe(1176);
    expect(parseDate('Ende 12. Jh.')?.coreTo).toBe(1200);
    expect(parseDate('Anfang des 14. Jahrhunderts')?.coreTo).toBe(1325);
    expect(parseDate('Mitte 13. Jh.')?.coreFrom).toBe(1240);
    expect(parseDate('1. Hälfte 14. Jh.')?.coreTo).toBe(1350);
    expect(parseDate('2. Hälfte 12. Jh.')?.coreFrom).toBe(1151);
    expect(parseDate('late 13th century')?.coreFrom).toBe(1276);
    expect(parseDate('s. XIII ex.')?.coreFrom).toBe(1276);
    expect(parseDate('s. XIII in.')?.coreTo).toBe(1225);
    expect(parseDate('s. XIII med.')?.coreFrom).toBe(1240);
    expect(parseDate('letztes Drittel 13. Jh.')?.coreFrom).toBe(1268);
    expect(parseDate('3. Viertel 14. Jh.')?.coreFrom).toBe(1351);
  });

  it('does not let the outer limits leave the century by more than the blur', () => {
    const d = parseDate('Ende 12. Jh.')!;
    expect(d.earliest).toBe(1171);
    expect(d.latest).toBe(1205);
  });

  it('reads two centuries and the turn of a century', () => {
    expect(span('12./13. Jh.')).toEqual([1176, 1224, 1101, 1300]);
    expect(parseDate('XII/XIII')?.rule).toBe('two-centuries'); // two Roman numerals of centuries are clear without a word
    expect(parseDate('2/3')).toBeNull();
    expect(parseDate('s. XII/XIII')?.rule).toBe('two-centuries');
    expect(parseDate('Wende vom 12. zum 13. Jh.')?.rule).toBe('turn-of-century');
  });

  it('reads full dates', () => {
    expect(span('12.03.1250')).toEqual([1250, 1250, 1250, 1250]);
    expect(parseDate('1250-03-12')?.precision).toBe('day');
    expect(parseDate('12 March 1250')?.precision).toBe('day');
    expect(parseDate('März 1250')?.precision).toBe('month');
  });

  it('gives null where there is no date', () => {
    expect(parseDate('')).toBeNull();
    expect(parseDate('unbekannt')).toBeNull();
    expect(parseDate('Cod. 123')).toBeNull();
  });

  it('splits several statements', () => {
    const all = parseDates('13. Jh.; Nachtrag 14. Jh.');
    expect(all.length).toBe(2);
    expect(all[1].coreFrom).toBe(1301);
  });

  it('writes and reads EDTF', () => {
    const d = parseDate('Ende 12. Jh.')!;
    expect(toEdtf(d)).toBe('1171/1205');
    expect(coreToEdtf(d)).toBe('1176/1200');
    expect(fromEdtf('1171/1205', '1176/1200')).toEqual({ earliest: 1171, latest: 1205, coreFrom: 1176, coreTo: 1200 });
    expect(toEdtf(parseDate('vor 1350')!)).toBe('../1350');
    expect(fromEdtf('../1350')?.earliest).toBeNull();
    expect(toEdtf(parseDate('1250')!)).toBe('1250');
    expect(fromEdtf('not a date')).toBeNull();
  });

  it('writes a TEI origDate with limits and certainty', () => {
    expect(toTei(parseDate('Ende 12. Jh.')!)).toBe('<origDate notBefore="1171" notAfter="1205" cert="medium">Ende 12. Jh.</origDate>');
    expect(toTei(parseDate('1250')!)).toContain('when="1250"');
  });

  it('tells where a date touches a window', () => {
    const d = parseDate('Ende 12. Jh.')!;
    expect(overlapWithWindow(d, 1180, 1190)).toBe('core');
    expect(overlapWithWindow(d, 1202, 1210)).toBe('outer');
    expect(overlapWithWindow(d, 1300, 1400)).toBe('none');
  });
});
