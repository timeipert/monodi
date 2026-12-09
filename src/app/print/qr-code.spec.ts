import { chapterQrAddress, qrAddress, qrRuns } from './qr-code';

describe('qrRuns', () => {
  const url = 'https://corpus-monodicum.de/d/a430f7ad-e696-4f9e-8764-f2848492826b';

  it('makes a square code of a valid version (21 + 4 per version) for the address of a document', () => {
    const { size } = qrRuns(url);
    expect(size).toBe(33);                       // version 4 holds 78 bytes at level L: the address (68 characters) fits
    expect((size - 21) % 4).toBe(0);
  });

  it('has the three finder patterns in the corners and runs that stay inside the code', () => {
    const { size, runs } = qrRuns(url);
    const dark = (r: number, c: number) => runs.some(([rr, c0, n]) => rr === r && c >= c0 && c < c0 + n);
    for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      expect(dark(r0, c0) && dark(r0, c0 + 6) && dark(r0 + 6, c0) && dark(r0 + 6, c0 + 6)).toBe(true);   // the four corners of the 7 x 7 pattern
      expect(dark(r0 + 3, c0 + 3)).toBe(true);                                                       // its centre
      expect(dark(r0 + 1, c0 + 1)).toBe(false);                                                      // the light ring
    }
    expect(runs.every(([r, c, n]) => r >= 0 && r < size && c >= 0 && c + n <= size && n > 0)).toBe(true);
  });

  it('has no two touching runs on one row (they would be one rectangle)', () => {
    const { runs } = qrRuns(url);
    const byRow = new Map<number, Array<[number, number]>>();
    for (const [r, c, n] of runs) byRow.set(r, [...(byRow.get(r) ?? []), [c, n]]);
    for (const row of byRow.values()) {
      row.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < row.length; i++) expect(row[i][0]).toBeGreaterThan(row[i - 1][0] + row[i - 1][1]);
    }
  });
});

describe('qrAddress', () => {
  // the engine knows no address scheme: the template and the field name come from the print settings, the value from the document
  const doc: any = { id: 'a430f7ad-e696-4f9e-8764-f2848492826b', dokumenten_id: 'Aa 13-4-2', custom: { short_code: 'a430f7ade696', 'odd key': 'x y/z' } };

  it('fills {uuid} with the workspace id and {id} with the document ID, both escaped', () => {
    expect(qrAddress('https://example.org/{uuid}', doc)).toBe('https://example.org/a430f7ad-e696-4f9e-8764-f2848492826b');
    expect(qrAddress('https://example.org/{id}', doc)).toBe('https://example.org/Aa%2013-4-2');
  });

  it('fills {field:<name>} with the value of that custom field of the document', () => {
    expect(qrAddress('https://w3id.org/cm/{field:short_code}', doc)).toBe('https://w3id.org/cm/a430f7ade696');
  });

  it('escapes the value of a custom field and accepts a field name with spaces', () => {
    expect(qrAddress('https://example.org/{field:odd key}', doc)).toBe('https://example.org/x%20y%2Fz');
  });

  it('mixes several placeholders, a field name twice included', () => {
    expect(qrAddress('https://example.org/{field:short_code}/{id}?c={field:short_code}', doc))
      .toBe('https://example.org/a430f7ade696/Aa%2013-4-2?c=a430f7ade696');
  });

  it('gives no address (null) for a document without the field, or with an empty or blank one', () => {
    expect(qrAddress('https://w3id.org/cm/{field:short_code}', { ...doc, custom: {} })).toBeNull();
    expect(qrAddress('https://w3id.org/cm/{field:short_code}', { ...doc, custom: undefined })).toBeNull();
    expect(qrAddress('https://w3id.org/cm/{field:short_code}', { ...doc, custom: { short_code: '  ' } })).toBeNull();
    expect(qrAddress('https://w3id.org/cm/{field:other}', doc)).toBeNull();
  });

  it('gives no address for {uuid} when the document has no id', () => {
    expect(qrAddress('https://example.org/{uuid}', { ...doc, id: '' })).toBeNull();
  });

  it('keeps a template without placeholders as it is', () => {
    expect(qrAddress('https://example.org/volume', doc)).toBe('https://example.org/volume');
  });
});

describe('chapterQrAddress', () => {
  // a chapter is one manuscript; its code holds what the template makes of the first document of the chapter that has what the template needs
  const doc = (id: string, custom: Record<string, string> = {}): any => ({ id, dokumenten_id: 'Aa 13-1-' + id, custom });

  it('fills the template from the custom field of the documents of the chapter', () => {
    const chapter = [doc('1', { source_slug: 'Aa_13' }), doc('2', { source_slug: 'Aa_13' })];
    expect(chapterQrAddress('https://w3id.org/cm/s/{field:source_slug}', chapter)).toBe('https://w3id.org/cm/s/Aa_13');
  });

  it('takes the first document that has the field when the first one lacks it', () => {
    const chapter = [doc('1'), doc('2', { source_slug: 'Aa_13' }), doc('3', { source_slug: 'Other' })];
    expect(chapterQrAddress('https://w3id.org/cm/s/{field:source_slug}', chapter)).toBe('https://w3id.org/cm/s/Aa_13');
  });

  it('gives no address (null) when no document of the chapter has the field, or the chapter has no documents', () => {
    expect(chapterQrAddress('https://w3id.org/cm/s/{field:source_slug}', [doc('1'), doc('2', { source_slug: ' ' })])).toBeNull();
    expect(chapterQrAddress('https://w3id.org/cm/s/{field:source_slug}', [])).toBeNull();
  });

  it('keeps a template without placeholders as it is, for any non-empty chapter', () => {
    expect(chapterQrAddress('https://example.org/volume', [doc('1')])).toBe('https://example.org/volume');
  });
});
