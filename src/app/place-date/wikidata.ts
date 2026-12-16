/**
 * Look-up of a place name in Wikidata (the free knowledge base of the Wikimedia projects, data under CC0).
 *
 * What is it for? A place that the built-in gazetteer does not know can be searched online and set with one click;
 * the script `scripts/build-place-wikidata.mjs` uses the same functions to prepare gazetteer entries.
 *
 * Privacy. The only thing sent is the searched name, together with what every web request carries (the IP address),
 * to `www.wikidata.org`. In the app a request happens only when the search button is pressed, never while typing and
 * never when a catalogue text is parsed.
 *
 * How it works. `wbsearchentities` finds items by name or alias, `wbgetentities` gives their coordinates (property
 * P625), labels and descriptions. Items without coordinates (persons, books) are dropped. The candidates are ordered
 * by the number of Wikipedia language editions (`sitelinks`), a fair measure of which "Bern" is meant.
 *
 * How is it checked? `wikidata.spec.ts` (with stored answers, no request).
 */

import { FuzzyPlace, distanceKm } from './geo';

export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

/** The identifier of an item as Linked Data uses it: `http://www.wikidata.org/entity/Q70` (this form is stored). */
export function wikidataUri(id: string): string {
  return `http://www.wikidata.org/entity/${id}`;
}

/** `Q70` from a URI, a page address or a bare id; `''` for anything else. */
export function wikidataId(value: string | undefined): string {
  return /^(?:https?:\/\/www\.wikidata\.org\/(?:entity|wiki)\/)?(Q\d+)$/.exec((value ?? '').trim())?.[1] ?? '';
}

/** How far a place may be moved by hand and still be the item it was taken from (the abbey outside the town). */
export const SAME_ITEM_KM = 10;

/**
 * The place after a change by hand: it keeps the Wikidata item while it stays within `SAME_ITEM_KM` of where the item
 * was attached, and loses it when it is moved further, because the URI would then name another place.
 */
export function keepWikidata(before: FuzzyPlace | null | undefined, after: FuzzyPlace): FuzzyPlace {
  if (!after.wikidata || before?.wikidata !== after.wikidata) return after;
  const at = before.wikidataAt ?? [before.lat, before.lon];
  if (distanceKm(at[0], at[1], after.lat, after.lon) <= SAME_ITEM_KM) return { ...after, wikidataAt: at };
  const { wikidata, wikidataAt, ...rest } = after;
  return rest;
}

export interface WikidataPlace {
  /** Item id, for example `Q70` (Bern). */
  id: string;
  label: string;
  description: string;
  lat: number;
  lon: number;
  sitelinks: number;
  /** The names of the item in German, English, French, Italian and Latin. */
  names: string[];
}

const NAME_LANGUAGES = ['de', 'en', 'fr', 'it', 'la'];

/** What is searched for a catalogue text: without hedges, brackets and what follows the first comma or "/". */
export function wikidataQuery(text: string): string {
  return text
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/(?<![\p{L}])(möglicherweise|wahrscheinlich|vermutlich|vielleicht|wohl|probably|possibly|perhaps)(?![\p{L}])/giu, ' ')
    .split(/[,;\/]| oder | or /)
    .map((part) => part.replace(/\?/g, ' ').replace(/\s+/g, ' ').trim())
    .find(Boolean) ?? '';
}

/** The address that lists items matching a name. `origin=*` lets a browser read the answer (CORS). */
export function searchUrl(name: string, language = 'de'): string {
  const q = new URLSearchParams({ action: 'wbsearchentities', search: name, language, uselang: 'en', type: 'item', limit: '10', format: 'json', origin: '*' });
  return `${WIKIDATA_API}?${q}`;
}

/** The address that gives coordinates, names and descriptions of up to 50 items. */
export function entitiesUrl(ids: string[]): string {
  const q = new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions|claims|sitelinks', languages: NAME_LANGUAGES.join('|'), format: 'json', origin: '*' });
  return `${WIKIDATA_API}?${q}`;
}

/** The item ids of an answer to `searchUrl`. */
export function idsFromSearch(answer: unknown): string[] {
  const list = (answer as { search?: { id?: string }[] })?.search;
  return Array.isArray(list) ? list.map((e) => e.id ?? '').filter((id) => /^Q\d+$/.test(id)) : [];
}

interface Entity {
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  claims?: Record<string, { mainsnak?: { datavalue?: { value?: { latitude?: number; longitude?: number; globe?: string } } } }[]>;
  sitelinks?: Record<string, unknown>;
}

/** The items of an answer to `entitiesUrl` that have coordinates on Earth, the best known first. */
export function placesFromEntities(answer: unknown): WikidataPlace[] {
  const entities = (answer as { entities?: Record<string, Entity> })?.entities ?? {};
  const out: WikidataPlace[] = [];
  for (const [id, e] of Object.entries(entities)) {
    const c = e.claims?.['P625']?.[0]?.mainsnak?.datavalue?.value;
    if (typeof c?.latitude !== 'number' || typeof c.longitude !== 'number' || (c.globe && !c.globe.endsWith('/Q2'))) continue;
    const pick = (m?: Record<string, { value: string }>) => m?.['en']?.value ?? m?.['de']?.value ?? Object.values(m ?? {})[0]?.value ?? '';
    out.push({
      id,
      label: pick(e.labels) || id,
      description: pick(e.descriptions),
      lat: c.latitude,
      lon: c.longitude,
      sitelinks: Object.keys(e.sitelinks ?? {}).length,
      names: [...new Set(NAME_LANGUAGES.map((l) => e.labels?.[l]?.value ?? '').filter(Boolean))],
    });
  }
  return out.sort((a, b) => b.sitelinks - a.sitelinks);
}

/** Searches Wikidata for places of that name (German first, then English when German finds no place). */
export async function searchWikidataPlaces(name: string, get: (url: string) => Promise<unknown> = fetchJson): Promise<WikidataPlace[]> {
  const q = name.trim();
  if (!q) return [];
  for (const language of ['de', 'en']) {
    const ids = idsFromSearch(await get(searchUrl(q, language)));
    if (!ids.length) continue;
    const places = placesFromEntities(await get(entitiesUrl(ids)));
    if (places.length) return places;
  }
  return [];
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`);
  return res.json();
}
