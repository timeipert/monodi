import type { Source } from '../api.service';
import { dateMatcher, dateText, placeMatcher, placeText, readingOf, searchMatcher } from './list-reading';

const src = (quellensigle: string, herkunftsort: string, datierung: string, custom?: Record<string, string>): Source =>
  ({ quellensigle, herkunftsort, datierung, custom } as unknown as Source);

describe('list reading', () => {
  const metz = readingOf(src('A', 'Metz', 's. XII ex.'));
  const trier = readingOf(src('B', 'Trier', '1250-75'));
  const north = readingOf(src('C', 'Nordfrankreich', 'ca. 1200'));
  const none = readingOf(src('D', '', ''));

  it('gives a column text for the place and the date', () => {
    expect(placeText(metz)).toBe('Metz');
    expect(dateText(trier)).toBe('1250–1275');
    expect(placeText(none)).toBe('');
    expect(dateText(none)).toBe('');
  });

  it('prefers the stored value to the parser', () => {
    const r = readingOf(src('E', 'Metz', '1200', { herkunft_geo: 'geo:47.423,9.377;u=6000', herkunft_geo_label: 'St. Gallen' }));
    expect(placeText(r)).toBe('St. Gallen');
  });

  it('filters the places by the place that is typed, around it', () => {
    const m = placeMatcher('Metz')!;
    expect(m(metz)).toBeTrue();
    expect(m(trier)).toBeFalse();
    expect(m(none)).toBeFalse();
    expect(placeMatcher('Xyzzy')).toBeNull();
  });

  it('filters the dates by the dates that are typed, with the outer limits', () => {
    const m = dateMatcher('1260')!;
    expect(m(trier)).toBeTrue();
    expect(m(metz)).toBeFalse();
    expect(dateMatcher('1190')!(north)).toBeTrue();
    expect(dateMatcher('Metz')).toBeNull();
  });

  it('searches by words, by a year and by a phrase that is a place or a century', () => {
    const rowText = (r: string) => r.toLowerCase();
    expect(searchMatcher('metz')(metz, rowText('A Metz s. XII ex.'))).toBeTrue();
    expect(searchMatcher('1255')(trier, rowText('B Trier 1250-75'))).toBeTrue();
    expect(searchMatcher('1255')(metz, rowText('A Metz s. XII ex.'))).toBeFalse();
    expect(searchMatcher('12. Jh.')(metz, rowText('A Metz s. XII ex.'))).toBeTrue();
    expect(searchMatcher('Trier 1900')(trier, rowText('B Trier 1250-75'))).toBeFalse();
  });
});
