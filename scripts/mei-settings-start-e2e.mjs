// End-to-end check of the start page of the MEI settings: the list of sections with their real content, the breadcrumb instead
// of tab bars, "changed from the default" and the reset, with click counts (each task has a limit, so a later change that makes a
// task longer fails the check). Fails on any console error or uncaught exception.
// Run: node scripts/mei-settings-start-e2e.mjs [--url http://localhost:4299] [--shot <file.png>]
import puppeteer from 'puppeteer';

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const BASE = urlIdx >= 0 ? args[urlIdx + 1] : 'http://localhost:4299';
const shotIdx = args.indexOf('--shot');
const SHOT = shotIdx >= 0 ? args[shotIdx + 1] : undefined;
const IGNORE = /Permissions policy violation|favicon|Failed to load resource.*(404|net::ERR)/i;
const ROWS = ['structure', 'levels', 'elements', 'header', 'flags', 'patterns', 'rules', 'schema'];

const problems = [];
const fail = (m) => problems.push(m);
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1400, height: 1000 });
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => fail('pageerror: ' + String(e).slice(0, 200)));

let clicks = 0;
/** One click on the element; counted. */
const click = async (selector) => {
  const ok = await page.evaluate((selector) => { const el = document.querySelector(selector); if (!el) return false; el.click(); return true; }, selector);
  if (!ok) fail(`nothing to click: ${selector}`);
  clicks++;
  await tick(250);
  return ok;
};
const text = (selector) => page.$eval(selector, (e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
const count = () => text('[data-testid="mei-start-count"]');
/** Picks an option of a select by position (Angular's [ngValue] options have ids, not the values, as DOM values); counted as one click. */
const pick = async (selector, index) => {
  const ok = await page.evaluate((selector, index) => {
    const el = document.querySelector(selector); if (!el) return false;
    el.selectedIndex = index; el.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }, selector, index);
  if (!ok) fail(`nothing to select in: ${selector}`);
  clicks++;
  await tick(250);
};
const limit = (task, max) => { if (clicks > max) fail(`${task} took ${clicks} clicks (limit ${max})`); clicks = 0; };

try {
  await page.goto(BASE + '/#/settings?tab=mei', { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="mei-start"]', { timeout: 30000 });

  // The list replaces the tab bars.
  if (await page.$('.mei-tabs, .mei-subtabs')) fail('the old tab bars are still there');
  const rows = await page.$$eval('[data-row]', (e) => e.map((x) => x.getAttribute('data-row')));
  if (JSON.stringify(rows) !== JSON.stringify(ROWS)) fail('unexpected rows: ' + rows.join(', '));
  if (!/\b0 of 5 changed from the default$/.test(await count())) fail('a fresh profile must show "0 of 5 changed": ' + (await count()));
  const levels = await text('[data-row="levels"]');
  if (!/<syllable>.*<neume>.*<nc>/.test(levels)) fail('the element names are not listed: ' + levels);
  if (SHOT) await page.screenshot({ path: SHOT, fullPage: false });

  // Task: open any section and come back: 2 clicks.
  for (const row of ROWS) {
    await click(`[data-row="${row}"]`);
    if (!(await page.$('[data-testid="mei-crumbs"]'))) fail(`opening "${row}" shows no breadcrumb`);
    await click('[data-testid="mei-back"]');
    if (!(await page.$('[data-testid="mei-start"]'))) fail(`the back link of "${row}" did not return to the list`);
    limit(`open "${row}" and go back`, 2);
  }

  // Task: change the header level and see it counted: 4 clicks (row, level, back, plus one spare).
  await click('[data-row="header"]');
  await pick('#headerLevelSelect', 1);
  await click('[data-testid="mei-back"]');
  limit('change the header level', 4);
  if (!/\b1 of 5 changed from the default$/.test(await count())) fail('after the change the list must show "1 of 5 changed": ' + (await count()));
  if (!(await page.$('[data-row="header"] [data-testid="mei-changed"]'))) fail('the header row carries no "changed" mark');
  if (await page.$('[data-row="structure"] [data-testid="mei-changed"]')) fail('only the header row may be marked');

  // Task: reset the row: 2 clicks (arm, confirm).
  await click('[data-row="header"] [data-testid="mei-row-reset"]');
  await click('[data-row="header"] [data-testid="mei-row-reset"]');
  limit('reset a row', 2);
  if (!/\b0 of 5 changed from the default$/.test(await count())) fail('after the reset the list must show "0 of 5 changed": ' + (await count()));

  // Reset from inside the section: 2 clicks.
  await click('[data-row="header"]');
  await pick('#headerLevelSelect', 2);
  if (!(await page.$('[data-testid="mei-section-reset"]'))) fail('a changed section offers no reset');
  await click('[data-testid="mei-section-reset"]');
  await click('[data-testid="mei-section-reset"]');
  if (await page.$('[data-testid="mei-section-reset"]')) fail('the section is still marked as changed after the reset');
  await click('[data-testid="mei-back"]');
  clicks = 0;

  // Task 3: "set tilt on every G4" from a template: row, New rule, template, Create = 4 clicks and no typing at all, because the
  // template starts with that example (limit 5 clicks plus one typed value).
  await click('[data-row="rules"]');
  await click('[data-testid="mei-new-rule"]');
  await click('[data-template="pitch-attribute"]');
  await click('[data-testid="mei-template-create"]');
  limit('add a rule from a template', 5);
  const ruleText = await text('app-mei-rules-panel');
  if (!/tilt="s" on G4/.test(ruleText)) fail('the rule from the template is not in the list: ' + ruleText.slice(0, 200));
  if (!/Matches\s+\d+\s+place/.test(ruleText)) fail('the rule shows no match count');
  await click('[data-testid="mei-back"]'); clicks = 0;
  if (!/tilt="s" on G4/.test(await text('[data-row="rules"]'))) fail('the start page does not list the new rule: ' + (await text('[data-row="rules"]')));

  // Task 4: add a standard flag: row, + virga = 2 clicks (limit 3).
  await click('[data-row="flags"]');
  const virga = await page.evaluate(() => { const b = [...document.querySelectorAll('app-mei-mapping-editor button')].find((e) => /^\+\s*virga$/i.test(e.textContent.trim())); if (!b) return false; b.click(); return true; });
  if (!virga) fail('no "+ virga" standard flag button'); else clicks++;
  await tick(250);
  limit('add a standard flag', 3);
  await click('[data-testid="mei-back"]'); clicks = 0;
  if (!/Virga/.test(await text('[data-row="flags"]'))) fail('the start page does not list the flag: ' + (await text('[data-row="flags"]')));

  // Task: a common shape in 2 clicks (row, + Torculus); it is listed with its @type.
  await click('[data-row="patterns"]');
  await click('[data-shape="torculus"]');
  limit('add a common shape', 2);
  await click('[data-testid="mei-back"]'); clicks = 0;
  if (!/\[\*ud\]/.test(await text('[data-row="patterns"]'))) fail('the start page does not list the shape: ' + (await text('[data-row="patterns"]')));

  // Task: switch the preset in 1 select; the page then compares with that preset (0 changed) and the profile list keeps the old one.
  await pick('[data-testid="mei-preset"]', 2);
  limit('switch the preset', 1);
  if (!/Neumes|Premensural/.test(await count()) || !/\b0 of 5 changed from its preset$/.test(await count())) fail('after the preset switch the list must compare with the preset: ' + (await count()));

  // "Preview a note" opens "What is written?".
  await click('[data-testid="mei-preview-note"]');
  if ((await text('[data-testid="mei-crumb"]')) !== 'What is written?') fail('"Preview a note" did not open "What is written?"');
} catch (e) {
  fail('exception: ' + String(e).slice(0, 300));
}

await browser.close();
if (problems.length > 0) { console.error('FAILED\n' + problems.map((p) => ' - ' + p).join('\n')); process.exit(1); }
console.log('MEI settings start page e2e: OK');
