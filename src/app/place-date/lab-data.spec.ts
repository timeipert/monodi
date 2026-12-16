import type { Source } from '../api.service';
import { parseDate } from './date-parse';
import { FIELDS, buildRows, datePatch, histogram, matchRow, placePatch, storedDate, storedPlace, yearRange } from './lab-data';
import { parsePlace } from './place-parse';
import { areaFromRing } from './geo';

function source(partial: Partial<Source>): Source {
  return { id: partial.quellensigle ?? 'x', quellensigle: 'X', herkunftsregion: '', herkunftsort: '', herkunftsinstitution: '', ordenstradition: '', quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung: '', ...partial };
}

describe('lab-data', () => {
  it('reads place and date from the free text', () => {
    const rows = buildRows([source({ quellensigle: 'A', herkunftsort: 'Limoges', herkunftsregion: 'Aquitanien', datierung: 'Ende 11. Jh.' })]);
    expect(rows[0].place?.label).toBe('Limoges');
    expect(rows[0].placeOrigin).toBe('parsed');
    expect(rows[0].date?.coreFrom).toBe(1076);
    expect(rows[0].dateOrigin).toBe('parsed');
  });

  it('keeps a row without a reading', () => {
    const rows = buildRows([source({ quellensigle: 'B', herkunftsort: 'Atlantis', datierung: 'unbekannt' })]);
    expect(rows[0].place).toBeNull();
    expect(rows[0].placeOrigin).toBe('none');
    expect(rows[0].date).toBeNull();
  });

  it('writes a place to custom fields and reads it back', () => {
    const place = parsePlace('Nordfrankreich')!.place;
    const patch = placePatch(place, 'parser');
    expect(patch['custom.' + FIELDS.geo]).toContain('geo:');
    expect(patch['custom.' + FIELDS.geoKind]).toBe('region');
    const custom: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch)) custom[k.replace('custom.', '')] = v;
    const back = storedPlace(custom)!;
    expect(back.lat).toBeCloseTo(place.lat, 3);
    expect(back.outerKm).toBeCloseTo(place.outerKm, 0);
    expect(back.coreKm).toBeCloseTo(place.coreKm, 0);
    expect(back.kind).toBe('region');
  });

  it('writes a date to custom fields and reads it back', () => {
    const date = parseDate('Ende 12. Jh.')!;
    const patch = datePatch(date, 'hand');
    expect(patch['custom.' + FIELDS.dateOuter]).toBe('1171/1205');
    expect(patch['custom.' + FIELDS.dateCore]).toBe('1176/1200');
    const custom: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch)) custom[k.replace('custom.', '')] = v;
    const back = storedDate(custom, 'Ende 12. Jh.')!;
    expect([back.earliest, back.latest, back.coreFrom, back.coreTo]).toEqual([1171, 1205, 1176, 1200]);
  });

  it('writes an area with its outline and reads it back', () => {
    const ring: [number, number][] = [[44, -1], [44, 1.5], [46, 1.5], [46, -1]];
    const area = areaFromRing(ring, 'Aquitanien', 'high', 'aquitanien');
    const patch = placePatch(area, 'hand');
    expect(patch['custom.' + FIELDS.geoKind]).toBe('area');
    expect(JSON.parse(patch['custom.' + FIELDS.geoShape]).type).toBe('Polygon');
    expect(patch['custom.' + FIELDS.regionId]).toBe('aquitanien');
    const custom = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k.replace('custom.', ''), v]));
    const back = storedPlace(custom)!;
    expect(back.kind).toBe('area');
    expect(back.polygon).toEqual(ring);
    expect(back.regionId).toBe('aquitanien');
    expect(back.coreKm).toBe(0);
  });

  it('keeps an area sharp when filtering', () => {
    const area = areaFromRing([[44, -1], [44, 1.5], [46, 1.5], [46, -1]], 'Aquitanien');
    const row = { place: area, date: null };
    expect(matchRow(row, { circle: { lat: 45, lon: 0, radiusKm: 10 }, window: null, reach: 'core' })).toBe('core');
    expect(matchRow(row, { circle: { lat: 50, lon: 0, radiusKm: 10 }, window: null, reach: 'outer' })).toBe('none');
  });

  it('clears the fields when asked to', () => {
    const patch = placePatch(null, 'hand');
    expect(Object.values(patch).every((v) => v === '')).toBe(true);
    expect(Object.keys(patch).length).toBe(9);
  });

  it('prefers stored values and notices a changed reading', () => {
    const rows = buildRows([source({
      quellensigle: 'C', herkunftsort: 'Metz', datierung: '1250',
      custom: { ...Object.fromEntries(Object.entries(placePatch(parsePlace('Trier')!.place, 'parser')).map(([k, v]) => [k.replace('custom.', ''), v])) },
    })]);
    expect(rows[0].placeOrigin).toBe('stored');
    expect(rows[0].place?.label).toBe('Trier');
    expect(rows[0].placeChanged).toBe(true);
  });

  it('still knows that a stored circle is a rough stand-in for a region', () => {
    const custom = Object.fromEntries(Object.entries(placePatch(parsePlace('Aquitanien')!.place, 'parser')).map(([k, v]) => [k.replace('custom.', ''), v]));
    const rows = buildRows([source({ quellensigle: 'E', herkunftsregion: 'Aquitanien', custom })]);
    expect(rows[0].placeOrigin).toBe('stored');
    expect(rows[0].place?.rough).toBe(true);
    const moved = Object.fromEntries(Object.entries(placePatch({ ...parsePlace('Aquitanien')!.place, lat: 40 }, 'hand')).map(([k, v]) => [k.replace('custom.', ''), v]));
    expect(buildRows([source({ quellensigle: 'F', herkunftsregion: 'Aquitanien', custom: moved })])[0].place?.rough).toBeUndefined();
  });

  it('does not call a hand-set place changed', () => {
    const custom = Object.fromEntries(Object.entries(placePatch(parsePlace('Trier')!.place, 'hand')).map(([k, v]) => [k.replace('custom.', ''), v]));
    const rows = buildRows([source({ quellensigle: 'D', herkunftsort: 'Metz', custom })]);
    expect(rows[0].placeChanged).toBe(false);
  });

  it('filters by circle and by window', () => {
    const rows = buildRows([
      source({ quellensigle: 'A', herkunftsort: 'Limoges', datierung: '1100' }),
      source({ quellensigle: 'B', herkunftsort: 'Köln', datierung: '1300' }),
      source({ quellensigle: 'C', herkunftsort: 'Köln', datierung: '1105' }),
    ]);
    const koeln = { lat: 50.94, lon: 6.96, radiusKm: 50 };
    const names = (f: Parameters<typeof matchRow>[1]) => rows.filter((r) => matchRow(r, f) !== 'none').map((r) => r.sigle);
    expect(names({ circle: koeln, window: null, reach: 'outer' })).toEqual(['B', 'C']);
    expect(names({ circle: null, window: { from: 1050, to: 1150 }, reach: 'outer' })).toEqual(['A', 'C']);
    expect(names({ circle: koeln, window: { from: 1050, to: 1150 }, reach: 'outer' })).toEqual(['C']);
  });

  it('lets the blur count only when asked', () => {
    const row = { place: null, date: parseDate('Ende 12. Jh.')! };
    expect(matchRow(row, { circle: null, window: { from: 1202, to: 1210 }, reach: 'outer' })).toBe('outer');
    expect(matchRow(row, { circle: null, window: { from: 1202, to: 1210 }, reach: 'core' })).toBe('none');
    expect(matchRow(row, { circle: null, window: { from: 1180, to: 1190 }, reach: 'core' })).toBe('core');
  });

  it('draws a histogram where every source weighs 1', () => {
    const dates = [parseDate('1250')!, parseDate('13. Jh.')!];
    const bins = histogram(dates, 1200, 1300, 25);
    expect(bins.reduce((a, b) => a + b, 0)).toBeCloseTo(2, 5);
    expect(bins[2]).toBeGreaterThan(bins[0]);
  });

  it('chooses an axis from the data', () => {
    const r = yearRange([parseDate('1180')!, parseDate('1320')!]);
    expect(r.from).toBeLessThan(1180);
    expect(r.to).toBeGreaterThan(1320);
    expect(r.from % 25).toBe(0);
  });
});
