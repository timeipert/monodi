import { entitiesUrl, idsFromSearch, keepWikidata, placesFromEntities, searchUrl, searchWikidataPlaces, wikidataId, wikidataQuery, wikidataUri } from './wikidata';
import type { FuzzyPlace } from './geo';

const entity = (label: string, lat: number | null, sitelinks: number) => ({
  labels: { en: { value: label } },
  descriptions: { en: { value: 'a place' } },
  claims: lat === null ? {} : { P625: [{ mainsnak: { datavalue: { value: { latitude: lat, longitude: 7, globe: 'http://www.wikidata.org/entity/Q2' } } } }] },
  sitelinks: Object.fromEntries(Array.from({ length: sitelinks }, (_, i) => ['w' + i, {}])),
});

describe('wikidata look-up', () => {
  it('builds addresses that a browser may read', () => {
    expect(searchUrl('Bern')).toContain('action=wbsearchentities');
    expect(searchUrl('Bern')).toContain('origin=*');
    expect(entitiesUrl(['Q70', 'Q1'])).toContain('ids=Q70%7CQ1');
  });

  it('keeps the places with coordinates, the best known first', () => {
    const got = placesFromEntities({ entities: { Q1: entity('Small Bern', 50, 2), Q2: entity('A person', null, 90), Q70: entity('Bern', 46.9, 30) } });
    expect(got.map((p) => p.id)).toEqual(['Q70', 'Q1']);
    expect(got[0].lat).toBe(46.9);
  });

  it('asks in English when the German search finds nothing', async () => {
    const asked: string[] = [];
    const got = await searchWikidataPlaces('Lewes', async (url) => {
      asked.push(url);
      if (url.includes('wbsearchentities')) return { search: url.includes('language=en') ? [{ id: 'Q5' }] : [] };
      return { entities: { Q5: entity('Lewes', 50.9, 1) } };
    });
    expect(got.map((p) => p.label)).toEqual(['Lewes']);
    expect(asked.length).toBe(3);
  });

  it('reads ids only from a well-formed answer', () => {
    expect(idsFromSearch({})).toEqual([]);
    expect(idsFromSearch({ search: [{ id: 'Q1' }, { id: 'P2' }] })).toEqual(['Q1']);
  });

  it('searches for the name without hedges and brackets', () => {
    expect(wikidataQuery('möglicherweise Borgosesia')).toBe('Borgosesia');
    expect(wikidataQuery('Stuben (Mosel), Quellen deutscher Herkunft')).toBe('Stuben');
    expect(wikidataQuery('Innichen (San Candido) / Schäftlarn?')).toBe('Innichen');
    expect(wikidataQuery('')).toBe('');
  });
});

describe('wikidata URI', () => {
  it('is written in the Linked Data form and read back', () => {
    expect(wikidataUri('Q70')).toBe('http://www.wikidata.org/entity/Q70');
    expect(wikidataId('http://www.wikidata.org/entity/Q70')).toBe('Q70');
    expect(wikidataId('https://www.wikidata.org/wiki/Q70')).toBe('Q70');
    expect(wikidataId('Q70')).toBe('Q70');
    expect(wikidataId('https://example.org/Q70')).toBe('');
    expect(wikidataId(undefined)).toBe('');
  });

  it('stays with a place that is moved a little and leaves one that is moved away', () => {
    const bern: FuzzyPlace = { lat: 46.95, lon: 7.45, coreKm: 0, outerKm: 6, kind: 'point', certainty: 'high', label: 'Bern', wikidata: 'Q70' };
    const near = keepWikidata(bern, { ...bern, lat: 46.99 });
    expect(near.wikidata).toBe('Q70');
    // small steps add up: the distance counts from where the item was attached
    const far = keepWikidata(near, { ...near, lat: 47.07 });
    expect(far.wikidata).toBeUndefined();
    // another item is another place, wherever it is
    expect(keepWikidata(bern, { ...bern, lat: 50, wikidata: 'Q1' }).wikidata).toBe('Q1');
  });
});
