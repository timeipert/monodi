import { describeSite, placeSites, Site, siteAt, sitesFor, usedSeats } from './sites';

const site = (k: Site['k'], n: string, extra: Partial<Site> = {}): Site => ({ k, n, at: [50, 8], src: 'wikidata', ...extra });
const town = (n: string, at1200: number, at1500: number) => site('town', n, { src: 'buringh', pop: [0, 0, 0, 0, 0, at1200, 0, 0, at1500] });

describe('places on the map', () => {
  const all = [
    site('abbey', 'early', { from: 750 }), site('abbey', 'late', { from: 1300 }), site('abbey', 'gone', { from: 800, to: 1100 }),
    town('small', 4, 20), town('large', 30, 6), site('seat', 'bishop'), site('arch', 'archbishop'),
  ];
  const names = (sites: Site[]) => sites.map((s) => s.n);

  it('takes the chosen groups, archbishops first and towns by size', () => {
    expect(names(sitesFor(all, ['towns', 'seats'], 1500))).toEqual(['archbishop', 'bishop', 'small', 'large']);
    expect(sitesFor(all, [], 1200)).toEqual([]);
  });

  it('takes what existed in the year: towns by the figure of the nearest century, monasteries between their years', () => {
    expect(names(sitesFor(all, ['towns'], 1190))).toEqual(['large']);
    expect(names(sitesFor(all, ['abbeys'], 1000))).toEqual(['early', 'gone']);
    expect(names(sitesFor(all, ['abbeys'], 1300))).toEqual(['early', 'late']);
  });

  it('draws one mark per spot and keeps the covered places with it', () => {
    const x: Record<string, number> = { archbishop: 10, bishop: 14, early: 100 };
    const placed = placeSites([all[6], all[5], all[0]], (s) => ({ x: x[s.n], y: 10 }), 200, 100);
    expect(placed.map((p) => [p.site.n, names(p.more)])).toEqual([['archbishop', ['bishop']], ['early', []]]);
    expect(siteAt(placed, 103, 12)?.site.n).toBe('early');
    expect(siteAt(placed, 60, 10)).toBeNull();
  });

  it('counts a seat as used when a source is from there', () => {
    const near = site('seat', 'near', { at: [50.05, 8] });
    const far = site('arch', 'far', { at: [52, 8] });
    const used = usedSeats([near, far, site('abbey', 'abbey', { at: [50, 8] })], [{ lat: 50, lon: 8 }]);
    expect(names([...used])).toEqual(['near']);
  });

  it('always says where a place is from and how far to trust it', () => {
    expect(describeSite(site('arch', 'Prague', { atlas: 1 }), 810).title).toBe('Prague: archbishop\u2019s seat (atlas of 1200\u20131500)');
    expect(describeSite(site('seat', 'Mantova', { atlas: 1, src: 'wikidata-name' }), 1200).source)
      .toBe('Bishopric: Stanford atlas. Position: Wikidata, found by name, not checked');
    expect(describeSite(site('abbey', 'Cluny', { from: 910, to: 1790 }), 1200)).toEqual({ title: 'Cluny: monastery, from 910 to 1790', source: 'Source: Wikidata, not checked' });
    expect(describeSite({ ...town('Mainz', 9, 6), imputed: [1500] }, 1500).title).toBe('Mainz: town, about 6,000 inhabitants around 1500 (imputed estimate)');
  });
});
