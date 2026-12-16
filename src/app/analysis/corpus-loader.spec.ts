import { digestsOf, groupableFields } from '@monodi/core/analysis';
import type { ChantFeatures } from '@monodi/core/analysis';
import type { Document, Source } from '../api.service';
import { docInfoOf } from './corpus-loader';

describe('docInfoOf: place and date of the source as grouping fields', () => {
  const doc = (id: string) => ({ id, quelle_id: id, dokumenten_id: id }) as unknown as Document;
  const source = (datierung: string, herkunftsort: string, custom?: Record<string, string>) =>
    ({ id: 's', quellensigle: 'S', datierung, herkunftsort, custom }) as unknown as Source;
  const none = { pitches: [], sylStart: [], sylLen: [], sylText: [], words: [], neumeStart: [], wordStart: [], wordEnd: [], accidentals: 0 } as ChantFeatures;

  it('puts different spellings of one century and one place into one group', () => {
    const a = docInfoOf(doc('1'), source('Ende 12. Jh.', 'St. Gallen'));
    const b = docInfoOf(doc('2'), source('s. XII', 'Sankt Gallen'));
    expect([a.fields['read:century'], b.fields['read:century']]).toEqual(['12th century', '12th century']);
    expect(a.fields['read:place']).toBe(b.fields['read:place']);
    const c = docInfoOf(doc('3'), source('13. Jh.', 'Köln'));
    const keys = groupableFields({ docs: [a, b, c], chants: [] }).map((f) => f.key);
    expect(keys).toContain('read:century');
    expect(keys).toContain('read:place');
    expect(keys).not.toContain('stored:place-date');
  });

  it('marks stored results as changed when a stored value is edited, not for a reading alone', () => {
    const plain = docInfoOf(doc('1'), source('12. Jh.', 'Köln'));
    const without = { ...plain, fields: Object.fromEntries(Object.entries(plain.fields).filter(([k]) => !k.startsWith('read:'))) };
    expect(digestsOf(none, plain).meta).toBe(digestsOf(none, without).meta);
    const stored = docInfoOf(doc('1'), source('12. Jh.', 'Köln', { datierung_edtf: '1201/1300', datierung_edtf_core: '1201/1300' }));
    expect(stored.fields['read:century']).toBe('13th century');
    expect(digestsOf(none, stored).meta).not.toBe(digestsOf(none, plain).meta);
  });
});
