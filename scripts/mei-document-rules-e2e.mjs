// End-to-end check of the simple form of the dialog "MEI attributes" (shapes, flags, "Apply to", "More" closed by default) with
// click counts, and of the scope: a rule for "all notes in this line that are ..." is made in the dialog, stored in the open
// document (RootContainer.meiRules), listed in the dialog again and deleted there.
// Fails on any console error or uncaught exception.
// Run: node scripts/mei-document-rules-e2e.mjs [--url http://localhost:4299] [--shot <file.png>]  (--shot saves a picture of the dialog)
import puppeteer from 'puppeteer';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedWorkspace } from './lib/e2e-common.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const BASE = urlIdx >= 0 ? args[urlIdx + 1] : 'http://localhost:4299';
const shotIdx = args.indexOf('--shot');
const SHOT = shotIdx >= 0 ? args[shotIdx + 1] : undefined;
const dir = join(here, '../src/app/testdata');
const root = JSON.parse(readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('Abb_7') && f.endsWith('.json'))), 'utf8'));
const IGNORE = /Permissions policy violation|favicon|Failed to load resource.*(404|net::ERR)/i;

const problems = [];
const fail = (m) => problems.push(m);
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1400, height: 1000 });
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => fail('pageerror: ' + String(e).slice(0, 200)));

const clickByText = async (selector, text) => {
  const ok = await page.evaluate((selector, text) => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.textContent.trim().startsWith(text));
    if (!el) return false; el.click(); return true;
  }, selector, text);
  if (!ok) fail(`no ${selector} starting with "${text}"`);
  await tick(300);
  return ok;
};
/** Context-menu entries react to a real mouse press, not to element.click(). */
const clickMenu = async (text) => {
  const h = await page.evaluateHandle((text) => [...document.querySelectorAll('.custom-context-menu .menu-item')].find((e) => e.textContent.trim().startsWith(text)), text);
  const el = h.asElement();
  if (!el) { fail(`no menu entry starting with "${text}"`); return false; }
  const b = await el.boundingBox();
  await page.mouse.click(b.x + 20, b.y + b.height / 2);
  await tick(400);
  return true;
};
/** The attributes set by hand on notes, one entry per note that has any. */
const handAttrs = () => page.evaluate(() => [...document.querySelectorAll('app-notes')].flatMap((el) => (window.ng.getComponent(el).model.notes?.spaced ?? []).flatMap((s) => s.nonSpaced.flatMap((g) => g.grouped.filter((n) => n.meiAttrs).map((n) => n.meiAttrs)))));
const documentRules = () => page.evaluate(() => window.ng.getComponent(document.querySelector('app-document')).cont.meiRules ?? null);
const openDialog = async () => {
  const target = await page.evaluateHandle(() => document.querySelector('app-notes g[style*="opacity"]'));
  const box = await target.asElement()?.boundingBox();
  if (!box) { fail('no note found to right-click'); return false; }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await page.waitForSelector('.custom-context-menu', { timeout: 5000 });
  await clickMenu('MEI attributes');
  await clickMenu('On this note');
  await page.waitForSelector('app-mei-annotation-dialog', { timeout: 5000 });
  await tick(500);
  return true;
};

try {
  await page.goto(BASE + '/#/sources', { waitUntil: 'networkidle0' });
  await seedWorkspace(page, [{ id: 'doc-1', label: 'Abb 7-12r-1', incipit: 'Gratuletur omnis caro', genre1: 'Antiphon', root }], {});
  await page.goto(BASE + '/#/document/src1/doc-1', { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('app-notes', { timeout: 30000 });
  await tick(1000);

  // Task 1: set a shape on one note. Limit: 3 clicks once the dialog is open (shape, Apply).
  if (await openDialog()) {
    if (await page.$('[data-testid="mei-more-body"]')) fail('"More attributes and options" must start closed for a note without other attributes');
    if (!(await page.$('[data-testid="mei-shapes"]'))) fail('the simple form shows no shapes');
    let clicks = 0;
    await page.evaluate(() => document.querySelector('button.mei-shape-btn[title="tilt=\\"s\\""]').click()); clicks++;
    await tick(150);
    await clickByText('app-mei-annotation-dialog button', 'Apply'); clicks++;
    await tick(400);
    if (clicks > 3) fail(`setting a shape took ${clicks} clicks`);
    const hand = await handAttrs();
    if (JSON.stringify(hand) !== JSON.stringify([{ tilt: 's' }])) fail('the shape was not stored on the note: ' + JSON.stringify(hand));
  }

  // Task 2: a rule for "all notes in this line with this pitch". Limit: 5 clicks (line, pitch, shape, Apply).
  if (await openDialog()) {
    await page.waitForSelector('[data-testid="mei-scope"]', { timeout: 5000 }).catch(() => fail('the dialog offers no "Apply to" buttons'));
    let clicks = 0;
    await page.evaluate(() => document.querySelector('[data-scope="line"]').click()); clicks++;
    await tick(200);
    await page.select('#meiLike', 'pitch'); clicks++;
    await tick(200);
    await page.evaluate(() => document.querySelector('button.mei-shape-btn[title="curve=\\"a\\""]').click()); clicks++;
    await tick(300);
    if (await page.$('[data-testid="mei-more-body"]')) fail('"More" opened by itself although nothing in it was set');
    const sentence = await page.$eval('[data-testid="mei-scope-sentence"]', (e) => e.textContent.trim());
    if (!/^For every note where line id is ".+" and pitch is ".+": set @curve = "a"\.$/.test(sentence)) fail('unexpected rule sentence: ' + sentence);
    const count = await page.$eval('[data-testid="mei-scope-count"]', (e) => e.textContent).catch(() => '');
    if (!/Reaches [1-9]\d* notes? in this document/.test(count)) fail('the rule reaches no notes: ' + count.trim());
    if (SHOT) await (await page.$('app-mei-annotation-dialog'))?.screenshot({ path: SHOT });
    await clickByText('app-mei-annotation-dialog button', 'Apply'); clicks++;
    await tick(500);
    if (clicks > 5) fail(`the rule for a line took ${clicks} clicks`);
    const stored = await documentRules();
    if (!stored || stored.length !== 1) fail('the document holds no rule after Apply: ' + JSON.stringify(stored));
    else if (stored[0].set.curve !== 'a' || !stored[0].conditions.some((c) => c.field === 'line.uuid')) fail('the stored rule is wrong: ' + JSON.stringify(stored[0]));
    const hand = await handAttrs();
    if (JSON.stringify(hand) !== JSON.stringify([{ tilt: 's' }])) fail('a rule must not change the attributes set by hand: ' + JSON.stringify(hand));
  }

  // The dialog opens "More" by itself when a rule is stored, lists it, and a rule can be deleted there.
  if (await openDialog()) {
    if (!(await page.$('[data-testid="mei-more-body"]'))) fail('"More" must open by itself when the document holds a rule');
    const rows = await page.$$eval('[data-testid="mei-document-rule"]', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    if (rows.length !== 1 || !/Set @curve on a note with pitch .+ in this line/.test(rows[0])) fail('the stored rule is not listed in the dialog: ' + JSON.stringify(rows));
    await page.evaluate(() => document.querySelector('[data-testid="mei-document-rule"] button').click());
    await tick(200);
    await clickByText('app-mei-annotation-dialog button', 'Apply');
    await tick(500);
    const after = await documentRules();
    if (after) fail('the rule is still stored after it was deleted: ' + JSON.stringify(after));
  }
} catch (e) {
  fail('exception: ' + String(e).slice(0, 300));
}

await browser.close();
if (problems.length > 0) { console.error('FAILED\n' + problems.map((p) => ' - ' + p).join('\n')); process.exit(1); }
console.log('MEI document rules e2e: OK');
