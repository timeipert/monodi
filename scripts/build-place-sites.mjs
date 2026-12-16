/**
 * Builds `src/assets/place-date/sites.json`, the places that the maps of Map & time can show: seats of bishops and
 * archbishops, larger towns, and monasteries. Explanation, sources and limits: `src/assets/place-date/SITES.md`.
 *
 * Usage (from apps/monodi):
 *   node scripts/build-place-sites.mjs --data <dir>            build from the files in <dir>
 *   node scripts/build-place-sites.mjs --data <dir> --fetch    first ask Wikidata for the answers that <dir> lacks
 *
 * <dir> holds `buringh.tab`, downloaded by hand from https://doi.org/10.17026/dans-xzy-u62q (the file "European urban
 * population, 700 - 2000.tab"), and `dioceses.json`, `monasteries.json` and `names.json`, the answers of Wikidata. Only
 * general queries are sent; nothing from any catalogue of sources.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const DIR = option('--data');
if (!DIR) { console.error('Usage: node scripts/build-place-sites.mjs --data <dir> [--fetch]'); process.exit(1); }
const ASSETS = 'src/assets/place-date';
const OUT = join(ASSETS, 'sites.json');
/** Europe and the parts of Latin Christendom around it. */
const AREA = { south: 30, north: 72, west: -60, east: 45 };
const YEARS = [700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500];
/** A town is kept when it had this many inhabitants, in thousands, in one of the centuries. */
const TOWN_MIN = 5;

// ---------------------------------------------------------------- Wikidata

async function ask(query, file) {
  const res = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'monodi-place-data/1.0' },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status} for ${file}`);
  writeFileSync(join(DIR, file), await res.text());
}

const CLASSES = 'wd:Q3146899 wd:Q27780831 wd:Q105390172 wd:Q373074 wd:Q665487 wd:Q2072238 wd:Q105419665 wd:Q2633744 wd:Q2665272 wd:Q12593969 wd:Q1778235 wd:Q15217609 wd:Q1282276';

const DIOCESES = `
SELECT ?d ?dLabel ?cls ?cathCoord ?seat ?seatLabel ?seatCoord ?coord ?start ?end WHERE {
  VALUES ?cls { ${CLASSES} }
  ?d wdt:P31 ?cls .
  OPTIONAL { ?d wdt:P1885 ?cath . ?cath wdt:P625 ?cathCoord }
  OPTIONAL { ?d wdt:P159|wdt:P36 ?seat . ?seat wdt:P625 ?seatCoord }
  OPTIONAL { ?d wdt:P625 ?coord }
  OPTIONAL { ?d wdt:P571 ?start }
  OPTIONAL { ?d wdt:P576 ?end }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,it,es,la,mul" . }
}`;

const MONASTERIES = `
SELECT ?m ?mLabel ?coord ?inc ?end ?links WHERE {
  ?m wdt:P31/wdt:P279* wd:Q44613 ; wdt:P571 ?inc ; wdt:P625 ?coord ; wikibase:sitelinks ?links .
  FILTER(YEAR(?inc) < 1500)
  OPTIONAL { ?m wdt:P576 ?end }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,it,es,la,pl,cs,hu,nl,mul" . }
}`;

/** Places (settlements and municipalities) that carry one of the names, with coordinates: for the seats the other data do not place. */
const byName = (names) => `
SELECT ?name ?p ?coord ?links WHERE {
  VALUES ?name { ${names.map((n) => ['en', 'de', 'fr', 'it', 'es', 'la', 'mul'].map((l) => `${JSON.stringify(n)}@${l}`).join(' ')).join(' ')} }
  ?p rdfs:label|skos:altLabel ?name ; wdt:P625 ?coord ; wikibase:sitelinks ?links .
  FILTER EXISTS { VALUES ?kind { wd:Q486972 wd:Q15284 } ?p wdt:P31/wdt:P279* ?kind }
}`;

const rows = (file) => JSON.parse(readFileSync(join(DIR, file), 'utf8')).results.bindings;
const qid = (uri) => uri.slice(uri.lastIndexOf('/') + 1);
const yearOf = (v) => (v ? Number(/^(-?\d+)-/.exec(v.value)?.[1]) || undefined : undefined);
function pointOf(v) {
  const m = v && /Point\((-?[\d.]+) (-?[\d.]+)\)/.exec(v.value);
  if (!m) return null;
  const at = [Number(m[2]), Number(m[1])];
  return at[0] >= AREA.south && at[0] <= AREA.north && at[1] >= AREA.west && at[1] <= AREA.east ? at : null;
}

// ---------------------------------------------------------------- names and geometry

/** Lower case without accents and punctuation; all words for "saint" become `st`. */
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map((w) => (['st', 'sankt', 'saint', 'sainte', 'san', 'santo', 'santa', 's'].includes(w) ? 'st' : w)).join(' ');

/** "Roman Catholic Archdiocese of Bari-Bitonto" -> bari bitonto, bari, bitonto. */
function namesIn(label) {
  const bare = label.replace(/\(.*?\)/g, '')
    .replace(/^(the )?((roman|latin|greek)[ -])?(catholic )?(metropolitan |suffragan |former |ancient )?((arch)?(diocese|bishopric|see|eparchy)|patriarchate|prelature|(erz)?bistum|dioc[eè]se|diocesi|di[oó]cesis)( (of|de|di|du|von))? /i, '')
    .replace(/ (arch)?(diocese|bishopric|patriarchate)$/i, '').trim();
  const parts = bare.split(/\s*(?:–|—|-| and | et | e |\/|,)\s*/).filter((p) => p.length > 2);
  return [...new Set([bare, ...parts].map(norm).filter(Boolean))];
}

const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180));

function inRing(ring, [lat, lon]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** How far a place lies outside all outlines, in kilometres; 0 inside one. */
function off(rings, at) {
  if (rings.some((r) => inRing(r, at))) return 0;
  let best = Infinity;
  for (const r of rings) for (const [lon, lat] of r) best = Math.min(best, km(at, [lat, lon]));
  return best;
}
/** A seat lies in its diocese; the simplified outlines and their edges allow this much. */
const SEAT_OFF_KM = 25;

/**
 * The town of an atlas diocese where the atlas writes it in another way (or names a territory). A found place still has
 * to lie inside the diocese.
 */
const SEAT_TOWN = {
  'Albano': 'Albano Laziale', 'Bath & Wells': 'Wells', 'Borglum': 'B\u00f8rglum', 'Cajazzo': 'Caiazzo', 'Canarias': 'Las Palmas',
  'Cassano': "Cassano all'Ionio", 'Cava': "Cava de' Tirreni", 'Clonmacnois': 'Clonmacnoise', 'Erdely': 'Alba Iulia',
  'Glasglow': 'Glasgow', 'Halyč': 'Halych', 'Kamieniec': 'Kamianets-Podilskyi', 'Lavant': 'Sankt Andr\u00e4',
  'Lichfield & C oventry': 'Lichfield', 'Luck': 'Lutsk', 'Mallorca': 'Palma de Mallorca', 'Marisco': 'Marsico Nuovo',
  'Marosvar': 'Cenad', 'Mazara': 'Mazara del Vallo', 'Monte Marano': 'Montemarano', 'Muro': 'Muro Lucano',
  'Nocera': 'Nocera Inferiore', 'Oppido': 'Oppido Mamertina', 'Polignano': 'Polignano a Mare',
  'S. Angelo de Lombardi': "Sant'Angelo dei Lombardi", 'Sessa': 'Sessa Aurunca', 'Urgel': "La Seu d'Urgell",
};

/** Every jurisdiction of an atlas file once, with all its names and outlines. */
function atlas(file) {
  const out = new Map();
  for (const f of JSON.parse(readFileSync(join(ASSETS, 'atlas', file), 'utf8')).features) {
    const p = f.properties;
    const name = (p.label ?? p.name).replace(/^(Diocese|Province) of /, '');
    const entry = out.get(name) ?? { name, names: new Set(namesIn(name)), rings: [] };
    for (const a of [...(p.aliases ?? []), ...(SEAT_TOWN[name] ? [SEAT_TOWN[name]] : [])]) for (const n of namesIn(a)) entry.names.add(n);
    entry.rings.push(f.geometry.coordinates[0]);
    out.set(name, entry);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- the sources

function buringh() {
  const [head, ...lines] = readFileSync(join(DIR, 'buringh.tab'), 'utf8').trim().split('\n').map((l) => l.split('\t').map((c) => c.replace(/^"|"$/g, '')));
  const col = (name) => head.indexOf(name);
  const cities = new Map();
  for (const r of lines) {
    const at = [Number(r[col('latitudeindegrees')].replace(',', '.')), Number(r[col('longitudeindegrees')].replace(',', '.'))];
    const key = `${r[col('city')]}|${at}`;
    let c = cities.get(key);
    if (!c) {
      const names = [r[col('city')], ...r[col('synonymsandhistoricalnames')].split(',')].flatMap((n) => namesIn(n.trim()));
      cities.set(key, (c = { name: r[col('city')], names: new Set(names), at, pop: {}, imputed: [] }));
    }
    const year = Number(r[col('year')]);
    const pop = Number(r[col('inhabitantsin000-s')]);
    if (!YEARS.includes(year) || !Number.isFinite(pop) || r[col('inhabitantsin000-s')] === '') continue;
    c.pop[year] = pop;
    if (r[col('natureofestimate')] === 'imputed') c.imputed.push(year);
  }
  return [...cities.values()].filter((c) => c.at.every(Number.isFinite));
}

/** One record per diocese item: its names and the best point (cathedral, else seat, else the item itself). */
function wikidataDioceses() {
  const out = new Map();
  for (const b of rows('dioceses.json')) {
    const id = qid(b.d.value);
    const e = out.get(id) ?? { q: id, classes: new Set(), label: b.dLabel.value, seat: undefined, at: null, rank: 0, from: undefined, to: undefined };
    e.classes.add(qid(b.cls.value));
    for (const [rank, value] of [[3, b.cathCoord], [2, b.seatCoord], [1, b.coord]]) {
      const at = pointOf(value);
      if (at && rank > e.rank) { e.at = at; e.rank = rank; e.seat = rank === 2 ? b.seatLabel?.value : e.seat; }
    }
    if (b.seatLabel && !/^Q\d+$/.test(b.seatLabel.value)) e.seatName ??= b.seatLabel.value;
    const from = yearOf(b.start);
    const to = yearOf(b.end);
    if (from !== undefined) e.from = Math.min(from, e.from ?? from);
    if (to !== undefined) e.to = Math.max(to, e.to ?? to);
    out.set(id, e);
  }
  return [...out.values()].filter((e) => e.at);
}

// ---------------------------------------------------------------- build

const lacks = (file) => args.includes('--fetch') && !existsSync(join(DIR, file));
if (lacks('dioceses.json')) await ask(DIOCESES, 'dioceses.json');
if (lacks('monasteries.json')) await ask(MONASTERIES, 'monasteries.json');

const towns = buringh();
const sees = wikidataDioceses();
const archNames = new Set([...atlas('provinces.geojson'), ...atlas('provinces-shepherd.geojson')].flatMap((p) => [...p.names]));
const dioceses = atlas('dioceses.geojson');

/** The seat of an atlas diocese: a Wikidata see, else a town of Buringh, of one of its names and inside its outline. */
function seatOf(d) {
  const fits = (names) => names.some((n) => d.names.has(n));
  const see = sees
    .filter((s) => fits([...namesIn(s.label), ...(s.seatName ? namesIn(s.seatName) : [])]))
    .map((s) => ({ s, off: off(d.rings, s.at), named: fits(namesIn(s.label)) }))
    .filter((c) => c.off <= SEAT_OFF_KM)
    // the diocese of that name before one that only has its seat there, then the cathedral before weaker points
    .sort((a, b) => Number(b.named) - Number(a.named) || b.s.rank - a.s.rank || a.off - b.off)[0]?.s;
  if (see) return { at: see.at, src: 'wikidata', q: see.q, see };
  const town = towns.find((t) => fits([...t.names]) && off(d.rings, t.at) <= SEAT_OFF_KM);
  return town ? { at: town.at, src: 'buringh' } : null;
}

const found = new Map();
let missing = [];
for (const d of dioceses) {
  const seat = seatOf(d);
  if (seat) found.set(d.name, seat); else missing.push(d);
}

// the rest by the name of the town, asked of Wikidata once and kept in names.json
const wanted = [...new Set(missing.flatMap((d) => (SEAT_TOWN[d.name] ?? d.name).split(/\s*(?:–|—|-| and |\/|,)\s*/).map((n) => n.replace(/\(.*?\)/g, '').trim()).filter((n) => n.length > 2)))];
if (lacks('names.json')) await ask(byName(wanted), 'names.json');
if (existsSync(join(DIR, 'names.json'))) {
  const places = rows('names.json').map((b) => ({ name: norm(b.name.value), q: qid(b.p.value), at: pointOf(b.coord), links: Number(b.links.value) })).filter((p) => p.at);
  missing = missing.filter((d) => {
    const hit = places.filter((p) => d.names.has(p.name) && off(d.rings, p.at) <= SEAT_OFF_KM).sort((a, b) => b.links - a.links)[0];
    if (hit) found.set(d.name, { at: hit.at, src: 'wikidata-name', q: hit.q });
    return !hit;
  });
}

const sites = [];
const round = (at) => at.map((v) => Math.round(v * 1000) / 1000);
const near = (at, d) => sites.some((s) => (s.k === 'seat' || s.k === 'arch') && km(s.at, at) < d);

for (const d of dioceses) {
  const s = found.get(d.name);
  if (!s) continue;
  const arch = [...d.names].some((n) => archNames.has(n));
  sites.push({ k: arch ? 'arch' : 'seat', n: d.name, at: round(s.at), src: s.src, ...(s.q ? { q: s.q } : {}), atlas: 1 });
}
const fromAtlas = sites.length;
// sees the atlas does not have (they ended before 1200, or lie outside it): Catholic ones founded before 1500
const CATHOLIC = ['Q3146899', 'Q27780831', 'Q105390172', 'Q373074', 'Q105419665', 'Q2072238'];
for (const s of sees.sort((a, b) => b.rank - a.rank)) {
  if (!(s.from >= 100 && s.from < 1500) || !CATHOLIC.some((c) => s.classes.has(c)) || near(s.at, 8)) continue;
  const name = s.label.replace(/^(the )?((roman|latin) )?(catholic )?((arch)?(diocese|bishopric)) of /i, '');
  sites.push({ k: s.classes.has('Q105390172') ? 'arch' : 'seat', n: name, at: round(s.at), src: 'wikidata', q: s.q, from: s.from, ...(s.to ? { to: s.to } : {}) });
}
const seats = sites.length;

for (const t of towns) {
  if (!YEARS.some((y) => (t.pop[y] ?? 0) >= TOWN_MIN)) continue;
  sites.push({ k: 'town', n: t.name, at: round(t.at), src: 'buringh', pop: YEARS.map((y) => t.pop[y] ?? 0), ...(t.imputed.length ? { imputed: t.imputed } : {}) });
}
const townCount = sites.length - seats;

const monasteries = new Map();
for (const b of rows('monasteries.json')) {
  const at = pointOf(b.coord);
  const from = yearOf(b.inc);
  const name = b.mLabel.value;
  if (!at || from === undefined || /^Q\d+$/.test(name)) continue;
  const q = qid(b.m.value);
  const e = monasteries.get(q);
  if (e) { e.from = Math.min(e.from, from); continue; }
  const to = yearOf(b.end);
  monasteries.set(q, { k: 'abbey', n: name, at: round(at), src: 'wikidata', q, from, ...(to ? { to } : {}), links: Number(b.links.value) });
}
// the best known first: the maps drop the later ones where marks would cover each other
sites.push(...[...monasteries.values()].sort((a, b) => b.links - a.links).map(({ links, ...m }) => m));

writeFileSync(OUT, JSON.stringify({
  note: 'Places for the maps of Map & time. Built by scripts/build-place-sites.mjs; explanation in SITES.md. Entries from Wikidata are not checked by an editor.',
  note_de: 'Orte für die Karten von Map & time. Erzeugt von scripts/build-place-sites.mjs; Erklärung in SITES.md. Einträge aus Wikidata sind nicht redaktionell geprüft.',
  built: new Date().toISOString().slice(0, 10),
  years: YEARS,
  sites,
}).replace(/\},\{/g, '},\n{'));

console.log(`atlas dioceses ${dioceses.length}, seats found ${fromAtlas} (${['wikidata', 'buringh', 'wikidata-name'].map((s) => `${s} ${[...found.values()].filter((f) => f.src === s).length}`).join(', ')}), missing ${missing.length}`);
console.log(`further sees ${seats - fromAtlas}, towns ${townCount}, monasteries ${monasteries.size}`);
console.log('missing:', missing.map((d) => d.name).join(', '));
