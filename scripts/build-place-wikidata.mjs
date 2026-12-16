#!/usr/bin/env node
/**
 * Looks up place names in Wikidata and writes the candidates for review.
 *
 *   node scripts/build-place-wikidata.mjs --names names.txt --out candidates.json
 *
 * `names.txt` holds one place name per line. The output holds, per name, up to five items with coordinates, the best
 * known first. A person picks the right one and adds it to `src/app/place-date/gazetteer-wikidata.ts`; nothing is
 * taken over unchecked, because a name like "Petersberg" or "Wilton" means many places.
 *
 * Only the names are sent to www.wikidata.org, one request after the other. Data: Wikidata, CC0.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((a) => a.trim().split(/\s+/)));
if (!args.names || !args.out) {
  console.error('Usage: node scripts/build-place-wikidata.mjs --names names.txt --out candidates.json');
  process.exit(2);
}

const bundle = await build({ entryPoints: [fileURLToPath(new URL('../src/app/place-date/wikidata.ts', import.meta.url))], bundle: true, write: false, format: 'esm' });
const { searchWikidataPlaces } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const get = async (url) => {
  await new Promise((r) => setTimeout(r, 250));
  // Wikimedia asks automated clients to name themselves
  const res = await fetch(url, { headers: { 'User-Agent': 'monodi-gazetteer-builder/1.0' } });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status} for ${url}`);
  return res.json();
};

const names = readFileSync(args.names, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
const out = {};
for (const name of names) {
  try {
    out[name] = (await searchWikidataPlaces(name, get)).slice(0, 5);
  } catch (e) {
    console.error(`${name}: ${e.message}`);
    out[name] = null;
  }
}
writeFileSync(args.out, JSON.stringify(out, null, 1));
console.log(`${names.length} names, ${Object.values(out).filter((c) => c?.length).length} with candidates → ${args.out}`);
