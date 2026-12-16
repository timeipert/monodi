// "Signs" view of Sources → "Map & time", end to end in a real browser.
// A seeded workspace has sources with sign snippets on drawn test pictures. The test checks that nodes appear on the
// map and on the time axis, that a node with several manuscripts switches between them and lays them side by side,
// that a picture opens the sign with its folio and line, and that the pattern chips choose what is shown.
// Needs a dev server (npm start, port 4299) or pass --url. Fresh headless-Chrome profile, never touches your data.
// Run: node scripts/signs-view-e2e.mjs [--url http://localhost:4299]
import puppeteer from 'puppeteer';

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const BASE = urlIdx >= 0 ? args.splice(urlIdx, 2)[1] : 'http://localhost:4299';

const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="200"><rect width="1000" height="200" fill="#f4eedc"/><circle cx="200" cy="100" r="14"/><path d="M400 130 q40 10 50 -60" stroke="#000" stroke-width="12" fill="none"/></svg>');
const manifest = 'data:application/json,' + encodeURIComponent(JSON.stringify({ sequences: [{ canvases: [{ '@id': 'urn:line', label: '8r', width: 1000, height: 200, images: [{ resource: { '@id': picture } }] }] }] }));

const src = (i, sigle, ort, datierung, patterns) => ({
  id: 'src' + i, quellensigle: sigle, herkunftsregion: '', herkunftsort: ort, herkunftsinstitution: '', ordenstradition: '', quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung,
  iiifManifestUrl: manifest,
  annotationRegions: [{ id: 'r' + i, name: 'Line 6', points: '0,0 100,0 100,100 0,100', folio: '0', canvasId: 'urn:line', folioLabel: '8r' }],
  annotationItems: patterns.map((pattern, n) => ({ id: `i${i}-${n}`, regionId: 'r' + i, pattern, points: n === 0 ? '18,40 22,40 22,60 18,60' : '39,30 46,30 46,70 39,70' })),
});
const sources = [
  src(0, 'Lim 1', 'Limoges', '11. Jh', ['*', '[*u]']),
  src(1, 'Lim 2', 'Limoges', '11. Jh', ['*']),
  src(2, 'Koe', 'Köln', '13. Jh', ['*', '[*u]']),
  src(3, 'Non', '', '12. Jh', ['*']),
];

const problems = [];
const expect = (cond, msg) => { if (!cond) problems.push(msg); };
const IGNORE = /Permissions policy violation|favicon|Failed to load resource.*(404|net::ERR)/i;

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1400, height: 1100 });
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e)));

const text = (sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' ').trim());
const count = async (sel) => (await page.$$(sel)).length;
const click = async (sel) => { await page.$eval(sel, (e) => e.click()); await new Promise((r) => setTimeout(r, 300)); };

try {
  await page.goto(BASE + '/#/sources', { waitUntil: 'networkidle0' });
  await page.evaluate(async (sources) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('monodi-light');
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('monodi_data')) r.result.createObjectStore('monodi_data'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const put = (k, v) => new Promise((res, rej) => { const tx = db.transaction('monodi_data', 'readwrite'); tx.objectStore('monodi_data').put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    await put('monodi_sources', sources); await put('monodi_documents', []);
    await put('monodi_notes_index', []); await put('monodi_notes_migrated_v1', true); await put('monodi_settings', {});
    db.close();
  }, sources);

  await page.goto(BASE + '/#/sources?view=lab', { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=show-signs]', { timeout: 20000 });
  await click('[data-testid=show-signs]');
  await page.waitForSelector('[data-testid=signs-node] .sv-bg', { timeout: 20000 });

  // map: Limoges (two manuscripts) and Cologne are nodes; the source without a place is counted, not shown
  expect(/^3 of 4 manuscripts with sign snippets have a place$/.test(await text('[data-testid=signs-count]')), 'count: ' + await text('[data-testid=signs-count]'));
  expect(await count('[data-testid=signs-node]') === 2, 'two nodes on the map: ' + await count('[data-testid=signs-node]'));
  expect(await count('[data-testid=signs-node][data-count="2"]') === 1, 'Limoges holds two manuscripts');
  const sigle = () => text('[data-testid=signs-node][data-count="2"] .sv-sigle');
  const first = await sigle();
  await click('[data-testid=signs-node][data-count="2"] [data-testid=signs-next]');
  expect(first !== await sigle(), 'the arrow switches the manuscript of the node');

  // side by side
  await click('[data-testid=signs-all]');
  expect(await count('[data-testid=signs-compare-row]') === 2, 'two rows side by side');
  expect(await count('[data-testid=signs-compare] .sv-tile.none') === 1, 'one manuscript has no [*u]');

  // one sign
  await click('[data-testid=signs-compare] .sv-tile:not(.none)');
  expect(/fol\. 8r, line 6/.test(await text('[data-testid=signs-detail]')), 'detail: ' + await text('[data-testid=signs-detail]'));
  expect(await count('[data-testid=signs-detail] polygon') === 1, 'the sign is outlined in the detail picture');

  // patterns
  const chip = (code) => page.evaluate((code) => [...document.querySelectorAll('.sv-chip')].find((c) => c.querySelector('code').textContent === code).click(), code);
  await chip('[*u]');
  await new Promise((r) => setTimeout(r, 300));
  expect(await count('[data-testid=signs-node][data-count="2"] .sv-tile') === 1, 'one pattern left in a node');

  // time axis
  await click('[data-testid=signs-time]');
  expect(await count('[data-testid=signs-node]') === 3, 'three columns (11th, 12th, 13th century): ' + await count('[data-testid=signs-node]'));

  // sizes: the pictures grow, and the panes of Map & time can be widened, hidden and reset; all of it is remembered
  const widthOf = (sel) => page.$eval(sel, (e) => Math.round(e.getBoundingClientRect().width));
  const heightOf = (sel) => page.$eval(sel, (e) => Math.round(e.getBoundingClientRect().height));
  const small = await widthOf('[data-testid=signs-node] .sv-tile');
  await page.$eval('[data-testid=signs-size]', (e) => { e.value = '80'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await new Promise((r) => setTimeout(r, 300));
  expect(await widthOf('[data-testid=signs-node] .sv-tile') > small + 20, 'the pictures grow with the slider');

  await click('[data-testid=show-places]');
  const press = async (sel, key, times) => { await page.focus(sel); for (let i = 0; i < times; i++) await page.keyboard.press(key); await new Promise((r) => setTimeout(r, 400)); };
  const list = await widthOf('.lab-side');
  await press('[data-testid=size-list]', 'ArrowLeft', 4);
  expect(await widthOf('.lab-side') === list + 96, 'the list widens by the arrow keys: ' + list + ' -> ' + await widthOf('.lab-side'));
  const row = await heightOf('.lab-side');
  await press('[data-testid=size-row]', 'ArrowDown', 3);
  expect(await heightOf('.lab-side') === row + 72, 'map and list grow in height: ' + row + ' -> ' + await heightOf('.lab-side'));
  await click('[data-testid=panes-list]');
  expect(await widthOf('.lab-map-panel') === 0, 'list only: no map');
  expect(await widthOf('.lab-side') > list * 2, 'list only: over the whole width');
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.lab-side', { timeout: 20000 });
  expect(await widthOf('.lab-map-panel') === 0 && await heightOf('.lab-side') === row + 72, 'sizes are remembered after a reload');
  await click('[data-testid=panes-both]');
  await page.$eval('[data-testid=size-list]', (e) => e.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await new Promise((r) => setTimeout(r, 400));
  expect(await widthOf('.lab-side') === list, 'a double click resets the width');
} catch (e) {
  problems.push(String(e?.stack ?? e));
} finally {
  await browser.close();
}

if (problems.length) { console.error('signs-view-e2e FAILED:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('signs-view-e2e ok');
