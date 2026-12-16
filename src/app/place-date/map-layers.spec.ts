import { dataYear, featuresOfYear, MAP_LAYERS, neighboursOf, outlineAt, outlinesOf } from './map-layers';

const square = (name: string, extra: Record<string, unknown> = {}) => ({
  type: 'Feature',
  properties: { name, ...extra },
  geometry: { type: 'Polygon', coordinates: [[[4, 49], [6, 49], [6, 51], [4, 51], [4, 49]]] },
});

describe('map layers', () => {
  it('reads outlines with a label point, taking the label or the name without "Province of"', () => {
    const got = outlinesOf({ features: [square('Province of Reims'), square('Bishopric of Cammin', { label: 'Cammin' })] });
    expect(got.map((o) => o.label)).toEqual(['Reims', 'Cammin']);
    expect(got[0].at.lat).toBeCloseTo(50, 1);
    expect(got[0].at.lon).toBeCloseTo(5, 1);
    expect(got[0].ring.length).toBe(4);
  });

  const names = (features: any[], year: number) => featuresOfYear(features, year).map((f) => `${f.properties.name} ${f.properties.from ?? ''}`.trim());

  it('takes for a year the outlines that hold in it', () => {
    const features = [square('A', { from: 1200, to: 1299 }), square('B', { from: 1344, to: 1399 }), square('C')];
    expect(names(features, 1250)).toEqual(['A 1200', 'C']);
    expect(names(features, 1350)).toEqual(['B 1344', 'C']);
  });

  it('keeps an outline until the next one of the same province begins', () => {
    const features = [square('Mainz', { from: 1200, to: 1299 }), square('Mainz', { from: 1344, to: 1399 })];
    expect(names(features, 1320)).toEqual(['Mainz 1200']);
    expect(names(features, 1344)).toEqual(['Mainz 1344']);
  });

  it('keeps an outline of the 15th century to its end, and takes the later of two that share a year', () => {
    expect(names([square('Tarragona', { from: 1400, to: 1470 })], 1500)).toEqual(['Tarragona 1400']);
    expect(names([square('Z', { from: 1318, to: 1385 }), square('Z', { from: 1385, to: 1399 })], 1385)).toEqual(['Z 1385']);
  });

  it('has data from 1200 to 1500 and shows the last state for the years just after', () => {
    expect([1199, 1200, 1500, 1504, 1520].map(dataYear)).toEqual([null, 1200, 1500, 1500, null]);
  });

  it('skips what has no outline or no name', () => {
    expect(outlinesOf({ features: [{ properties: { name: 'x' } }, square('')] })).toEqual([]);
    expect(outlinesOf(null)).toEqual([]);
  });

  const box = (label: string, lat: number, lon: number, size: number) => ({
    label, at: { lat, lon },
    ring: [[lat, lon], [lat, lon + size], [lat + size, lon + size], [lat + size, lon]] as [number, number][],
  });

  it('finds the outline under a position, of two the smaller one', () => {
    const outlines = [box('large', 48, 8, 4), box('inside', 49, 9, 1)];
    expect(outlineAt(outlines, 49.5, 9.5)).toBe(1);
    expect(outlineAt(outlines, 48.5, 11)).toBe(0);
    expect(outlineAt(outlines, 60, 9)).toBe(-1);
  });

  it('takes outlines with a common or nearly common border as neighbours', () => {
    const outlines = [box('west', 50, 5, 1), box('east', 50, 6.05, 1), box('far', 50, 9, 1)];
    expect(neighboursOf(outlines)).toEqual([[1], [0], []]);
  });

  it('gives every layer an id of its own', () => {
    expect(new Set(MAP_LAYERS.map((l) => l.id)).size).toBe(MAP_LAYERS.length);
  });
});
