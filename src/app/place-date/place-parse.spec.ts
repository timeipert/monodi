import { areaFromRing, circlePolygon, distanceToPolygonKm, pointInPolygon, polygonAreaKm2, polygonCentroid, polygonFromGeoJson, polygonToGeoJson, distanceKm, enclosingCircle, fitView, membership, overlapWithCircle, parseCoordinates, parseGeoUri, project, toGeoUri, unproject } from './geo';
import { GAZETTEER, norm } from './gazetteer';
import { parsePlace } from './place-parse';

describe('geo', () => {
  it('measures distances', () => {
    expect(Math.round(distanceKm(48.857, 2.352, 51.507, -0.128))).toBe(343); // Paris – London
    expect(distanceKm(47, 9, 47, 9)).toBe(0);
  });

  it('writes and reads Geo URIs', () => {
    expect(toGeoUri(47.423, 9.377, 6)).toBe('geo:47.423,9.377;u=6000');
    expect(toGeoUri(47.5, 9, 0)).toBe('geo:47.5,9');
    expect(parseGeoUri('geo:47.423,9.377;u=6000')).toEqual({ lat: 47.423, lon: 9.377, uncertaintyKm: 6 });
    expect(parseGeoUri('geo:200,9')).toBeNull();
    expect(parseGeoUri('x')).toBeNull();
  });

  it('reads coordinates in several forms', () => {
    expect(parseCoordinates('47.4235, 9.3748')).toEqual({ lat: 47.4235, lon: 9.3748 });
    const dms = parseCoordinates('47°25′24″N 9°22′29″E')!;
    expect(dms.lat).toBeCloseTo(47.4233, 3);
    expect(dms.lon).toBeCloseTo(9.3747, 3);
    expect(parseCoordinates('41.9 S, 12.5 W')).toEqual({ lat: -41.9, lon: -12.5 });
    expect(parseCoordinates('Limoges')).toBeNull();
  });

  it('fades from core to outer radius', () => {
    const p = { lat: 48, lon: 8, coreKm: 50, outerKm: 150 };
    expect(membership(p, 48, 8)).toBe(1);
    expect(membership(p, 60, 8)).toBe(0);
    const mid = membership(p, 48 + 100 / 111.2, 8);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });

  it('tells how a place touches a filter circle', () => {
    const p = { lat: 48, lon: 8, coreKm: 20, outerKm: 80 };
    expect(overlapWithCircle(p, { lat: 48, lon: 8.1, radiusKm: 30 })).toBe('core');
    expect(overlapWithCircle(p, { lat: 48 + 90 / 111.2, lon: 8, radiusKm: 30 })).toBe('outer');
    expect(overlapWithCircle(p, { lat: 55, lon: 8, radiusKm: 30 })).toBe('none');
  });

  it('projects and unprojects', () => {
    const v = fitView([{ lat: 45, lon: 0 }, { lat: 55, lon: 20 }], 800, 500);
    const px = project(v, 50, 10);
    const back = unproject(v, px.x, px.y);
    expect(back.lat).toBeCloseTo(50, 5);
    expect(back.lon).toBeCloseTo(10, 5);
  });

  it('finds the circle around points', () => {
    const c = enclosingCircle([{ lat: 49.119, lon: 6.176 }, { lat: 49.75, lon: 6.637 }]);
    expect(c.radiusKm).toBeGreaterThan(30);
    expect(c.radiusKm).toBeLessThan(50);
  });
});

describe('geo polygons', () => {
  // a square of about 156 km by 111 km around 45.5 N, 5 E
  const square: [number, number][] = [[45, 4], [45, 6], [46, 6], [46, 4]];

  it('tells inside from outside', () => {
    expect(pointInPolygon(square, 45.5, 5)).toBe(true);
    expect(pointInPolygon(square, 47, 5)).toBe(false);
    expect(pointInPolygon(square, 45.5, 7)).toBe(false);
  });

  it('finds the centroid and the area', () => {
    const c = polygonCentroid(square);
    expect(c.lat).toBeCloseTo(45.5, 1);
    expect(c.lon).toBeCloseTo(5, 2);
    const km2 = polygonAreaKm2(square);
    expect(km2 > 16500 && km2 < 18500).toBe(true);
  });

  it('measures the distance to the edge', () => {
    expect(distanceToPolygonKm(square, 45.5, 5)).toBe(0);
    const d = distanceToPolygonKm(square, 46.5, 5);
    expect(d > 50 && d < 60).toBe(true);
  });

  it('makes a ring from a circle', () => {
    const ring = circlePolygon(48, 8, 100, 24);
    expect(ring.length).toBe(24);
    expect(Math.round(distanceKm(48, 8, ring[5][0], ring[5][1]))).toBe(100);
    expect(pointInPolygon(ring, 48, 8)).toBe(true);
  });

  it('makes an area place with a centroid and an enclosing radius', () => {
    const a = areaFromRing(square, 'Quadrat');
    expect(a.kind).toBe('area');
    expect(a.coreKm).toBe(0);
    expect(a.outerKm > 50 && a.outerKm < 100).toBe(true);
    expect(membership(a, 45.5, 5)).toBe(1);
    expect(membership(a, 47, 5)).toBe(0);
  });

  it('has a sharp edge against a filter circle', () => {
    const a = areaFromRing(square, 'Quadrat');
    expect(overlapWithCircle(a, { lat: 45.5, lon: 5, radiusKm: 5 })).toBe('core');
    expect(overlapWithCircle(a, { lat: 46.2, lon: 5, radiusKm: 30 })).toBe('core');
    expect(overlapWithCircle(a, { lat: 47.5, lon: 5, radiusKm: 30 })).toBe('none');
  });

  it('writes and reads GeoJSON', () => {
    const text = polygonToGeoJson(square);
    expect(JSON.parse(text).type).toBe('Polygon');
    expect(JSON.parse(text).coordinates[0].length).toBe(5);
    expect(polygonFromGeoJson(text)).toEqual(square);
  });

  it('reads the largest part of a MultiPolygon and the geometry of a Feature', () => {
    const small = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];
    const big = [[[10, 40], [14, 40], [14, 44], [10, 44], [10, 40]]];
    const multi = { type: 'MultiPolygon', coordinates: [small, big] };
    expect(polygonFromGeoJson(multi)?.[0]).toEqual([40, 10]);
    expect(polygonFromGeoJson({ type: 'Feature', properties: {}, geometry: multi })?.length).toBe(4);
    expect(polygonFromGeoJson({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: big } }] })?.length).toBe(4);
  });

  it('refuses what is not an outline', () => {
    expect(polygonFromGeoJson('nonsense')).toBeNull();
    expect(polygonFromGeoJson({ type: 'Point', coordinates: [1, 2] })).toBeNull();
    expect(polygonFromGeoJson({ type: 'Polygon', coordinates: [[[0, 0], [1, 1]]] })).toBeNull();
    expect(polygonFromGeoJson({ type: 'Polygon', coordinates: [[[0, 0], [1, 1], [200, 5]]] })).toBeNull();
  });
});

describe('gazetteer', () => {
  it('has unique ids and plausible coordinates', () => {
    const ids = new Set<string>();
    for (const e of GAZETTEER) {
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
      expect(e.lat > 34 && e.lat < 66).toBe(true);
      expect(e.lon > -12 && e.lon < 36).toBe(true); // Europe with Cyprus
    }
  });

  it('keeps its aliases normalised', () => {
    for (const e of GAZETTEER) for (const a of e.aliases) expect(a).toBe(norm(a));
  });
});

describe('place-parse', () => {
  const name = (t: string) => parsePlace(t)?.place.label;

  it('reads city names in several languages', () => {
    expect(name('Mainz')).toBe('Mainz');
    expect(name('Moguntia')).toBe('Mainz');
    expect(name('Köln')).toBe('Köln');
    expect(name('Colonia Agrippina')).toBe('Köln');
    expect(name('Sangallum')).toBe('St. Gallen');
    expect(name('St. Gallen')).toBe('St. Gallen');
    expect(name('Sarum')).toBe('Salisbury');
    expect(name('Liège')).toBe('Lüttich');
  });

  it('reads monasteries as their town', () => {
    expect(name('Saint-Martial')).toBe('Limoges');
    expect(name('Limoges (Saint-Martial)')).toBe('Limoges');
    expect(name('St. Emmeram')).toBe('Regensburg');
  });

  it('gives a city a point with a small radius', () => {
    const p = parsePlace('Limoges')!;
    expect(p.rule).toBe('city');
    expect(p.place.kind).toBe('point');
    expect(p.place.certainty).toBe('high');
    expect(p.place.lat).toBeCloseTo(45.833, 2);
  });

  it('lowers the certainty after a hedge', () => {
    expect(parsePlace('wohl Reichenau')!.place.certainty).toBe('medium');
    expect(parsePlace('Reichenau?')!.place.certainty).toBe('medium');
    expect(parsePlace('vermutlich Trier (?)')!.place.certainty).toBe('medium');
  });

  it('reads a region and a compass region', () => {
    const r = parsePlace('Frankreich')!;
    expect(r.place.kind).toBe('region');
    const n = parsePlace('Nordfrankreich')!;
    expect(n.rule).toBe('compass-region');
    expect(n.place.lat).toBeGreaterThan(r.place.lat);
    expect(n.place.outerKm).toBeLessThan(r.place.outerKm);
    const s = parsePlace('southern Germany')!;
    expect(s.rule).toBe('compass-region');
    expect(s.place.lat).toBeLessThan(51);
    expect(parsePlace('Süddeutschland')!.place.lat).toBeLessThan(51);
    expect(parsePlace('Lothringen')!.rule).toBe('region');
  });

  it('lets a city beat the region that surrounds it', () => {
    const p = parsePlace('Burgund, Cluny')!;
    expect(p.place.label).toBe('Cluny');
    expect(p.place.kind).toBe('point');
  });

  it('turns alternatives into a circle that holds both', () => {
    const p = parsePlace('Metz oder Trier')!;
    expect(p.rule).toBe('alternatives');
    expect(p.place.certainty).toBe('low');
    expect(distanceKm(p.place.lat, p.place.lon, 49.119, 6.176)).toBeLessThan(p.place.outerKm);
    expect(distanceKm(p.place.lat, p.place.lon, 49.75, 6.637)).toBeLessThan(p.place.outerKm);
  });

  it('reads "near"', () => {
    const p = parsePlace('bei Salzburg')!;
    expect(p.rule).toBe('near-city');
    expect(p.place.kind).toBe('region');
    expect(p.place.outerKm).toBe(40);
  });

  it('reads coordinates first', () => {
    const p = parsePlace('47.42, 9.37')!;
    expect(p.rule).toBe('coordinates');
    expect(p.place.lat).toBe(47.42);
  });

  it('gives null for unknown places and empty text', () => {
    expect(parsePlace('')).toBeNull();
    expect(parsePlace('Atlantis')).toBeNull();
  });
});

describe('saint names', () => {
  const label = (t: string) => parsePlace(t)?.place.label;
  it('reads St., Sankt, S. and Saint as one word', () => {
    for (const t of ['St. Lambrecht', 'Sankt Lambrecht', 'S. Lambrecht', 'St Lambrecht', 'Stift St. Lambrecht']) {
      expect(label(t)).toBe('St. Lambrecht');
    }
    expect(label('Saint-Gall')).toBe('St. Gallen');
    expect(label('S. Gallen')).toBe('St. Gallen');
    expect(label('Sankt Florian')).toBe('St. Florian');
  });
  it('knows more places that are named after a saint', () => {
    expect(label('St. Paul im Lavanttal')).toBe('St. Paul im Lavanttal');
    expect(label('Sint-Truiden')).toBe('Sint-Truiden');
    expect(label('San Gimignano')).toBe('San Gimignano');
  });
  it('keeps the circle of a named place small', () => {
    expect(parsePlace('St. Lambrecht')?.place.kind).toBe('point');
  });
});

describe('places taken from Wikidata', () => {
  it('reads places of the source list that the hand-written list lacks', () => {
    for (const [text, label] of [['Meißen', 'Meißen'], ['Nürnberg', 'Nürnberg'], ['Aosta', 'Aosta'], ['Sankt Albans', 'St Albans'], ['Chatres', 'Chartres']]) {
      expect(parsePlace(text)?.place.label).toBe(label);
    }
  });
  it('keeps the Wikidata item of such a place', () => {
    expect(parsePlace('Bern')?.place.wikidata).toBe('Q70');
  });
});

describe('Wikidata items of the hand-written places', () => {
  it('gives a place and a region their item, but not a part of a region', () => {
    expect(parsePlace('Köln')?.place.wikidata).toBe('Q365');
    expect(parsePlace('Sankt Lambrecht')?.place.wikidata).toBe('Q317940');
    expect(parsePlace('Bayern')?.place.wikidata).toBe('Q980');
    expect(parsePlace('Nordfrankreich')?.place.wikidata).toBeUndefined();
  });
});
