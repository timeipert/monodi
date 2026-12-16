/**
 * The places that the maps of Map & time can show: seats of bishops and archbishops, larger towns and monasteries
 * (`assets/place-date/sites.json`, built by `scripts/build-place-sites.mjs`; sources and limits:
 * `assets/place-date/SITES.md`). Pure functions, no Angular and no drawing.
 *
 * Every place says where it comes from, and every description names the source with how far it can be trusted: much of
 * the data is from Wikidata, a database that anyone can edit, and no editor of this project has checked the entries.
 */

export type SiteGroup = 'seats' | 'towns' | 'abbeys';

export interface Site {
  /** Seat of an archbishop, seat of a bishop, town, or monastery. */
  k: 'arch' | 'seat' | 'town' | 'abbey';
  n: string;
  at: [number, number];
  /** Where the position is from: Wikidata (linked by the data, or `wikidata-name`: found by its name) or Buringh. */
  src: 'wikidata' | 'wikidata-name' | 'buringh';
  /** Wikidata item (`Q70`). */
  q?: string;
  /** The bishopric is one of the Stanford atlas. */
  atlas?: 1;
  /** Years of founding and of the end, where known. */
  from?: number;
  to?: number;
  /** Town: inhabitants in thousands in each of `TOWN_YEARS`, and the years whose figure is imputed. */
  pop?: number[];
  imputed?: number[];
}

export const TOWN_YEARS = [700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500];
export const FIRST_SITE_YEAR = TOWN_YEARS[0];
/** How strongly the marks are drawn (15 to 100) when nothing was set. */
export const DEFAULT_PLACES_STRENGTH = 60;
/** A town counts as "larger" in a century with this many inhabitants, in thousands. */
export const TOWN_MIN = 5;

export const SITE_GROUPS: { id: SiteGroup; title: string; symbol: string }[] = [
  { id: 'seats', title: 'Bishops’ seats', symbol: '■' },
  { id: 'towns', title: 'Towns', symbol: '○' },
  { id: 'abbeys', title: 'Monasteries', symbol: '+' },
];

/** The column of `pop` for a year: the nearest century. */
const century = (year: number) => Math.min(TOWN_YEARS.length - 1, Math.max(0, Math.round((year - FIRST_SITE_YEAR) / 100)));

/**
 * The places of the chosen groups that existed in a year, the more important first: archbishops, bishops, towns by size,
 * monasteries in the order of the file (best known first). Seats without years (those of the atlas) are always shown.
 */
export function sitesFor(all: readonly Site[], groups: readonly SiteGroup[], year: number): Site[] {
  const at = century(year);
  const exists = (s: Site) => (s.from === undefined || s.from <= year) && (s.to === undefined || s.to > year);
  const of = (k: Site['k']) => all.filter((s) => s.k === k && exists(s));
  return [
    ...(groups.includes('seats') ? [...of('arch'), ...of('seat')] : []),
    ...(groups.includes('towns') ? of('town').filter((s) => (s.pop?.[at] ?? 0) >= TOWN_MIN).sort((a, b) => b.pop![at] - a.pop![at]) : []),
    ...(groups.includes('abbeys') ? of('abbey') : []),
  ];
}

export interface PlacedSite {
  site: Site;
  x: number;
  y: number;
  /** Less important places at the same spot, named with this one. */
  more: Site[];
}

/**
 * Which places are drawn: in the order given, one mark for every spot of `gap` pixels; a place that falls on an earlier
 * one is kept with it. So a zoomed-out map shows the important places, and zooming in brings out the rest.
 */
export function placeSites(sites: readonly Site[], toScreen: (s: Site) => { x: number; y: number }, width: number, height: number, gap = 9): PlacedSite[] {
  const cells = new Map<string, PlacedSite[]>();
  const out: PlacedSite[] = [];
  for (const site of sites) {
    const { x, y } = toScreen(site);
    if (x < -gap || y < -gap || x > width + gap || y > height + gap) continue;
    const i = Math.floor(x / gap);
    const j = Math.floor(y / gap);
    let taken: PlacedSite | undefined;
    for (let a = i - 1; a <= i + 1 && !taken; a++) {
      for (let b = j - 1; b <= j + 1 && !taken; b++) taken = cells.get(`${a},${b}`)?.find((p) => Math.hypot(p.x - x, p.y - y) < gap);
    }
    if (taken) { taken.more.push(site); continue; }
    const placed = { site, x, y, more: [] as Site[] };
    out.push(placed);
    const list = cells.get(`${i},${j}`);
    if (list) list.push(placed); else cells.set(`${i},${j}`, [placed]);
  }
  return out;
}

/** How near a source has to be to a seat to count as from there, in kilometres. */
const USED_KM = 12;

/** The seats where one of the sources' places is. */
export function usedSeats(sites: readonly Site[], places: readonly { lat: number; lon: number }[]): Set<Site> {
  const near = (s: Site) => places.some((p) => Math.hypot((p.lat - s.at[0]) * 111.2, (p.lon - s.at[1]) * 111.2 * Math.cos((s.at[0] * Math.PI) / 180)) <= USED_KM);
  return new Set(sites.filter((s) => (s.k === 'arch' || s.k === 'seat') && near(s)));
}

/** The mark under a point of the map. */
export function siteAt(placed: readonly PlacedSite[], x: number, y: number, reach = 7): PlacedSite | null {
  let best: PlacedSite | null = null;
  let distance = reach;
  for (const p of placed) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= distance) { best = p; distance = d; }
  }
  return best;
}

const KIND = { arch: 'archbishop’s seat', seat: 'bishop’s seat', town: 'town', abbey: 'monastery' };
const SOURCE = {
  wikidata: 'Wikidata, not checked',
  'wikidata-name': 'Wikidata, found by name, not checked',
  buringh: 'Buringh 2021',
};

/** What one place is and where that is from. */
export function describeSite(s: Site, year: number): { title: string; source: string } {
  let what = KIND[s.k];
  if (s.k === 'town') {
    const at = century(year);
    const people = Math.round(s.pop?.[at] ?? 0);
    what = `town, about ${people},000 inhabitants around ${TOWN_YEARS[at]} (${s.imputed?.includes(TOWN_YEARS[at]) ? 'imputed estimate' : 'estimate'})`;
  } else if (s.atlas) {
    what += ' (atlas of 1200\u20131500)';
  } else if (s.from !== undefined) {
    what += `, from ${s.from}${s.to !== undefined ? ` to ${s.to}` : ''}`;
  }
  const source = s.atlas ? `Bishopric: Stanford atlas. Position: ${SOURCE[s.src]}` : `Source: ${SOURCE[s.src]}`;
  return { title: `${s.n}: ${what}`, source };
}

let loading: Promise<Site[]> | undefined;

/** The file of places, fetched once. Rejects when it cannot be read; the next call tries again. */
export function loadSites(): Promise<Site[]> {
  loading ??= fetch('assets/place-date/sites.json').then(async (res) => {
    if (!res.ok) throw new Error(`sites.json: ${res.status}`);
    return (await res.json()).sites as Site[];
  });
  loading.catch(() => (loading = undefined));
  return loading;
}