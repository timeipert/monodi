// "Signs" view of Sources → "Map & time": which pictures it finds for sign snippets, in a real browser.
// What it checks (all on drawn test pictures, no network):
//  - a page list of openings (canvas label "017v-017r"): a line made on the Neume Viewer's scan is found by the scan's label,
//    and a folio that names one leaf of the opening ("17r") is found on it;
//  - a pattern whose first snippet is on a page that is not in the page list still shows the picture of the next one;
//  - a pattern whose snippets are all on pages that are not in the page list shows a marked tile (`.sv-unplaced`), not an empty one,
//    and the heading names the manuscripts whose page list is missing;
//  - a line made from a screenshot (a picture kept on this computer, no page list) shows that picture.
// Needs a dev server (npm start, port 4299) or pass --url. Fresh headless-Chrome profile, never touches your data.
// Run: node scripts/signs-pictures-e2e.mjs [--url http://localhost:4299]
import puppeteer from 'puppeteer';

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const BASE = urlIdx >= 0 ? args.splice(urlIdx, 2)[1] : 'http://localhost:4299';

const drawing = (colour) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="200"><rect width="1000" height="200" fill="${colour}"/><circle cx="200" cy="100" r="14"/></svg>`);
const json = (o) => 'data:application/json,' + encodeURIComponent(JSON.stringify(o));
// two canvases, each an opening: the first is a decoy, the sign is on the second
const openings = json({ sequences: [{ canvases: [
  { '@id': 'urn:o0', label: '016v-016r', width: 1000, height: 200, images: [{ resource: { '@id': drawing('#e8c9c9') } }] },
  { '@id': 'urn:o1', label: '017v-017r', width: 1000, height: 200, images: [{ resource: { '@id': drawing('#c9e8c9') } }] },
] }] });
const broken = 'data:application/json,' + encodeURIComponent('{ this is not a page list');

const region = (id, folioLabel, extra = {}) => ({ id, name: 'Line 6', points: '0,0 100,0 100,100 0,100', folio: '', folioLabel, ...extra });
const item = (id, regionId, pattern) => ({ id, regionId, pattern, points: '18,40 22,40 22,60 18,60' });
const base = (i, sigle, extra) => ({
  id: 'src' + i, quellensigle: sigle, herkunftsregion: '', herkunftsort: 'Limoges', herkunftsinstitution: '', ordenstradition: '', quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung: '11. Jh', ...extra,
});
const sources = [
  // the first snippet of "*" (folio 1r, which sorts first) is on a page that is not in the list; the second is on the opening "17" (by the scan's label)
  base(0, 'Opn', { iiifManifestUrl: openings,
    annotationRegions: [region('r0a', '1r'), region('r0b', '17r', { canvasLabel: '017v-017r' }), region('r0c', '16v')],
    annotationItems: [item('i0a', 'r0a', '*'), item('i0b', 'r0b', '*'), item('i0c', 'r0c', '[*u]')] }),
  // every snippet is on a page that the list does not have
  base(1, 'Lost', { iiifManifestUrl: openings, annotationRegions: [region('r1a', '99r')], annotationItems: [item('i1a', 'r1a', '*')] }),
  // a line made from a screenshot: no page list, the picture is kept on this computer
  base(2, 'Shot', { annotationRegions: [region('r2a', '4r')], annotationItems: [item('i2a', 'r2a', '*')] }),
  // a page list that cannot be read
  base(3, 'Bad', { iiifManifestUrl: broken, annotationRegions: [region('r3a', '1r')], annotationItems: [item('i3a', 'r3a', '*')] }),
];
const strips = { src2: { r2a: drawing('#c9c9e8') } };

const problems = [];
const expect = (cond, msg) => { if (!cond) problems.push(msg); };
const IGNORE = /Permissions policy violation|favicon|Failed to load resource|the page list|manifest/i;

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1400, height: 1100 });
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e)));
const click = async (sel) => { await page.$eval(sel, (e) => e.click()); await new Promise((r) => setTimeout(r, 400)); };

try {
  await page.goto(BASE + '/#/sources', { waitUntil: 'networkidle0' });
  await page.evaluate(async (sources, strips) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('monodi-light');
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('monodi_data')) r.result.createObjectStore('monodi_data'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const put = (k, v) => new Promise((res, rej) => { const tx = db.transaction('monodi_data', 'readwrite'); tx.objectStore('monodi_data').put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    await put('monodi_sources', sources); await put('monodi_documents', []);
    await put('monodi_notes_index', []); await put('monodi_notes_migrated_v1', true); await put('monodi_settings', {});
    for (const [id, images] of Object.entries(strips)) await put('monodi_notation_strip_images_' + id, images);
    db.close();
  }, sources, strips);

  await page.goto(BASE + '/#/sources?view=lab', { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=show-signs]', { timeout: 20000 });
  await click('[data-testid=show-signs]');
  await page.waitForSelector('[data-testid=signs-node]', { timeout: 20000 });
  await click('[data-testid=signs-all]');           // all four manuscripts of Limoges, side by side
  await page.waitForSelector('[data-testid=signs-compare-row]', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 1200));    // the page lists and the kept pictures are read after the first drawing

  // one row of the table per manuscript: the cells of its patterns "*" and "[*u]" (the chips are in the order of the table)
  const rows = await page.$$eval('[data-testid=signs-compare-row]', (trs) => trs.map((tr) => ({
    sigle: tr.querySelector('th a').textContent.trim(),
    cells: [...tr.querySelectorAll('td .sv-tile')].map((t) => ({
      none: t.classList.contains('none'),
      unplaced: !!t.querySelector('.sv-unplaced'),
      image: (t.querySelector('.sv-bg')?.style.backgroundImage ?? '') + (t.querySelector('img')?.src ?? ''),
    })),
  })));
  const row = (s) => rows.find((r) => r.sigle === s);
  const colour = (cell, hex) => decodeURIComponent(cell.image).includes(hex);
  const shown = rows.map((r) => r.sigle).sort().join(',');
  expect(shown === 'Bad,Lost,Opn,Shot', 'four manuscripts: ' + shown);

  const opn = row('Opn'), lost = row('Lost'), shot = row('Shot');
  if (opn) {
    const [star, u] = opn.cells.length === 2 ? opn.cells : [];
    // the pattern chips decide the column order: find "*" by its content instead of by position
    const star2 = opn.cells.find((c) => colour(c, '#c9e8c9'));
    expect(!!star2, 'Opn: the pattern "*" shows the opening of the scan label 017v-017r (green), not the empty tile: ' + JSON.stringify(opn.cells.map((c) => c.image.slice(0, 40))));
    expect(opn.cells.some((c) => colour(c, '#e8c9c9')), 'Opn: "[*u]" on "16v" is found on the first opening (red)');
    expect(!opn.cells.some((c) => c.unplaced), 'Opn: no tile is marked unplaced');
  } else problems.push('no row for Opn');
  if (lost) expect(lost.cells.some((c) => c.unplaced), 'Lost: a snippet whose page is not in the list shows a marked tile');
  if (shot) expect(shot.cells.some((c) => colour(c, '#c9c9e8')), 'Shot: the picture kept on this computer is shown (blue)');

  if (process.env.SHOT) await (await page.$('[data-testid=signs-compare]')).screenshot({ path: process.env.SHOT });
  const failed = await page.$eval('[data-testid=signs-failed]', (e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
  expect(/1 page list \(IIIF manifests\) could not be loaded.*: Bad\./.test(failed), 'the heading names the manuscript whose page list is broken: "' + failed + '"');
} catch (e) {
  problems.push(String(e?.stack ?? e));
} finally {
  await browser.close();
}

if (problems.length) { console.error('signs-pictures-e2e FAILED:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('signs-pictures-e2e ok');
