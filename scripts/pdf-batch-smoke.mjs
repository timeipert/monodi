// Smoke test of scripts/export-pdf-batch.mjs: writes a small Monodi folder (one source, a trope and the antiphon it names
// as its related document), runs the exporter with a job file and without, and checks the PDF and its report.
// No browser, no network.
//   node scripts/pdf-batch-smoke.mjs          (also: npm run test:pdf-batch)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'export-pdf-batch.mjs');
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const note = (base, octave) => ({ uuid: uuid(), noteType: 'Normal', base, octave, liquescent: false, focus: false });
const syllable = (text, groups) => ({ kind: 'Syllable', uuid: uuid(), text, syllableType: 'Normal', notes: { spaced: groups.map((g) => ({ nonSpaced: [{ grouped: g }] })) } });
const root = (words) => ({ kind: 'RootContainer', uuid: uuid(), comments: [], documentType: 'Level2', children: [
  { kind: 'FormteilContainer', uuid: uuid(), data: [], children: [{ kind: 'ZeileContainer', uuid: uuid(), children: words.map((w) => syllable(w, [[note('G', 4)], [note('A', 4)]])) }] }] });

const tmp = mkdtempSync(join(tmpdir(), 'pdf-smoke-'));
let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.error('FAIL: ' + message); } else console.log('ok:   ' + message); };
const run = (args) => execFileSync('node', [script, ...args, '--quiet'], { stdio: 'pipe' });
const report = (pdf) => JSON.parse(readFileSync(pdf.replace(/\.pdf$/, '.report.json'), 'utf8'));
const docLines = (r) => r.outline.filter((o) => o.depth === 2).map((o) => o.label.split(' | ')[0]);
try {
  const input = join(tmp, 'in');
  // the antiphon comes first in the source; the trope names it in relation_target
  const chants = [
    ['a-1', 'Smoke 1-1-1', 'Antiphon', 'Puer natus', {}, ['Pu-', 'er', 'na-', 'tus']],
    ['t-1', 'Smoke 1-5-1', 'Tropus', 'Hodie cantandus', { relation_target: 'Smoke 1-1-1', Band_Genre: 'Tropus' }, ['Ho-', 'di-', 'e']],
  ];
  mkdirSync(join(input, 'Smoke 1'), { recursive: true });
  writeFileSync(join(input, 'Smoke 1', 'meta.json'), JSON.stringify({ id: 'Smoke 1', quellensigle: 'Smoke 1', herkunftsort: 'Testort' }));
  for (const [id, dok, genre, incipit, extra, words] of chants) {
    mkdirSync(join(input, 'Smoke 1', id), { recursive: true });
    writeFileSync(join(input, 'Smoke 1', id, 'meta.json'), JSON.stringify({ id, quelle_id: 'Smoke 1', dokumenten_id: dok, gattung1: genre, textinitium: incipit, additionalData: extra }));
    writeFileSync(join(input, 'Smoke 1', id, 'data.json'), JSON.stringify(root(words)));
  }

  // defaults: no job file
  const plain = join(tmp, 'plain.pdf');
  run(['--dir', input, '--out', plain]);
  check(existsSync(plain) && readFileSync(plain).subarray(0, 5).toString() === '%PDF-', 'a PDF without a job file');
  const r0 = report(plain);
  check(r0.documents === 2 && r0.pages >= 2, `report: 2 documents on ${r0.pages} pages`);
  check(r0.documentPages.length === 2 && r0.documentPages.every((e) => e.page >= 1 && e.page <= r0.pages) && r0.documentPages.some((e) => e.id === 'Smoke 1-1-1'),
    'report: the start page of every document (documentPages, by dokumenten_id)');
  check(docLines(r0).join(',') === 'Smoke 1-5-1,Smoke 1-1-1', 'the related antiphon stands behind its trope (relation_target read from additionalData)');

  // a job file: cover, relation type with a heading, order
  const job = join(tmp, 'job.json');
  writeFileSync(job, JSON.stringify({
    title: 'Smoke volume', cover: 'plain', coverGroup: 'Band 1',
    settings: { relationTypes: [{ name: 'Primärgesang', suffix: 'P', heading: 'Primärgesänge' }] },
    options: { countFrontPages: true, arrangeRelated: true },
    order: ['t-1', 'a-1'],
  }));
  const withJob = join(tmp, 'job.pdf');
  run(['--dir', input, '--out', withJob, '--job', job]);
  const r1 = report(withJob);
  check(r1.frontPages >= 2 && r1.pages > r0.pages, `cover and title page in front (${r1.frontPages} front pages)`);
  check(docLines(r1).join(',') === 'Smoke 1-5-1,Smoke 1-1-1', 'with a job file the antiphon still follows its trope (section of the relation type)');

  // without arranging: the order of the job file
  writeFileSync(job, JSON.stringify({ options: { arrangeRelated: false }, order: ['a-1', 't-1'] }));
  const flat = join(tmp, 'flat.pdf');
  run(['--dir', input, '--out', flat, '--job', job]);
  check(docLines(report(flat)).join(',') === 'Smoke 1-1-1,Smoke 1-5-1', 'arrangeRelated false keeps the order of the job file');

  // the settings of a printed volume: front pages, parts of running text, chapter title from a source field, source
  // description and notation documentation as Markdown, parts in the order of the book
  writeFileSync(join(input, 'Smoke 1', 'meta.json'), JSON.stringify({ id: 'Smoke 1', quellensigle: 'Smoke 1', herkunftsort: 'Testort',
    beschreibung: '## Smoke 1\n\nA test source.', notationsdokumentation: 'Neumes of the **test** source.', additionalData: { Kapiteltitel: 'Chapter by origin' } }));
  writeFileSync(job, JSON.stringify({
    title: 'Smoke volume', cover: 'plain', coverPages: ['plain', 'plain'],
    textParts: { front: [{ title: 'Notes on use', markdown: 'How to read the volume.' }, { title: 'Introduction', markdown: '*Placeholder.*' }],
      back: [{ title: 'Literature', markdown: '- A book' }] },
    settings: { pdfChapterTitleField: 'Kapiteltitel', pdfPartOrder: ['descriptions', 'notation', 'apparatus'], pdfNotationMarkdownField: 'notationsdokumentation',
      pdfLanguage: 'de' },
    options: { countFrontPages: true, sourceDescriptions: true, notationDocumentation: true, apparatus: true },
  }));
  const book = join(tmp, 'book.pdf');
  run(['--dir', input, '--out', book, '--job', job]);
  const r2 = report(book);
  const top = r2.outline.filter((o) => o.depth === 0).map((o) => o.label);
  check(r2.frontPages >= 4, `cover and two further front pages before the contents (${r2.frontPages} front pages)`);
  check(top.indexOf('Notes on use') >= 0 && top.indexOf('Notes on use') < top.indexOf('Introduction') && top.indexOf('Introduction') < top.indexOf('Edition'),
    'front parts of running text before the edition: ' + top.join(' / '));
  check(top.indexOf('Die Quelle') > top.indexOf('Edition') && top.indexOf('Die Quelle') < top.indexOf('Die Notationen')
    && top.indexOf('Literature') === top.length - 1, 'parts in the order of pdfPartOrder, back text last (German labels; one source: "Die Quelle")');
  check(r2.outline.some((o) => o.label.includes('Chapter by origin')), 'the chapter is named by the source field of pdfChapterTitleField');

  // facing pages with `pdfRectoStarts`: the front pages come to an even number (cover, one further page, contents = 3, so a blank one is
  // added) and every main part starts on a right-hand (odd) page; the pages left empty are blank
  writeFileSync(job, JSON.stringify({
    title: 'Smoke volume', cover: 'plain', coverPages: ['plain'],
    textParts: { front: [{ title: 'Notes on use', markdown: 'How to read the volume.' }, { title: 'Introduction', markdown: '*Placeholder.*' }],
      back: [{ title: 'Literature', markdown: '- A book' }, { title: 'Registers', markdown: '- A chant' }] },
    settings: { pdfChapterTitleField: 'Kapiteltitel', pdfPartStyle: 'volume', pdfMirrorMargins: true, pdfRectoStarts: true, pdfTextPartTitle: 'top',
      pdfReportTitle: 'Report', pdfPartOrder: ['descriptions', 'notation', 'apparatus'], pdfNotationMarkdownField: 'notationsdokumentation', pdfLanguage: 'de' },
    options: { countFrontPages: true, sourceDescriptions: true, notationDocumentation: true, apparatus: true },
  }));
  const recto = join(tmp, 'recto.pdf');
  run(['--dir', input, '--out', recto, '--job', job]);
  const r5 = report(recto);
  const startOf = (label) => r5.outline.find((o) => o.depth === 0 && o.label === label)?.page;
  check(r5.frontPages % 2 === 0, `the front pages come to an even number (${r5.frontPages})`);
  for (const label of ['Notes on use', 'Introduction', 'Edition', 'Report', 'Literature']) {
    check(startOf(label) % 2 === 1, `"${label}" starts on a right-hand page (page ${startOf(label)})`);
  }
  check(startOf('Registers') === undefined || startOf('Registers') === startOf('Literature') + 1 || startOf('Registers') === startOf('Literature'),
    'a second part behind the report follows the first without a blank page');

  // properties of the PDF file, a draft stamp and a QR code per document (`pdfMetadata`, `pdfDraftStamp`, `pdfDocumentQr`)
  writeFileSync(job, JSON.stringify({
    title: 'Smoke volume', cover: 'plain', coverPages: [],
    settings: { pdfChapterTitleField: 'Kapiteltitel', pdfLanguage: 'de', pdfDraftStamp: 'Entwurf · 2026-12-09', pdfDocumentQr: { url: 'https://example.org/d/{id}' },
      pdfMetadata: { title: 'Smoke volume', author: 'A. Editor', subject: 'Series', keywords: 'chant, edition', language: 'de-DE' } },
    options: { sourceDescriptions: false, apparatus: false },
  }));
  const extras = join(tmp, 'extras.pdf');
  run(['--dir', input, '--out', extras, '--job', job]);
  const raw = readFileSync(extras).toString('latin1');
  check(/\/Title \(Smoke volume\)/.test(raw) && /\/Author \(A\. Editor\)/.test(raw) && raw.includes('/Keywords (chant, edition)'), 'the PDF file carries title, author and keywords');
  check(raw.includes('/Lang (de-DE)'), 'the PDF file names its language');
  check(report(extras).qrCodes >= 1, `a QR code is drawn for each document of the edition (${report(extras).qrCodes})`);
  check(report(extras).qrSkipped === 0, `no document is skipped when the address needs no field (${report(extras).qrSkipped})`);

  // QR address from a custom field of the document (`{field:short_code}`): a code per document that has the field, none for a document without it
  // (counted in `qrSkipped`); two documents that share a value both get their code
  const qrDir = join(tmp, 'qr-field');
  mkdirSync(join(qrDir, 'Qr 1'), { recursive: true });
  writeFileSync(join(qrDir, 'Qr 1', 'meta.json'), JSON.stringify({ id: 'Qr 1', quellensigle: 'Qr 1', herkunftsort: 'Testort' }));
  [['q-1', 'Qr 1-1-1', { short_code: 'aaaaaaaaaaaa' }], ['q-2', 'Qr 1-1-2', { short_code: 'bbbbbbbbbbbb' }],
    ['q-3', 'Qr 1-1-3', {}], ['q-4', 'Qr 1-1-4', { short_code: 'aaaaaaaaaaaa' }]].forEach(([id, dok, extra], k) => {
    mkdirSync(join(qrDir, 'Qr 1', id), { recursive: true });
    writeFileSync(join(qrDir, 'Qr 1', id, 'meta.json'), JSON.stringify({ id, quelle_id: 'Qr 1', dokumenten_id: dok, gattung1: 'Antiphon', textinitium: 'Chant ' + (k + 1), additionalData: extra }));
    writeFileSync(join(qrDir, 'Qr 1', id, 'data.json'), JSON.stringify(root(['Pu-', 'er'])));
  });
  writeFileSync(job, JSON.stringify({
    title: 'Smoke volume', cover: 'plain', coverPages: [],
    settings: { pdfChapterTitleField: 'Kapiteltitel', pdfLanguage: 'de', pdfDocumentQr: { url: 'https://w3id.org/cm/{field:short_code}' } },
    options: { sourceDescriptions: false, apparatus: false },
  }));
  const qrField = join(tmp, 'qr-field.pdf');
  run(['--dir', qrDir, '--out', qrField, '--job', job]);
  check(report(qrField).qrCodes === 3, `a code is drawn for each document that has the field, a shared value included (${report(qrField).qrCodes})`);
  check(report(qrField).qrSkipped === 1 && report(qrField).qrSkippedDocuments?.join() === 'Qr 1-1-3',
    `the document without the field is skipped and named in the report (${report(qrField).qrSkipped}: ${report(qrField).qrSkippedDocuments})`);

  // QR code at the chapter heading (`pdfChapterQr`): three manuscripts, the first two with the custom field `source_slug` on their documents (the second
  // on one of its two documents only), the third without it. A code is drawn for each chapter that has the field and the chapter without it is counted
  // as skipped and named in the report; the codes of the documents are counted on their own.
  const chapterQrDir = join(tmp, 'qr-chapter');
  [['Cq 1', 'Cq_1', ['c-1', 'c-2']], ['Cq 2', 'Cq_2', ['c-3', 'c-4']], ['Cq 3', null, ['c-5']]].forEach(([sigle, slug, ids]) => {
    mkdirSync(join(chapterQrDir, sigle), { recursive: true });
    writeFileSync(join(chapterQrDir, sigle, 'meta.json'), JSON.stringify({ id: sigle, quellensigle: sigle, herkunftsort: 'Ort ' + sigle }));
    ids.forEach((id, k) => {
      mkdirSync(join(chapterQrDir, sigle, id), { recursive: true });
      const extra = slug && !(sigle === 'Cq 2' && k === 0) ? { source_slug: slug, short_code: id.replace('-', '') + 'aaaaaaaa' } : { short_code: id.replace('-', '') + 'aaaaaaaa' };
      writeFileSync(join(chapterQrDir, sigle, id, 'meta.json'), JSON.stringify({ id, quelle_id: sigle, dokumenten_id: `${sigle}-1-${k + 1}`, gattung1: 'Antiphon', textinitium: 'Chant ' + id, additionalData: extra }));
      writeFileSync(join(chapterQrDir, sigle, id, 'data.json'), JSON.stringify(root(['Pu-', 'er'])));
    });
  });
  writeFileSync(job, JSON.stringify({
    title: 'Chapter codes', cover: 'plain', coverPages: [],
    settings: { pdfChapterTitleField: 'herkunftsort', pdfLanguage: 'de', pdfDocumentQr: { url: 'https://w3id.org/cm/{field:short_code}' },
      pdfChapterQr: { url: 'https://w3id.org/cm/s/{field:source_slug}' } },
    options: { sourceDescriptions: false, apparatus: false },
  }));
  const chapterQr = join(tmp, 'qr-chapter.pdf');
  run(['--dir', chapterQrDir, '--out', chapterQr, '--job', job]);
  check(report(chapterQr).chapterQrCodes === 2, `a code is drawn at the heading of each chapter that has the field (${report(chapterQr).chapterQrCodes})`);
  check(report(chapterQr).chapterQrSkipped === 1 && report(chapterQr).chapterQrSkippedChapters?.join() === 'Cq 3',
    `the chapter without the field is skipped and named in the report (${report(chapterQr).chapterQrSkipped}: ${report(chapterQr).chapterQrSkippedChapters})`);
  check(report(chapterQr).qrCodes === 5, `the codes of the documents are counted apart from the chapter codes (${report(chapterQr).qrCodes})`);

  // plays inside the chapter of their manuscript (`pdfUnitsInChapter`): two plays of one manuscript, one chapter, each play with its title,
  // its documents numbered from 1, and a row in the contents
  const plays = join(tmp, 'plays');
  mkdirSync(join(plays, 'Play 1'), { recursive: true });
  writeFileSync(join(plays, 'Play 1', 'meta.json'), JSON.stringify({ id: 'Play 1', quellensigle: 'Play 1', herkunftsort: 'Spielort' }));
  [['p-1', 'Play 1-1-1', 'S1'], ['p-2', 'Play 1-1-2', 'S1'], ['p-3', 'Play 1-2-1', 'S2'], ['p-4', 'Play 1-2-2', 'S2']].forEach(([id, dok, unit], k) => {
    mkdirSync(join(plays, 'Play 1', id), { recursive: true });
    writeFileSync(join(plays, 'Play 1', id, 'meta.json'), JSON.stringify({ id, quelle_id: 'Play 1', dokumenten_id: dok, gattung1: 'Spiele-Passus', textinitium: 'Passage ' + (k + 1),
      additionalData: { unit_id: unit, Spiel_Titel: unit === 'S1' ? 'Easter play' : 'Magi play', Spiel_Folia: unit === 'S1' ? 'f. 1–2' : 'f. 3–4' } }));
    writeFileSync(join(plays, 'Play 1', id, 'data.json'), JSON.stringify(root(['Pas-', 'sage'])));
  });
  writeFileSync(job, JSON.stringify({
    title: 'Plays', settings: { pdfPartStyle: 'volume', pdfChapterTitleField: 'herkunftsort', pdfUnitsInChapter: true, pdfUnitTitleField: 'Spiel_Titel',
      pdfUnitFields: [{ key: 'Spiel_Folia', label: 'Folia' }], pdfLanguage: 'de' },
    options: { titlePage: true, contents: true, apparatus: false },
  }));
  const playsPdf = join(tmp, 'plays.pdf');
  run(['--dir', plays, '--out', playsPdf, '--job', job]);
  const r6 = report(playsPdf);
  const chapters = r6.outline.filter((o) => o.depth === 1).map((o) => o.label);
  const unitRows = r6.outline.filter((o) => o.depth === 2).map((o) => o.label);
  check(chapters.length === 1, `one chapter for the manuscript, not one per play (${chapters.join(' / ')})`);
  check(unitRows.length === 2 && unitRows[0].startsWith('Easter play') && unitRows[1].startsWith('Magi play'), `a contents row for each play: ${unitRows.join(' / ')}`);
  check(unitRows[0].includes('f. 1–2') && unitRows[1].includes('f. 3–4'), `the first listed datum of a play stands behind its title in the contents: ${unitRows.join(' / ')}`);
  check(r6.outline.filter((o) => o.depth === 3).map((o) => o.label.split(' | ')[0]).join(',') === 'Play 1-1-1,Play 1-1-2,Play 1-2-1,Play 1-2-2', 'the documents stand under their plays, in order');

  // a job without documents, only a text part: a register across several volumes is a PDF of its own (landscape paper here)
  const textOnly = join(tmp, 'text-only.pdf');
  const emptyZip = join(tmp, 'empty.zip');
  writeFileSync(emptyZip, await new JSZip().generateAsync({ type: 'nodebuffer' }));
  writeFileSync(job, JSON.stringify({
    title: 'Concordance', textParts: { front: [{ title: 'Concordance', columns: 1, markdown: 'Intro.\n\n### A chant\n\n| Element | A 1<br>II-4.1 | B 2<br>II-4.2 |\n|---|---|---|\n| 33 | 12 | 40 |\n' }] },
    settings: { pdfOrientation: 'landscape', pdfPartStyle: 'compact' },
    options: { titlePage: false, contents: false, includeMetadata: false, apparatus: false },
  }));
  run(['--zip', emptyZip, '--out', textOnly, '--job', job]);
  const r3 = report(textOnly);
  const head = readFileSync(textOnly).toString('latin1');
  const box = head.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  check(r3.documents === 0 && r3.pages === 1, `a job without documents draws its text part (${r3.pages} page)`);
  check(!!box && Number(box[1]) > Number(box[2]), 'landscape paper from settings.pdfOrientation');
  // justified running text in two columns: the line breaker and the letters that give a little keep the lines flush (report.justification)
  const sample = 'Die Editionseinheiten bilden in der vorliegenden Ausgabe von Tropen zu den Antiphonen der Messe einzelne Tropenelemente oder aus mehreren Tropenelementen zusammengesetzte Tropenkomplexe zum gleichen Primärgesang. Die Editionseinheiten sind innerhalb der Handschrift editorisch nummeriert und durch eine Übersichtszeile zusammengefasst, in der die Siglen der Elemente angegeben werden.';
  writeFileSync(job, JSON.stringify({
    title: 'Justified', textParts: { front: [{ title: 'Notes', markdown: `Intro.\n\n## Section\n\n${Array(8).fill(sample).join('\n\n')}\n` }] },
    settings: { pdfPartStyle: 'compact' }, options: { titlePage: false, contents: false, includeMetadata: false, apparatus: false, hyphenate: true },
  }));
  const justified = join(tmp, 'justified.pdf');
  run(['--zip', emptyZip, '--out', justified, '--job', job]);
  const j = report(justified).justification;
  check(!!j && j.lines >= 20, `the justified text is counted in report.justification (${j?.lines} lines)`);
  check(!!j && j.ragged / j.lines <= 0.1 && j.meanSquare < 0.6, `most lines of the justified text are flush: ${JSON.stringify(j)}`);
  try { writeFileSync(job, JSON.stringify({ title: 'Nothing' })); run(['--zip', emptyZip, '--out', join(tmp, 'none.pdf'), '--job', job]); check(false, 'a job without documents and without text is refused'); }
  catch { check(true, 'a job without documents and without text is refused'); }

  // from a ZIP: the same documents
  writeFileSync(join(input, 'Smoke 1', 'meta.json'), JSON.stringify({ id: 'Smoke 1', quellensigle: 'Smoke 1', herkunftsort: 'Testort' }));
  const zin = new JSZip();
  for (const rel of ['Smoke 1/meta.json', 'Smoke 1/a-1/meta.json', 'Smoke 1/a-1/data.json', 'Smoke 1/t-1/meta.json', 'Smoke 1/t-1/data.json']) zin.file(rel, readFileSync(join(input, rel)));
  const zipIn = join(tmp, 'in.zip');
  writeFileSync(zipIn, await zin.generateAsync({ type: 'nodebuffer' }));
  const fromZip = join(tmp, 'zip.pdf');
  run(['--zip', zipIn, '--out', fromZip]);
  check(report(fromZip).pages === r0.pages && docLines(report(fromZip)).join(',') === docLines(r0).join(','), 'ZIP in: the same volume as folder in');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log('pdf-batch smoke test passed');
