// Smoke test of the RDF writer of the dataset edition (src/app/dataset-edition/rdf.ts): the namespace choice, and that Turtle and JSON-LD describe the
// same graph for the default namespace and for a custom one. Needs Python with rdflib (`pip install rdflib`); set PYTHON to that interpreter if `python3` has none. No browser.
//   node scripts/dataset-edition-rdf-smoke.mjs        (also: npm run test:dataset-edition)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'edition-rdf-'));
await build({ entryPoints: [resolve(here, '../src/app/dataset-edition/rdf.ts')], bundle: true, outfile: join(tmp, 'rdf.mjs'), format: 'esm', platform: 'node', logLevel: 'error' });
const rdf = await import(pathToFileURL(join(tmp, 'rdf.mjs')).href);

let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };
const same = (input, expected) => { try { return rdf.normalizeVocabulary(input) === expected; } catch { return false; } };
const rejects = (input) => { try { rdf.normalizeVocabulary(input); return false; } catch { return true; } };

check(same('', rdf.DATASET_VOCABULARY) && same('   ', rdf.DATASET_VOCABULARY) && same(undefined, rdf.DATASET_VOCABULARY), 'empty input gives the default');
check(same('https://example.org/ns/dataset', 'https://example.org/ns/dataset#'), 'a missing # is added');
check(same('https://example.org/ns/', 'https://example.org/ns/') && same('http://example.org/ns#', 'http://example.org/ns#'), '# or / at the end is kept');
check(same('https://example.org', 'https://example.org/'), 'a bare host gets a slash');
check(rejects('ns/dataset#') && rejects('urn:x:y') && rejects('https://exa mple.org/#') && rejects('https://example.org/<x>#') && rejects('javascript:alert(1)'), 'relative, non-http, spaces and illegal characters are rejected');

const dataset = {
  name: 'test', version: '1', date: '2026-12-15', licenseUri: 'https://creativecommons.org/licenses/by/4.0/', publisher: 'Test', textLanguage: 'la', documentBaseUri: 'https://example.org/d/',
  sources: [{ folder: 'sources/A_1', siglum: 'A 1', library: 'Lib', place: 'Town', shelfmark: 'Ms. 1', dating: '12th c.', origin: 'Here', originAuthority: rdf.wikidataAuthority('Q365'), type: 'Gradual', manifests: [], files: [{ path: 'sources/A_1/description.md', type: 'text/markdown' }] }],
  chants: [{ folder: 'sources/A_1/documents/c1', sourceFolder: 'sources/A_1', uuid: '00000000-0000-0000-0000-000000000001', id: 'c1', incipit: 'Kyrie', genre: 'Kyrie', genre2: '', feast: '', celebration: '', folio: '1r', line: '1', cantusId: '', volpiano: '1---f', pitches: 'f', text: 'Kyrie', files: [{ path: 'sources/A_1/documents/c1/c1.svg', type: 'image/svg+xml' }] }],
};
const graph = rdf.buildRdf(dataset);
check(rdf.wikidataAuthority('https://www.wikidata.org/wiki/Q365') === 'http://www.wikidata.org/entity/Q365' && rdf.wikidataAuthority('Cologne') === '', 'a Wikidata page address or id gives the URI, other text gives nothing');
check(rdf.toTurtle(graph, '../').includes('<http://www.wikidata.org/entity/Q365>'), 'the place of origin of a source links its Wikidata item');
const out = {};
for (const [name, vocabulary] of [['default', undefined], ['custom', rdf.normalizeVocabulary('https://example.org/vocab/monodi')]]) {
  writeFileSync(join(tmp, `${name}.ttl`), rdf.toTurtle(graph, '../', vocabulary));
  writeFileSync(join(tmp, `${name}.jsonld`), rdf.toJsonLd(graph, '../', vocabulary));
  out[name] = vocabulary ?? rdf.DATASET_VOCABULARY;
}
const py = `
import sys, rdflib
from rdflib.compare import isomorphic
tmp, default_ns, custom_ns = sys.argv[1:4]
pid = 'http://x.test/rdf/dataset'
def load(name):
    t = rdflib.Graph(); t.parse(tmp + '/' + name + '.ttl', format='turtle', publicID=pid)
    j = rdflib.Graph(); j.parse(tmp + '/' + name + '.jsonld', format='json-ld', publicID=pid)
    return t, j
for name, ns, other in (('default', default_ns, custom_ns), ('custom', custom_ns, default_ns)):
    t, j = load(name)
    assert isomorphic(t, j), name + ': Turtle and JSON-LD differ'
    preds = {str(p) for p in t.predicates()}
    mine = {p for p in preds if p.startswith(ns)}; foreign = {p for p in preds if p.startswith(other)}
    assert mine and not foreign, (name, sorted(mine)[:3], sorted(foreign)[:3])
    assert ns + 'siglum' in preds, name
    print('ok   %s namespace: %d triples, %d dataset terms, Turtle = JSON-LD' % (name, len(t), len(mine)))
`;
try { console.log(execFileSync(process.env.PYTHON || 'python3', ['-I', '-c', py, tmp, out.default, out.custom], { encoding: 'utf8' }).trim()); }
catch (e) { console.log('FAIL', String(e.stderr || e.message).trim().split('\n').slice(-3).join(' | ')); failures++; }
process.exitCode = failures ? 1 : 0;
