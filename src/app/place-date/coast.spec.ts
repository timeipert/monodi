import { Coast, fitToCoast, landLines } from './coast';

const ring = (west: number, south: number, east: number, north: number) => [[west, south], [east, south], [east, north], [west, north], [west, south]];
/** `[lat, lon]` corners of a rectangle. */
const outline = (west: number, south: number, east: number, north: number): [number, number][] => [[south, west], [south, east], [north, east], [north, west]];

describe('coast', () => {
  it('takes an edge of one country as coast and an edge of two as a border', () => {
    const land = [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], [[[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]]]];
    const lines = landLines(land);
    expect(lines.borders.length).toBe(1);
    expect(lines.borders[0].map((p) => p.join()).sort()).toEqual(['1,0', '1,1']);
    expect(lines.coast.length).toBe(1);
    expect(lines.coast[0].length).toBe(7); // the six outer edges, closed
    expect(lines.coast[0].some((p, i) => i && p.join() === '1,1' && lines.coast[0][i - 1].join() === '1,0')).toBeFalse();
  });

  // one country: the sea is west of longitude 0
  const coast = new Coast([[ring(0, 40, 10, 50)]]);

  it('lays a stretch of an outline that runs along the sea onto the coastline', () => {
    const traced = outline(0.15, 44, 3, 46); // its western side is about 12 km inland
    const fitted = fitToCoast(traced, coast);
    expect(fitted.filter(([, lon]) => lon === 0).length).toBeGreaterThan(10);
    expect(fitted.some(([lat, lon]) => lat > 44.5 && lat < 45.5 && lon > 0 && lon < 1)).toBeFalse();
    expect(fitted.some(([, lon]) => lon === 3)).toBeTrue(); // the inland side stays
  });

  it('also brings an outline back from the sea', () => {
    const fitted = fitToCoast(outline(-0.3, 44, 3, 46), coast);
    expect(fitted.every(([, lon]) => lon >= -0.3)).toBeTrue();
    expect(fitted.some(([lat, lon]) => lat > 44.5 && lat < 45.5 && lon < -0.01)).toBeFalse();
  });

  it('leaves an inland outline and a narrow strip along the sea as they are', () => {
    const inland = outline(3, 44, 6, 46);
    expect(fitToCoast(inland, coast)).toBe(inland);
    const strip = outline(0.05, 44, 0.2, 46);
    expect(fitToCoast(strip, coast)).toBe(strip);
  });
});
