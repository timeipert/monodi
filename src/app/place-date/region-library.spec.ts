import { chooseRegion, expandAtlasAliases, expandTerritoryAliases, libraryFromGeoJson, libraryIndex, libraryToGeoJson, regionId, removeRegion, upsertRegion, RegionDef } from './region-library';
import { parsePlace } from './place-parse';
import { buildRows } from './lab-data';
import type { Source } from '../api.service';

const ring: [number, number][] = [[43.5, -1.5], [43.5, 1.5], [46, 1.5], [46, -1.5]];
const def = (name: string, extra: Partial<RegionDef> = {}): RegionDef => ({ id: regionId(name, extra.from, extra.to), name, aliases: [], polygon: ring, ...extra });

describe('region-library', () => {
  it('makes ids from the name and the years', () => {
    expect(regionId('Aquitanien')).toBe('aquitanien');
    expect(regionId('Aquitanien', 1000, 1200)).toBe('aquitanien-1000-1200');
    expect(regionId('Île-de-France')).toBe('ile-de-france');
  });

  it('adds, replaces and removes entries', () => {
    let lib = upsertRegion([], def('A'));
    lib = upsertRegion(lib, def('B'));
    lib = upsertRegion(lib, { ...def('A'), note: 'changed' });
    expect(lib.length).toBe(2);
    expect(lib[0].note).toBe('changed');
    expect(removeRegion(lib, 'a').map((d) => d.id)).toEqual(['b']);
  });

  it('chooses the entry that holds in the year of the source', () => {
    const early = def('Aquitanien', { from: 900, to: 1150 });
    const late = def('Aquitanien', { from: 1151, to: 1453 });
    const open = def('Aquitanien');
    expect(chooseRegion([early, late, open], 1000)).toBe(early);
    expect(chooseRegion([early, late, open], 1300)).toBe(late);
    expect(chooseRegion([early, late, open], 1600)).toBe(open);
    expect(chooseRegion([early, late, open])).toBe(open);
    // no year: the entry that holds the longest (late: 303 years, early: 251 years)
    expect(chooseRegion([early, late])).toBe(late);
    expect(chooseRegion([])).toBeUndefined();
    // no entry without years and none holds: the closest in time, within 150 years
    expect(chooseRegion([early, late], 800)).toBe(early);
    expect(chooseRegion([early, late], 1550)).toBe(late);
    expect(chooseRegion([early, late], 1155)).toBe(late);
    // a source far from every entry gets none: it falls back to the built-in names
    expect(chooseRegion([early, late], 600)).toBeUndefined();
    expect(chooseRegion([early, late], 1850)).toBeUndefined();
  });

  it('round-trips through GeoJSON', () => {
    const lib = [def('Aquitanien', { aliases: ['Aquitaine'], from: 900, to: 1150, note: 'drawn', source: 'by hand' })];
    const back = libraryFromGeoJson(libraryToGeoJson(lib));
    expect(back.skipped).toBe(0);
    expect(back.regions[0].name).toBe('Aquitanien');
    expect(back.regions[0].aliases).toEqual(['Aquitaine']);
    expect(back.regions[0].from).toBe(900);
    expect(back.regions[0].polygon).toEqual(ring);
  });

  it('skips features without a name or an outline', () => {
    const text = JSON.stringify({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { name: 'Gut' }, geometry: { type: 'Polygon', coordinates: [[[0, 40], [2, 40], [2, 42], [0, 42], [0, 40]]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 40], [2, 40], [2, 42], [0, 40]]] } },
      { type: 'Feature', properties: { name: 'Punkt' }, geometry: { type: 'Point', coordinates: [1, 1] } },
    ] });
    const r = libraryFromGeoJson(text);
    expect(r.regions.map((d) => d.name)).toEqual(['Gut']);
    expect(r.skipped).toBe(2);
  });

  it('reads a single geometry with the fallback name', () => {
    const r = libraryFromGeoJson(JSON.stringify({ type: 'Polygon', coordinates: [[[0, 40], [2, 40], [2, 42], [0, 42], [0, 40]]] }), 'Einzeln');
    expect(r.regions[0].name).toBe('Einzeln');
  });

  it('builds the index once per library array', () => {
    const lib = [def('Septimanien')];
    expect(libraryIndex(lib)).toBe(libraryIndex(lib));
    expect(libraryIndex([...lib])).not.toBe(libraryIndex(lib));
  });

  it('indexes names and aliases without diacritics', () => {
    const idx = libraryIndex([def('Septimanien', { aliases: ['Gothien'] })]);
    expect(idx.has('septimanien')).toBe(true);
    expect(idx.has('gothien')).toBe(true);
  });
});

describe('territory pack', () => {
  const t = (name: string, aliases: string[], from: number, to: number): RegionDef => expandTerritoryAliases({ id: name + from, name, aliases, polygon: ring, from, to });

  it('adds the bare region name, with the gazetteer names of the region', () => {
    const d = t('Duchy of Aquitaine', ['Herzogtum Aquitanien', 'Duché d\'Aquitaine'], 1137, 1214);
    expect(d.aliases).toContain('aquitaine');
    expect(d.aliases).toContain('aquitanien');
    expect(d.aliases).toContain('aquitania');
    const p = parsePlace('Aquitanien', { library: [d], year: 1180 })!;
    expect(p.rule).toBe('library-region');
    expect(p.place.regionId).toBe('Duchy of Aquitaine1137');
    expect(p.place.certainty).toBe('high');
    // a source of 1700 falls back to the built-in rough circle
    expect(parsePlace('Aquitanien', { library: [d], year: 1700 })!.place.rough).toBe(true);
  });

  it('keeps the bare names of cities and countries out', () => {
    expect(t('County of Toulouse', ['Grafschaft Toulouse'], 1000, 1271).aliases).not.toContain('toulouse');
    expect(t('Kingdom of France', ['Königreich Frankreich'], 987, 1300).aliases).not.toContain('frankreich');
    expect(parsePlace('Toulouse', { library: [t('County of Toulouse', [], 1000, 1271)], year: 1100 })!.place.kind).toBe('point');
    expect(parsePlace('Frankreich', { library: [t('Kingdom of France', ['Königreich Frankreich'], 987, 1300)], year: 1100 })!.place.rough).toBe(true);
  });

  it('still reads the full names', () => {
    const d = t('County of Toulouse', ['Grafschaft Toulouse', 'Comté de Toulouse'], 1000, 1271);
    expect(parsePlace('Grafschaft Toulouse', { library: [d], year: 1100 })!.place.kind).toBe('area');
    expect(parsePlace('comte de Toulouse', { library: [d], year: 1100 })!.place.kind).toBe('area');
  });

  it('strips type words in several languages', () => {
    expect(t('Duchy of Swabia', ['Herzogtum Schwaben'], 922, 1268).aliases).toContain('schwaben');
    expect(t('Margraviate of Brandenburg', ['Markgrafschaft Brandenburg'], 1157, 1356).aliases).toContain('brandenburg');
  });
});

describe('shipped atlas packs', () => {
  it('adds words for diocese and the names of the gazetteer to bare place names', () => {
    const d = expandAtlasAliases({ id: 'x', name: 'Diocese of Liège', aliases: ['Liège'], polygon: ring }, 'diocese');
    expect(d.aliases).toContain('Bistum Liège');
    expect(d.aliases).toContain('Bistum luttich');
    expect(d.aliases).toContain('Diocese of leodium');
    expect(d.aliases).not.toContain('Liège');
    expect(parsePlace('Bistum Lüttich', { library: [{ ...d, pack: 'p' }] })!.place.certainty).toBe('medium');
    expect(parsePlace('Bistum Lüttich', { library: [d] })!.place.certainty).toBe('high');
    const p = expandAtlasAliases({ id: 'y', name: 'Province of Cologne', aliases: ['Cologne'], polygon: ring }, 'province');
    expect(p.aliases).toContain('Kirchenprovinz koln');
    expect(parsePlace('Kirchenprovinz Köln', { library: [p] })!.place.kind).toBe('area');
    expect(parsePlace('Bistum Lüttich', { library: [d], year: 1300 })!.place.kind).toBe('area');
    expect(parsePlace('Lüttich', { library: [d] })!.place.kind).toBe('point');
  });

  it('read as regions that never answer to a bare place name', () => {
    const text = JSON.stringify({ type: 'FeatureCollection', features: [{
      type: 'Feature',
      properties: { id: 'stanford:D543:1350', name: 'Diocese of Utrecht', aliases: ['Diocese of Utrecht', 'Bistum Utrecht', 'diocèse de Utrecht'], from: 1300, to: 1399, note: 'x', source: 'Stanford' },
      geometry: { type: 'Polygon', coordinates: [[[4.5, 51.8], [6.5, 51.8], [6.5, 53.2], [4.5, 53.2], [4.5, 51.8]]] },
    }] });
    const lib = libraryFromGeoJson(text).regions;
    expect(lib[0].from).toBe(1300);
    expect(parsePlace('Bistum Utrecht', { library: lib, year: 1350 })!.place.kind).toBe('area');
    expect(parsePlace('diocèse de Utrecht', { library: lib })!.rule).toBe('library-region');
    expect(parsePlace('Utrecht', { library: lib })!.place.kind).toBe('point');
  });
});

describe('place-parse with a library', () => {
  const lib = [def('Aquitanien', { aliases: ['Aquitaine'] }), def('Gascogne')];

  it('resolves a region name to the sharp outline instead of the rough circle', () => {
    const p = parsePlace('Aquitanien', { library: lib })!;
    expect(p.rule).toBe('library-region');
    expect(p.place.kind).toBe('area');
    expect(p.place.polygon).toEqual(ring);
    expect(p.place.certainty).toBe('high');
    expect(p.place.regionId).toBe('aquitanien');
  });

  it('finds regions that the built-in gazetteer does not know', () => {
    expect(parsePlace('Gascogne', { library: lib })!.place.kind).toBe('area');
    expect(parsePlace('Gascogne')).toBeNull();
  });

  it('marks the rough circle of the built-in gazetteer', () => {
    const p = parsePlace('Aquitanien')!;
    expect(p.place.kind).toBe('region');
    expect(p.place.rough).toBe(true);
    expect(parsePlace('Nordfrankreich')!.place.rough).toBe(true);
    expect(parsePlace('Limoges')!.place.rough).toBeUndefined();
  });

  it('lets a city beat the area that holds it', () => {
    const p = parsePlace('Aquitanien, Limoges', { library: lib })!;
    expect(p.place.kind).toBe('point');
    expect(p.place.label).toBe('Limoges');
  });

  it('takes the outline that holds in the year of the source', () => {
    const early = def('Aquitanien', { from: 900, to: 1150, polygon: [[44, 0], [44, 1], [45, 1]] });
    const late = def('Aquitanien', { from: 1151, to: 1453 });
    expect(parsePlace('Aquitanien', { library: [early, late], year: 1000 })!.place.polygon!.length).toBe(3);
    expect(parsePlace('Aquitanien', { library: [early, late], year: 1300 })!.place.polygon!.length).toBe(4);
  });

  it('is used by the rows of the lab, with the year of the date', () => {
    const early = def('Aquitanien', { from: 900, to: 1150, polygon: [[44, 0], [44, 1], [45, 1]] });
    const late = def('Aquitanien', { from: 1151, to: 1453 });
    const src = (datierung: string): Source => ({ id: 'x', quellensigle: 'X', herkunftsregion: 'Aquitanien', herkunftsort: '', herkunftsinstitution: '', ordenstradition: '', quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung });
    expect(buildRows([src('um 1050')], [early, late])[0].place?.polygon?.length).toBe(3);
    expect(buildRows([src('um 1300')], [early, late])[0].place?.polygon?.length).toBe(4);
    expect(buildRows([src('um 1300')])[0].place?.kind).toBe('region');
  });
});
