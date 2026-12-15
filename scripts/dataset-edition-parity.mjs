// Parity check of the dataset edition pages: the TypeScript port (src/app/dataset-edition/site-pages.ts) must write the same HTML as the Python page
// writer of CM-hub (src/cmhub/site.py) for the same input. Both read scripts/dataset-edition/parity-fixture.json; the pages are compared byte by byte.
//
//   CM_HUB=<folder of the CM-hub checkout, branch dataset/site-design> CM_HUB_PYTHON=<python with the CM-hub dependencies> node scripts/dataset-edition-parity.mjs
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const hub = process.env.CM_HUB, py = process.env.CM_HUB_PYTHON || 'python3';
if (!hub) { console.error('set CM_HUB to the CM-hub checkout (branch dataset/site-design)'); process.exit(2); }
const tmp = mkdtempSync(join(tmpdir(), 'edition-parity-'));
const fixturePath = join(here, 'dataset-edition/parity-fixture.json');
execFileSync(py, [join(here, 'dataset-edition/parity-expected.py'), hub, fixturePath, join(tmp, 'expected.json')], { stdio: 'inherit' });
await build({ entryPoints: [resolve(here, '../src/app/dataset-edition/site-pages.ts')], bundle: true, outfile: join(tmp, 'pages.mjs'), format: 'esm', platform: 'node', logLevel: 'error' });
const P = await import(pathToFileURL(join(tmp, 'pages.mjs')).href);
const fx = JSON.parse(readFileSync(fixturePath, 'utf8')), expected = JSON.parse(readFileSync(join(tmp, 'expected.json'), 'utf8'));
const chantEntries = fx.chants;
const actual = {};
for (const [name, html] of Object.entries(P.indexPages(fx.title, fx.intro, fx.sources.map(s => ({ ...s, dateKey: s.date_key })), fx.files))) actual['index:' + name] = html;
actual.source = P.sourcePage({ title: 'Ex 1', subtitle: 'Exeter, Cathedral Library, MS 3510', metadata: fx.metadata, descriptionHtml: fx.description, chants: chantEntries, files: fx.files_source,
  datasetTitle: fx.dataset, extraOrder: fx.extra_order, badges: ['Tropar', '11. Jh 2. Hälfte', '3 chants'], notationLink: 'notation/index.html', parts: fx.parts });
actual.source_plain = P.sourcePage({ title: 'Abb 7', subtitle: '', metadata: [], descriptionHtml: '', chants: chantEntries.slice(0, 1), files: [], datasetTitle: fx.dataset, extraOrder: fx.extra_order });
actual.part = P.partPage('Ex 1', '1–215v', 'Missale mit Tropen', chantEntries.slice(0, 2), fx.dataset, fx.extra_order, 'https://corpus-monodicum.de/search/?query=x', null, ['../f216-300/index.html', 'f. 216–300 →']);
actual.chant = P.chantPage({ title: 'Ex 1_001', sourceTitle: 'Ex 1', metadata: fx.metadata, svg: fx.svg, files: [['Ex_1_001.mei', 'MEI', 'the chant in MEI']], previous: null,
  following: ['../Ex_1_002/index.html', 'Ex 1_002 →'], datasetTitle: fx.dataset, summary: ['Kyrie', 'Pascha', 'f. 12v'], incipit: 'Kyrie fons', volpiano: { text: 'Ky-ri-e', volpiano: '1---ab---' }, online: 'https://corpus-monodicum.de/d/abc' });
actual.chant_nosvg = P.chantPage({ title: 'Ex 1_002', sourceTitle: 'Ex 1', metadata: [['identifier', 'x', 'Chant ID']], svg: null, files: [], previous: ['../Ex_1_001/index.html', '← Ex 1_001'], following: null, datasetTitle: fx.dataset });
actual.volpiano = P.volpianoPage(fx.volpiano_rows, fx.dataset, 'sources/volpiano.csv');
actual.css = P.css(true) + '\n=====\n' + P.css(false);
let bad = 0;
for (const name of Object.keys(expected)) {
  if (actual[name] === expected[name]) { console.log('same   ', name); continue; }
  bad++;
  const a = actual[name] ?? '', e = expected[name];
  let i = 0; while (i < a.length && a[i] === e[i]) i++;
  console.log('DIFFERS', name, 'at character', i, '\n  python:', JSON.stringify(e.slice(Math.max(0, i - 60), i + 80)), '\n  ts:    ', JSON.stringify(a.slice(Math.max(0, i - 60), i + 80)));
}
writeFileSync(join(tmp, 'done'), '');
process.exit(bad ? 1 : 0);
