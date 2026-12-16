/**
 * The region library: named areas with a sharp outline that the project draws or imports once and then reuses by
 * name. "Aquitanien" in the origin of a source resolves to the outline of the library, not to a rough circle and not to
 * the borders of today. Pure functions, no Angular; the lab component keeps the list in the browser (`localforage`, key
 * `monodi_place_regions`). See `documentation/PLACE-DATE-LAB.md`.
 *
 * Why a library. A historical territory has a known extent that differs from modern borders, and it changes over time
 * (the duchy of Aquitaine of 1050 is not that of 1250). An entry can therefore carry the years in which the outline
 * holds (`from`, `to`); when several entries share a name, the parser takes the one whose years touch the date of the
 * source, and otherwise the one without years.
 *
 * Exchange format: GeoJSON (RFC 7946), a `FeatureCollection` of `Polygon` features with the properties `id`, `name`,
 * `aliases`, `from`, `to`, `note`, `source`. Outlines from historical atlases or from authority files can be imported this way.
 */

import { LatLon, polygonFromGeoJson, polygonToGeoJson } from './geo';
import { ALIAS_INDEX, key, norm } from './gazetteer';

export interface RegionDef {
  id: string;
  /** Name as shown (`Aquitanien`). */
  name: string;
  /** Other names that catalogues use (`Aquitaine`, `Aquitania`); the name itself need not be repeated. */
  aliases: string[];
  /** One ring of `[lat, lon]` vertices; the last vertex joins the first. */
  polygon: LatLon[];
  /** First and last year in which the outline holds; both optional. */
  from?: number;
  to?: number;
  /** Free note: what the outline shows, which map or definition it follows. */
  note?: string;
  /** Where the outline comes from: drawn by hand, or the name of the atlas or file. */
  source?: string;
  /** Id of the pack this entry belongs to (`ATLAS_PACKS`); entries of a pack are loaded on demand and not stored with the library. */
  pack?: string;
}

/**
 * Ready-made sets of outlines that ship with the app and are loaded on demand, in GeoJSON files that `libraryFromGeoJson`
 * reads. Built by `scripts/build-place-atlas.mjs` from the Stanford atlas of medieval dioceses and ecclesiastical provinces
 * (CC BY 3.0, Dorin, Romani, Womack, Schlansky 2021, https://doi.org/10.25740/rh195hm5975); the maps are "illustrative rather
 * than definitive" in the words of their authors.
 */
export interface AtlasPack {
  id: string;
  title: string;
  /** How the names in the file are completed: church packs get the words for diocese or province (`expandAtlasAliases`), territory packs get bare region names (`expandTerritoryAliases`). */
  kind: 'diocese' | 'province' | 'territory';
  /** Path below the app's base address. */
  file: string;
  description: string;
}

const PACK_WORDS = {
  diocese: (n: string) => [`Diocese of ${n}`, `Bishopric of ${n}`, `Archdiocese of ${n}`, `Bistum ${n}`, `Diözese ${n}`, `Erzbistum ${n}`, `Erzdiözese ${n}`, `diocèse de ${n}`, `archidiocèse de ${n}`],
  province: (n: string) => [`Province of ${n}`, `Ecclesiastical province of ${n}`, `Metropolitan province of ${n}`, `Kirchenprovinz ${n}`, `Kirchenprovinz von ${n}`, `province ecclésiastique de ${n}`],
};

/**
 * The entries of a pack file carry bare place names (`Liège`) in `aliases`. This turns them into the names under which a
 * catalogue would write the territory: the bare names, and the other names that the built-in gazetteer knows for the same place
 * (`Lüttich`, `Leodium`), each put behind the words for diocese or province. The bare name alone is not an alias, so that
 * "Liège" in a place text still reads as the city. The entry's `name` is `Diocese of Liège` and counts as an alias too.
 */
export function expandAtlasAliases(def: RegionDef, kind: 'diocese' | 'province'): RegionDef {
  const bare = new Set<string>(def.aliases);
  for (const b of def.aliases) {
    const g = ALIAS_INDEX.get(key(b));
    if (g) { bare.add(g.name); g.aliases.forEach((a) => bare.add(a)); }
  }
  return { ...def, aliases: [...new Set([...bare].flatMap(PACK_WORDS[kind]))] };
}

/** Words for the kind of a secular territory, normalised, that a name may start with ("Duchy of Aquitaine", "Herzogtum Aquitanien", "duché d'Aquitaine"). */
const TERRITORY_WORDS = [
  'grand duchy', 'archduchy', 'duchy', 'kingdom', 'county palatine', 'county', 'principality', 'margraviate', 'landgraviate', 'electorate',
  'republic', 'march', 'viscounty', 'lordship', 'free imperial city', 'free city',
  'grossherzogtum', 'erzherzogtum', 'herzogtum', 'konigreich', 'pfalzgrafschaft', 'grafschaft', 'furstentum', 'markgrafschaft', 'landgrafschaft', 'kurfurstentum', 'republik', 'freie reichsstadt',
  'grand duche', 'archiduche', 'duche', 'royaume', 'comte', 'principaute', 'marquisat', 'republique', 'vicomte',
  'ducatus', 'regnum', 'comitatus', 'principatus', 'marchia', 'ducat', 'regne', 'comtat', 'reino', 'ducado', 'condado', 'regno', 'ducato', 'contea',
];
const TERRITORY_PREFIX = new RegExp(`^(?:${TERRITORY_WORDS.join('|')})(?: (?:of|de|du|des|d|di|von|van|del|della|dels|dei|der))? (?:the )?(.+)$`);

/**
 * The entries of the territory pack (outlines of kingdoms, duchies and counties from OpenHistoricalMap) carry the names of the
 * relation in several languages. This adds the bare region name: "Aquitaine" for "Duchy of Aquitaine", so that a catalogue that
 * writes only "Aquitanien" reaches the outline. A bare name is added only where it is safe: not when the built-in gazetteer
 * knows it as a city ("County of Toulouse" does not make "Toulouse" a territory) and not when it knows it as a country or a
 * large region of today ("Kingdom of France" does not take over "Frankreich"). When the gazetteer knows the bare name as a
 * region (Aquitanien), its other names join (Aquitaine, Aquitania).
 */
export function expandTerritoryAliases(def: RegionDef): RegionDef {
  const all = new Set<string>([def.name, ...def.aliases]);
  for (const n of [def.name, ...def.aliases]) {
    const m = TERRITORY_PREFIX.exec(norm(n).replace(/\s*\(.*\)\s*/g, ' ').trim());
    if (!m) continue;
    const bare = m[1].trim();
    if (!bare) continue;
    const g = ALIAS_INDEX.get(bare);
    if (g && (g.kind === 'point' || g.directional)) continue;
    all.add(bare);
    if (g) { all.add(g.name); g.aliases.forEach((a) => all.add(a)); }
  }
  return { ...def, aliases: [...all] };
}

/** The completion that suits the pack. */
export function expandPackAliases(def: RegionDef, kind: AtlasPack['kind']): RegionDef {
  return kind === 'territory' ? expandTerritoryAliases(def) : expandAtlasAliases(def, kind);
}

export const ATLAS_PACKS: AtlasPack[] = [
  {
    id: 'stanford-provinces', kind: 'province', title: 'Ecclesiastical provinces, 13th–15th century', file: 'assets/place-date/atlas/provinces.geojson',
    description: 'About 80 archbishoprics (metropolitan provinces) of Latin Christendom, one outline per century (maps for 1250, 1350, 1450). Read for "Province of Reims", "Kirchenprovinz Köln".',
  },
  {
    id: 'ohm-territories', kind: 'territory', title: 'Secular territories, 9th–15th century', file: 'assets/place-date/atlas/territories.geojson',
    description: 'About 880 outlines of kingdoms, duchies, counties, margraviates and free cities of Europe, each valid for the years of its entry (many territories have several entries for different periods). Read for "Duchy of Aquitaine", "Herzogtum Schwaben", "Aquitanien". Coverage is uneven.',
  },
  {
    id: 'stanford-dioceses', kind: 'diocese', title: 'Dioceses, 13th–15th century', file: 'assets/place-date/atlas/dioceses.geojson',
    description: 'About 700 dioceses of Latin Christendom, one outline per century (maps for 1250, 1350, 1450). Read for "Diocese of Liège", "Bistum Utrecht", "diocèse de Metz".',
  },
];

/** `Aquitanien`, 1000, 1200 → `aquitanien-1000-1200`. */
export function regionId(name: string, from?: number, to?: number): string {
  const base = norm(name).replace(/\s+/g, '-') || 'region';
  return from !== undefined || to !== undefined ? `${base}-${from ?? ''}-${to ?? ''}` : base;
}

/** Adds the entry or replaces the one with the same id. */
export function upsertRegion(lib: RegionDef[], def: RegionDef): RegionDef[] {
  const i = lib.findIndex((d) => d.id === def.id);
  if (i < 0) return [...lib, def];
  const next = [...lib];
  next[i] = def;
  return next;
}

export function removeRegion(lib: RegionDef[], id: string): RegionDef[] {
  return lib.filter((d) => d.id !== id);
}

/** All names of an entry, normalised for matching. */
export function regionAliases(def: RegionDef): string[] {
  return [...new Set([def.name, ...def.aliases].map(key).filter(Boolean))];
}

/** Whether the entry holds in the year (an entry without years holds always). */
function holds(def: RegionDef, year: number): boolean {
  return (def.from === undefined || def.from <= year) && (def.to === undefined || def.to >= year);
}

/**
 * Of several entries with the same name, the one for the year: first an entry with years that contain it (the one with
 * the shortest span), then an entry without years, then the closest in time within 150 years. Without a year the entry
 * without years comes first, then the entry that holds the longest.
 */
export function chooseRegion(defs: RegionDef[], year?: number): RegionDef | undefined {
  if (defs.length === 0) return undefined;
  const dated = defs.filter((d) => d.from !== undefined || d.to !== undefined);
  const open = defs.filter((d) => d.from === undefined && d.to === undefined);
  if (year !== undefined) {
    const fit = dated.filter((d) => holds(d, year)).sort((a, b) => ((a.to ?? 9999) - (a.from ?? 0)) - ((b.to ?? 9999) - (b.from ?? 0)));
    if (fit.length) return fit[0];
    // no entry holds in that year: an entry without years, else the dated entry closest in time (a diocese of 1100 is
    // better drawn with its outline of 1200 than not at all)
    // (but not far away: a kingdom of 1200 says nothing about a source of 1850)
    if (!open.length && dated.length) {
      const gap = (d: RegionDef) => (d.from !== undefined && year < d.from ? d.from - year : d.to !== undefined && year > d.to ? year - d.to : 0);
      const nearest = [...dated].sort((a, b) => gap(a) - gap(b))[0];
      return gap(nearest) <= MAX_YEAR_GAP ? nearest : undefined;
    }
  }
  // no year: an entry without years, else the one that holds the longest
  return open[0] ?? [...defs].sort((a, b) => ((b.to ?? 9999) - (b.from ?? 0)) - ((a.to ?? 9999) - (a.from ?? 0)))[0];
}

/** How many years away from its entries a source may be for the closest entry to still be taken. */
const MAX_YEAR_GAP = 150;

const INDEX_CACHE = new WeakMap<RegionDef[], Map<string, RegionDef[]>>();

/**
 * Alias (normalised) → entries that carry it. The index is kept per array, so reading thousands of sources against a
 * library of thousands of outlines builds it once; a changed library must be a new array (as `upsertRegion` and
 * `removeRegion` return).
 */
export function libraryIndex(lib: RegionDef[]): Map<string, RegionDef[]> {
  const cached = INDEX_CACHE.get(lib);
  if (cached) return cached;
  const m = new Map<string, RegionDef[]>();
  for (const d of lib) for (const a of regionAliases(d)) {
    const list = m.get(a);
    if (list) list.push(d); else m.set(a, [d]);
  }
  INDEX_CACHE.set(lib, m);
  return m;
}

// ---------------------------------------------------------------- GeoJSON exchange

export function libraryToGeoJson(lib: RegionDef[]): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: lib.map((d) => ({
      type: 'Feature',
      properties: { id: d.id, name: d.name, aliases: d.aliases, from: d.from ?? null, to: d.to ?? null, note: d.note ?? '', source: d.source ?? '' },
      geometry: JSON.parse(polygonToGeoJson(d.polygon)),
    })),
  }, null, 1);
}

/**
 * Reads entries from GeoJSON text. Features without a usable outline or without a name (`name`, `NAME` or `title` in the
 * properties) are skipped and counted. A single `Feature` or geometry is read as one entry; it needs `fallbackName`.
 */
export function libraryFromGeoJson(text: string, fallbackName = ''): { regions: RegionDef[]; skipped: number } {
  let json: any;
  try { json = JSON.parse(text); } catch { return { regions: [], skipped: 0 }; }
  const features: any[] = json?.type === 'FeatureCollection' ? json.features ?? [] : [json?.type === 'Feature' ? json : { type: 'Feature', properties: {}, geometry: json }];
  const regions: RegionDef[] = [];
  let skipped = 0;
  for (const f of features) {
    const props = f?.properties ?? {};
    const name = String(props.name ?? props.NAME ?? props.title ?? fallbackName ?? '').trim();
    const polygon = polygonFromGeoJson(f?.geometry);
    if (!name || !polygon) { skipped++; continue; }
    const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
    const from = num(props.from);
    const to = num(props.to);
    regions.push({
      id: String(props.id ?? regionId(name, from, to)),
      name,
      aliases: Array.isArray(props.aliases) ? props.aliases.map(String) : [],
      polygon, from, to,
      note: props.note ? String(props.note) : undefined,
      source: props.source ? String(props.source) : undefined,
    });
  }
  return { regions, skipped };
}
