import { FIXTURES } from '../testdata';
import { PdfExportService } from '../pdf-export.service';
import * as VM from '../types/model';
import { PRESETS, defaultPreset, footerText, isoDate, presetOptions } from './export-presets';

describe('export presets', () => {
  it('one document starts as a print copy, several as an edition', () => {
    expect(defaultPreset(false)).toBe('copy');
    expect(defaultPreset(true)).toBe('edition');
  });

  it('a print copy has title, metadata, apparatus and footer, but no title page or running head', () => {
    const o = presetOptions('copy', false);
    expect(o).toEqual(jasmine.objectContaining({ target: 'edition', metadata: true, apparatus: true, footer: true, titlePage: false, runningHead: false }));
  });

  it('a proof copy adds title page, running head and footer; contents only for several documents', () => {
    expect(presetOptions('proof', false)).toEqual(jasmine.objectContaining({ titlePage: true, runningHead: true, footer: true, contents: false }));
    expect(presetOptions('proof', true).contents).toBeTrue();
  });

  it('the edition has no footer line', () => {
    expect(presetOptions('edition', true)).toEqual(jasmine.objectContaining({ titlePage: true, contents: true, runningHead: true, footer: false }));
  });

  it('notation only is the chant alone: no metadata, apparatus, running head or footer', () => {
    expect(presetOptions('notation', false)).toEqual(jasmine.objectContaining({ target: 'content', metadata: false, apparatus: false, runningHead: false, footer: false, titlePage: false }));
  });

  it('every preset has a label and a story, and figure presets map to their target', () => {
    for (const p of PRESETS) { expect(p.label).toBeTruthy(); expect(p.story).toBeTruthy(); }
    expect(presetOptions('figure-svg', false).target).toBe('figure-svg');
  });

  it('writes the footer line for one document and for several', () => {
    const date = new Date(2026, 11, 14);
    expect(isoDate(date)).toBe('2026-12-14');
    expect(footerText({ documentId: 'CANT-1', siglum: 'D-Sg 390', count: 1, date, generator: 'Monodi-Zero' }))
      .toBe('Monodi-Zero · CANT-1 · D-Sg 390 · exported 2026-12-14');
    expect(footerText({ count: 12, title: 'Tropes', date, generator: 'Monodi-Zero' }))
      .toBe('Monodi-Zero · Tropes · 12 documents · exported 2026-12-14');
  });
});

describe('footer in the PDF', () => {
  const fx = FIXTURES.find((f) => f.kind === 'real')!;
  const job = { document: { id: 'd1', quelle_id: 'S', dokumenten_id: 'S-1', textinitium: 'Test' } as any, cont: fx.doc as VM.RootContainer, source: null, sigle: 'S' };

  /** The text drawn by one export, read from the drawing calls. */
  async function drawnTexts(footer?: { text: string; pageNumbers?: boolean }): Promise<string[]> {
    const texts: string[] = [];
    const exporter = new PdfExportService({ runOutsideAngular: (f: any) => f(), run: (f: any) => f() } as any);
    await exporter.exportDocuments([job], {
      settings: { pdfFontFamily: 'times' } as any, titlePage: false, includeMetadata: true, apparatus: true, output: 'none', footer,
      wrapDocument: (doc: any) => new Proxy(doc, { get(t, k) {
        const v = t[k];
        if (k === 'text') return (...a: any[]) => { texts.push(String(a[0])); return v.apply(t, a); };
        return typeof v === 'function' ? v.bind(t) : v;
      } }),
    });
    return texts;
  }

  it('draws the footer line and the page number on the page', async () => {
    const texts = await drawnTexts({ text: 'Monodi-Zero · S-1 · exported 2026-12-14', pageNumbers: true });
    expect(texts).toContain('Monodi-Zero · S-1 · exported 2026-12-14');
    expect(texts).toContain('1 / 1');
  });

  it('draws no footer when none is asked for', async () => {
    const texts = await drawnTexts();
    expect(texts.some((t) => t.includes('exported'))).toBeFalse();
  });
});
