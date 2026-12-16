// Place-and-date lab, end to end in a real browser (Sources → "Map & time").
// A seeded workspace has sources with free-text places and dates. The test checks that the lab reads them, that
// "Accept readings" and "Save" write the structured custom fields to IndexedDB (and leave the free text alone), that
// a circle on the map and a span on the time axis filter the list, and that a place set by hand on the map is stored
// with `herkunft_geo_by = hand`.
// Needs a dev server (npm start, port 4299) or pass --url. Fresh headless-Chrome profile, never touches your data.
// Run: node scripts/place-date-e2e.mjs [--url http://localhost:4299]
import puppeteer from 'puppeteer';

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const BASE = urlIdx >= 0 ? args.splice(urlIdx, 2)[1] : 'http://localhost:4299';

const src = (i, sigle, ort, region, datierung) => ({ id: 'src' + i, quellensigle: sigle, herkunftsregion: region, herkunftsort: ort, herkunftsinstitution: '', ordenstradition: '', quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung });
const sources = [
  src(0, 'Lim', 'Limoges (Saint-Martial)', 'Aquitanien', 'Ende 12. Jh.'),
  src(1, 'Koe', 'Köln', '', '1250-75'),
  src(2, 'Reg', 'Regensburg', '', 's. XIII ex.'),
  src(3, 'Nfr', '', 'Nordfrankreich', 'vor 1350 (?)'),
  src(4, 'Unk', 'Atlantis', '', 'unbekannt'),
  src(5, 'Aq1', '', 'Aquitanien', 'um 1100'),
  src(6, 'Aq2', '', 'Aquitaine', 'um 1120'),
];
// ids as imports make them, with spaces and brackets: the soft fill of a circle must not be named after them
sources[3].id = 'Nfr 3 (copy)';

let step = '';
const problems = [];
const expect = (cond, msg) => { if (!cond) problems.push(msg); };
const IGNORE = /Permissions policy violation|favicon|Failed to load resource.*(404|net::ERR)/i;

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1500, height: 1100 });
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e)));

const readSources = () => page.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('monodi-light');
  r.onsuccess = () => { const q = r.result.transaction('monodi_data').objectStore('monodi_data').get('monodi_sources'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); };
  r.onerror = () => rej(r.error);
}));
const text = (sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' ').trim());
const matchCount = () => page.$eval('[data-testid=lab-match-count]', (e) => Number(e.textContent)).catch(() => -1);
const box = async (sel) => (await (await page.$(sel)).boundingBox());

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
  await page.waitForSelector('[data-testid=lab-table] tbody tr', { timeout: 20000 });

  step = '1 the parsers';
  // 1. the parsers read the free text
  expect((await page.$$('[data-testid=lab-table] tbody tr')).length === 7, 'seven rows expected');
  const counts = await text('[data-testid=lab-counts]');
  expect(/^6 of 7 places and 6 of 7 dates understood$/.test(counts), 'counts: ' + counts);
  expect((await page.$$('.mark')).length === 6, 'six marks on the map');
  expect((await page.$$('.tl-row')).length === 6, 'six bars on the time axis');

  const brokenFills = await page.$$eval('circle.halo', (cs) => cs.filter((c) => {
    const id = /^url\(#([\w-]+)\)$/.exec(c.getAttribute('fill') ?? '')?.[1];
    return !id || !document.getElementById(id);
  }).length);
  expect((await page.$$('circle.halo')).length > 0 && brokenFills === 0, 'every soft fill refers to its gradient (else it is painted black): ' + brokenFills + ' broken');

  step = '2 accept all';
  // 2. accept all, save, and look at what is stored
  await page.click('[data-testid=lab-accept-all]');
  await page.waitForSelector('[data-testid=lab-save]');
  await page.click('[data-testid=lab-save]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=lab-save]'), { timeout: 15000 });
  let stored = await readSources();
  const lim = stored.find((s) => s.id === 'src0');
  expect(lim.custom?.herkunft_geo?.startsWith('geo:45.833,1.261;u=6000'), 'Limoges geo: ' + lim.custom?.herkunft_geo);
  expect(lim.custom?.herkunft_geo_kind === 'point' && lim.custom?.herkunft_geo_by === 'parser', 'Limoges kind/by');
  expect(lim.custom?.datierung_edtf === '1171/1205' && lim.custom?.datierung_edtf_core === '1176/1200', 'Limoges date: ' + JSON.stringify(lim.custom));
  expect(lim.herkunftsort === 'Limoges (Saint-Martial)' && lim.datierung === 'Ende 12. Jh.', 'free text must stay unchanged');
  expect(/^http:\/\/www\.wikidata\.org\/entity\/Q\d+$/.test(lim.custom?.herkunft_wikidata ?? ''), 'Limoges Wikidata URI: ' + JSON.stringify(lim.custom));
  const nfr = stored.find((s) => s.id === 'Nfr 3 (copy)');
  expect(nfr.custom?.herkunft_geo_kind === 'region' && nfr.custom?.datierung_edtf === '../1350', 'Nordfrankreich: ' + JSON.stringify(nfr.custom));
  expect(!stored.find((s) => s.id === 'src4').custom?.herkunft_geo, 'Atlantis must stay without a place');

  step = '3 filter by years';
  // 3. filter by years: drag across 1240-1300 on the time axis
  await page.waitForSelector('[data-testid=lab-time]');
  const tl = await box('[data-testid=lab-time]');
  const yearX = async (y) => {   // read the tick positions the component drew
    const ticks = await page.$$eval('.tl-label', (els) => els.map((e) => ({ y: Number(e.textContent), x: Number(e.getAttribute('x')) })));
    const a = ticks[0]; const b = ticks[ticks.length - 1];
    return tl.x + a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
  };
  await page.mouse.move(await yearX(1250), tl.y + 40);
  await page.mouse.down();
  await page.mouse.move(await yearX(1300), tl.y + 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForSelector('[data-testid=lab-match-count]');
  const inWindow = await matchCount();
  // "vor 1350" has no earliest year, so it is possible in the window: counted with the blur, not when only the likely years count
  expect(inWindow === 3, `sources possibly dated 1250-1300: expected 3 (Koe, Reg, Nfr), got ${inWindow}`);
  await page.evaluate(() => [...document.querySelectorAll('.lab-filterbar button')].find((b) => b.textContent.trim() === 'Likely only').click());
  await page.waitForFunction(() => document.querySelector('[data-testid=lab-match-count]')?.textContent.trim() === '2', { timeout: 5000 });

  step = '4 add a circle';
  // 4. add a circle around Cologne on the map; Regensburg drops out
  await page.click('[data-testid=tool-filter]');
  const koe = await page.$eval('.mark[data-sigle="Koe"] .dot', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(koe.x, koe.y);
  await page.mouse.down();
  await page.mouse.move(koe.x + 30, koe.y, { steps: 5 });
  await page.mouse.up();
  const both = await matchCount();
  expect(both === 1, `window and circle together: expected 1 (Koe), got ${both}`);
  await page.click('[data-testid=lab-clear-filters]');
  expect(!(await page.$('[data-testid=lab-match-count]')), 'filter bar must show no count after clearing');

  step = '5 set the place';
  // 5. set the place of Cologne by hand on the map: a click with the point tool, somewhere else
  await page.click('tr[data-sigle="Koe"]');
  await page.waitForSelector('[data-testid=lab-editor]');
  await page.click('[data-testid=tool-point]');
  const mb = await box('[data-testid=lab-map]');
  await page.mouse.click(mb.x + mb.width * 0.3, mb.y + mb.height * 0.3);
  await page.waitForSelector('[data-testid=lab-save]');
  await page.click('[data-testid=lab-save]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=lab-save]'), { timeout: 15000 });
  stored = await readSources();
  const koeStored = stored.find((s) => s.id === 'src1');
  expect(koeStored.custom?.herkunft_geo_by === 'hand' && koeStored.custom?.herkunft_geo_kind === 'point', 'hand-set place: ' + JSON.stringify(koeStored.custom));
  expect(!koeStored.custom?.herkunft_geo?.startsWith('geo:50.938'), 'the place must have moved away from Cologne');
  expect(koeStored.herkunftsort === 'Köln', 'free text must stay unchanged');
  expect(koeStored.custom?.datierung_edtf === '1250/1275', 'date of Koe kept: ' + koeStored.custom?.datierung_edtf);

  // the editor keeps the rarely used fields under "Details"; the tests open them
  const openMore = () => page.$$eval('details.ed-more', (ds) => ds.forEach((d) => { d.open = true; }));

  step = '6 the date editor';
  // 6. the date editor: pick a century and part, and see EDTF and TEI
  const pick = (sel, label) => page.evaluate((s, l) => { const el = document.querySelector(s); const o = [...el.options].find((x) => x.textContent.trim() === l); el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); }, sel, label);
  await openMore();
  await pick('[data-testid=ed-century]', '12th');
  await pick('[data-testid=ed-part]', 'end (ex.)');
  await page.click('[data-testid=ed-set]');
  await page.waitForFunction(() => document.querySelector('[data-testid=date-edtf]')?.textContent.trim() === '1171/1205', { timeout: 5000 });
  const tei = await text('[data-testid=date-tei]');
  expect(tei.includes('notBefore="1171"') && tei.includes('notAfter="1205"'), 'TEI: ' + tei);

  step = '7 Aquitaine';
  // 7. Aquitaine is a known territory, not a vague circle: the built-in circle is marked rough, and the real extent
  //    is drawn as an area with a sharp edge, saved under its name and then used by every source that names it
  await page.click('tr[data-sigle="Aq1"]');
  await page.waitForSelector('[data-testid=rough-note]');
  await page.click('[data-testid=make-area]');
  await page.waitForSelector('[data-testid=area-note]');
  expect((await page.$$('[data-testid=vertex-handle]')).length === 32, 'an area made from the circle has 32 corners');
  const v0 = await page.$eval('[data-testid=vertex-handle]', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(v0.x, v0.y);
  await page.mouse.down();
  await page.mouse.move(v0.x + 25, v0.y + 12, { steps: 6 });
  await page.mouse.up();
  expect((await page.$$('[data-testid=vertex-handle]')).length === 32, 'dragging a corner keeps the number of corners');
  await openMore();
  await page.type('[data-testid=lib-name]', 'Aquitanien');
  await page.$eval('.ed-more input[placeholder^="Aquitaine,"]', (e) => { e.value = 'Aquitaine'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('[data-testid=lib-save]');
  await page.waitForFunction(() => document.querySelector('[data-testid=lab-library-toggle]')?.textContent.includes('(1)'), { timeout: 5000 });
  // the second source says "Aquitaine" and has the rough circle stored: the table offers the newer reading, the same sharp area
  await page.waitForSelector('tr[data-sigle="Aq2"] [data-testid=newer-place]');
  await page.click('tr[data-sigle="Aq2"] button');
  await page.click('tr[data-sigle="Aq2"] td.sig');
  await page.waitForSelector('[data-testid=area-note]');
  const aq2 = await page.$eval('tr[data-sigle="Aq2"]', (e) => e.textContent.replace(/\s+/g, ' '));
  expect(aq2.includes('sharp edge'), 'Aq2 must read as an area: ' + aq2);
  // a filter circle touches an area only inside its outline
  await page.click('[data-testid=tool-filter]');
  const sel = await page.$eval('[data-testid=handle-centre]', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  // start beside the centre handle: a press on a handle would move the place instead of drawing a circle
  await page.mouse.move(sel.x + 30, sel.y + 30);
  await page.mouse.down();
  await page.mouse.move(sel.x + 42, sel.y + 30, { steps: 4 });
  await page.mouse.up();
  const inArea = await matchCount();
  expect(inArea >= 2, `circle in the middle of Aquitaine: expected both Aquitaine sources, got ${inArea}`);
  await page.click('[data-testid=lab-clear-filters]');
  // accept and save: the outline is stored as GeoJSON, the library id with it
  await page.click('[data-testid=lab-accept-all]').catch(() => {});
  await page.waitForSelector('[data-testid=lab-save]');
  await page.click('[data-testid=lab-save]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=lab-save]'), { timeout: 15000 });
  stored = await readSources();
  const a1 = stored.find((x) => x.id === 'src5');
  const a2 = stored.find((x) => x.id === 'src6');
  expect(a1.custom?.herkunft_geo_kind === 'area' && JSON.parse(a1.custom.herkunft_geo_shape).type === 'Polygon', 'Aq1 stored as area: ' + JSON.stringify(a1.custom));
  expect(a2.custom?.herkunft_geo_kind === 'area' && a2.custom?.herkunft_region_id === 'aquitanien', 'Aq2 stored as the library area: ' + JSON.stringify(a2.custom));
  expect(a1.herkunftsregion === 'Aquitanien' && a2.herkunftsregion === 'Aquitaine', 'free text must stay unchanged');

  step = '8 draw an area';
  // 8. draw an area by clicking corners with the area tool; Enter closes it
  await page.click('tr[data-sigle="Unk"]');
  await page.click('[data-testid=tool-area]');
  const m2 = await box('[data-testid=lab-map]');
  for (const [fx, fy] of [[0.15, 0.2], [0.3, 0.2], [0.32, 0.4], [0.12, 0.42]]) await page.mouse.click(m2.x + m2.width * fx, m2.y + m2.height * fy);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=area-note]');
  expect((await page.$$('[data-testid=vertex-handle]')).length === 4, 'four corners drawn with the area tool');

  // 9. the shipped atlas of dioceses: switch it on, then a text that names a diocese reads as its outline for the century
  step = '9 atlas of dioceses';
  await page.click('[data-testid=lab-library-toggle]');
  await page.waitForSelector('[data-testid=lib-packs]');
  await page.click('[data-pack=stanford-dioceses] input');
  await page.waitForFunction(() => /outlines on/.test(document.querySelector('[data-pack=stanford-dioceses]')?.textContent ?? ''), { timeout: 20000 });
  // the search finds a diocese under the name of the gazetteer (German "Lüttich" for the atlas's "Liège")
  await page.type('[data-testid=lib-search]', 'Lüttich');
  await page.waitForSelector('tr[data-region^="stanford:D539"]');
  const years = await page.$$eval('tr[data-region^="stanford:D539"] td:nth-child(2)', (e) => e.map((x) => x.textContent.trim()));
  expect(years.length === 3, 'Liège has an outline for each of the three centuries: ' + years);
  // a source whose text names the diocese
  // clicking the selected row would deselect it; Unk is still selected from step 8
  if (!(await page.$('[data-testid=place-input]'))) await page.click('tr[data-sigle="Unk"] td.sig');
  await page.waitForSelector('[data-testid=place-input]');
  await page.$eval('[data-testid=place-input]', (e) => { e.value = 'Bistum Lüttich'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Diocese of Li/.test(document.querySelector('[data-testid=area-note]')?.parentElement?.textContent ?? document.body.textContent), { timeout: 8000 });
  const sharp = await page.$eval('[data-testid=area-note]', (e) => e.textContent);
  expect(/area with a sharp edge/i.test(sharp), 'diocese read as an area: ' + sharp);

  // 10. the shipped territories (OpenHistoricalMap): "Schwaben" reaches the outline of the Duchy of Swabia
  step = '10 atlas of territories';
  await page.click('[data-pack=ohm-territories] input');
  await page.waitForFunction(() => /outlines on/.test(document.querySelector('[data-pack=ohm-territories]')?.textContent ?? ''), { timeout: 20000 });
  await page.$eval('[data-testid=place-input]', (e) => { e.value = 'Schwaben'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Duchy of Swabia \(area/.test(document.body.textContent), { timeout: 8000 });
  // a city name stays a city even though a county carries it
  await page.$eval('[data-testid=place-input]', (e) => { e.value = 'Toulouse'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Toulouse \(point/.test(document.body.textContent), { timeout: 8000 });
  // Wikidata search: only the button asks; the answers are made up here, so the test sends nothing
  step = 'wikidata search';
  const asked = [];
  const answer = (req) => {
    const url = req.url();
    if (!url.startsWith('https://www.wikidata.org/')) return void req.continue();
    asked.push(url);
    const body = url.includes('wbsearchentities') ? { search: [{ id: 'Q1' }] } : { entities: { Q1: {
      labels: { en: { value: 'Test Atlantis' } }, descriptions: { en: { value: 'a made-up town' } }, sitelinks: {},
      claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 47, longitude: 8 } } } }] } } } };
    void req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  };
  await page.setRequestInterception(true);
  page.on('request', answer);
  await page.$eval('[data-testid=place-input]', (e) => { e.value = 'möglicherweise Atlantis'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(asked.length === 0, 'typing must not ask Wikidata');
  await page.click('[data-testid=wd-search]');
  await page.waitForSelector('[data-testid=wd-results] button', { timeout: 8000 });
  expect(asked[0]?.includes('search=Atlantis&'), 'searched name: ' + asked[0]);
  await page.click('[data-testid=wd-results] button');
  await openMore();
  await page.waitForFunction(() => document.querySelector('[data-testid=place-label]')?.value === 'Test Atlantis', { timeout: 8000 });
  page.off('request', answer);
  await page.setRequestInterception(false);

  // 11. the list reads places and dates too: a name that is not in the text still finds the source, and so does a year
  step = '11 list search';
  await page.goto(BASE + '/#/sources', { waitUntil: 'networkidle0' });
  const listSigles = () => page.$$eval('table tbody tr td.siglum', (tds) => tds.map((t) => t.textContent.trim()));
  const search = async (q) => {
    await page.$eval('.sources-search', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, q);
    await new Promise((r) => setTimeout(r, 300));
    return listSigles();
  };
  const byName = await search('Ratisbona');
  expect(byName.length === 1 && byName[0] === 'Reg', 'a Latin name finds Regensburg: ' + byName);
  const byYear = await search('1290');
  expect(byYear.includes('Reg') && !byYear.includes('Koe'), 'a year finds the sources dated around it: ' + byYear);
  const byCentury = await search('13. Jh.');
  expect(byCentury.includes('Reg') && byCentury.includes('Koe'), 'a century finds its sources: ' + byCentury);

  // 12. the source page shows the reading under place and date, with a small map and a link to the map view
  step = '12 source page';
  await page.goto(BASE + '/#/source/src2', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.source-header-right button', { timeout: 15000 });
  await page.click('.source-header-right button');
  await page.waitForSelector('[data-testid=spd-place]', { timeout: 10000 });
  expect((await text('[data-testid=spd-place]')).startsWith('Regensburg'), 'the source page reads the place: ' + await text('[data-testid=spd-place]'));
  expect((await page.$('[data-testid=mini-map]')) !== null, 'the source page shows a small map');
  await page.click('[data-testid=spd-map-link]');
  await page.waitForSelector('g.mark.sel', { timeout: 15000 });
  expect((await page.$eval('g.mark.sel', (g) => g.getAttribute('data-sigle'))) === 'Reg', 'the link selects the source on the map');

  // 13. a layer of church provinces, chosen with the button on the map, is drawn over the land on both maps, can be
  //     drawn more weakly, and is still there after a reload
  step = '13 map layer';
  const drawn = (sel) => page.$eval(sel, (c) => c.toDataURL());
  const redrawn = async (sel, act) => {
    const before = await drawn(sel);
    await act();
    await page.waitForFunction((s, b) => document.querySelector(s)?.toDataURL() !== b, { timeout: 8000 }, sel, before);
  };
  // the panel of the button on the map that is shown; it stays open while a layer is chosen
  const openLayers = async () => {
    await page.click('[data-testid=layers-button]');
    await page.waitForSelector('[data-testid=layers-panel]');
  };
  await new Promise((r) => setTimeout(r, 500)); // the view settles on the selected source
  await openLayers();
  await redrawn('.lab-map canvas', () => page.click('[data-testid=layer-shepherd]'));
  await page.waitForSelector('[data-testid=layer-strength]');
  // the pointer over an area names it and its neighbours
  const middle = await page.$eval('.lab-map canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(2, 2);
  await redrawn('.lab-map canvas', () => page.mouse.move(middle.x, middle.y, { steps: 3 }));
  await redrawn('.lab-map canvas', () => page.mouse.move(2, 2, { steps: 3 }));
  await redrawn('.lab-map canvas', () => page.$eval('[data-testid=layer-strength]', (e) => { e.value = '20'; e.dispatchEvent(new Event('input', { bubbles: true })); }));
  await page.click('[data-testid=show-signs]');
  await page.waitForSelector('[data-testid=signs-stage] canvas');
  await new Promise((r) => setTimeout(r, 500));
  await openLayers();
  await redrawn('[data-testid=signs-stage] canvas', () => page.click('[data-testid=layer-none]'));
  await redrawn('[data-testid=signs-stage] canvas', () => page.click('[data-testid=layer-stanford]'));
  // the layer with years stands at a year, which the slider changes
  await redrawn('[data-testid=signs-stage] canvas', () => page.$eval('[data-testid=layer-year]', (e) => { e.value = '1350'; e.dispatchEvent(new Event('input', { bubbles: true })); }));
  expect((await page.$eval('[data-testid=layer-year-text]', (e) => e.textContent.trim())) === 'Year 1350', 'the year set by hand is shown');
  // places are switched on group by group; the panel says where they are from
  expect((await page.$('[data-testid=places-sources]')) === null, 'no source note without places');
  await redrawn('[data-testid=signs-stage] canvas', () => page.click('[data-testid=places-seats]'));
  expect((await page.$eval('[data-testid=places-sources]', (e) => e.textContent)).includes('not checked'), 'the panel says that Wikidata is not checked');
  await redrawn('[data-testid=signs-stage] canvas', () => page.click('[data-testid=places-abbeys]'));
  await redrawn('[data-testid=signs-stage] canvas', () => page.$eval('[data-testid=places-strength]', (e) => { e.value = '30'; e.dispatchEvent(new Event('input', { bubbles: true })); }));
  // the manuscript dots can be coloured by a category, with a legend
  expect((await page.$('[data-testid=colour-legend]')) === null, 'no legend for black dots');
  await page.select('[data-testid=colour-by]', 'century');
  await page.waitForSelector('[data-testid=signs-stage] [data-testid=colour-legend]');
  // the borders of today are not drawn unless asked for
  expect(!(await page.$eval('[data-testid=layer-borders]', (e) => e.checked)), 'modern borders are off at first');
  await redrawn('[data-testid=signs-stage] canvas', () => page.click('[data-testid=layer-borders]'));
  await page.keyboard.press('Escape');
  expect((await page.$('[data-testid=layers-panel]')) === null, 'Escape closes the layer panel');
  page.once('dialog', (d) => d.accept()); // the reminder about unsaved work
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=layers-button]', { timeout: 15000 });
  await openLayers();
  expect(await page.$eval('[data-testid=layer-stanford]', (e) => e.checked), 'the layer is remembered');
  expect((await page.$eval('[data-testid=layer-strength]', (e) => e.value)) === '20', 'its strength is remembered');
  expect(await page.$eval('[data-testid=layer-borders]', (e) => e.checked), 'the modern borders are remembered');
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('monodi_lab_layout'))).layerYear === 1350, 'the year set by hand is remembered');
  expect(await page.$eval('[data-testid=places-seats]', (e) => e.checked), 'the places are remembered');
  expect((await page.$eval('[data-testid=places-strength]', (e) => e.value)) === '30', 'their strength is remembered');
  expect((await page.$('.lab-map [data-testid=colour-legend]')) !== null, 'the colouring is remembered');
  // the address still selects a source, whose year the layer follows instead
  const followed = await page.$eval('[data-testid=layer-year-text]', (e) => e.textContent.trim());
  expect(/[?&]source=/.test(await page.evaluate(() => location.hash)) && followed !== 'Year 1350', `the layer follows the selected source (${followed})`);
} catch (e) {
  problems.push(`${step}: ${String(e).split('\n')[0]}`);
  if (process.env.LAB_SHOT) await page.screenshot({ path: process.env.LAB_SHOT, fullPage: true });
}

await browser.close();
for (const p of problems) console.log('FAIL', p);
if (!problems.length) console.log('ok   place-and-date lab: read, accept, save, filter, set by hand');
process.exit(problems.length ? 1 : 0);
