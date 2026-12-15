/**
 * Helpers shared by the converters that build region packs for the place-and-date lab
 * (`scripts/build-place-atlas.mjs`, `scripts/build-place-ohm.mjs`; explanation in `documentation/PLACE-DATE-LAB.md`).
 * Rings are arrays of `[lon, lat]` (GeoJSON order); a closed ring repeats its first vertex at the end.
 */

/** Command-line options of the form `--name value` as an object. */
export function parseArgs(argv) {
  return Object.fromEntries(argv.reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
}

/** Douglas-Peucker on a closed ring; tolerance in degrees of latitude. Iterative, so long rings do not overflow the stack. */
export function simplify(ring, tol) {
  const cos = Math.cos((ring[0][1] * Math.PI) / 180);
  const pts = ring.map(([x, y]) => [x * cos, y]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  // a closed ring starts and ends at the same point, which has no direction: split it first at the vertex farthest from the start
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > farD) { farD = d; far = i; }
  }
  if (far === 0) return ring.slice(0, 4);
  keep[far] = 1;
  const stack = [[0, far], [far, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let at = -1;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring.slice(0, 4);
}

/** Area of a ring in squared degrees (shoelace); only for comparing parts of one shape. */
export function ringArea(r) {
  let s = 0;
  for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s) / 2;
}

/** Rounds to 0.001 degree (about 100 m) and drops repeated vertices. */
export function roundRing(r) {
  return r.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
}

/** `Koper (Capodistria)` → [`Koper`, `Capodistria`]; `Bamberg / Bambergensis` → both. */
export function namesOf(raw) {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(raw);
  const all = m ? [m[1], ...m[2].split(/[,/;]/)] : raw.split(/\s*\/\s*/);
  return [...new Set(all.map((s) => s.trim()).filter(Boolean))];
}
