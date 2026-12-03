import type { Document, Source } from '../api.service';
import { MERGE_FROM_FIELD, MERGE_GROUP_FIELD, MergeInput, applyMerge, canonicalJson, planMerge, summarize, variantStats } from './workspace-merge';

function source(id: string, siglum: string, extra: Partial<Source> = {}): Source {
  return {
    id, quellensigle: siglum, herkunftsregion: '', herkunftsort: '', herkunftsinstitution: '', ordenstradition: '',
    quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung: '', ...extra,
  };
}

function doc(id: string, sourceId: string, number: string, extra: Partial<Document> = {}): Document {
  return {
    id, quelle_id: sourceId, dokumenten_id: number, gattung1: '', gattung2: '', festtag: '', feier: '', textinitium: '',
    bibliographischerverweis: '', druckausgabe: '', zeilenstart: '', foliostart: '', kommentar: '', editionsstatus: '', ...extra,
  };
}

/** A transcription with one syllable per entry of `pitches`; each entry is the pitches of that syllable. */
function notes(text: string[], pitches: string[][]): any {
  return {
    kind: 'RootContainer',
    children: [{
      kind: 'ZeileContainer',
      children: text.map((t, i) => ({
        kind: 'Syllable', uuid: 'u' + i, text: t, syllableType: 'Normal',
        notes: { spaced: [{ nonSpaced: [{ grouped: (pitches[i] ?? []).map((b) => ({ base: b, octave: 4 })) }] }] },
      })),
    }],
  };
}

const EMPTY = notes([], []);

function input(label: string, sources: Source[], docs: Document[], notesByDoc: { [id: string]: any }, settings: any = { a: 1 }): MergeInput {
  return { label, sources, documents: docs, notes: notesByDoc, settings };
}

describe('workspace merge', () => {
  it('canonicalJson ignores the order of keys', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it('counts syllables and notes and joins hyphenated syllables to words', () => {
    const s = variantStats(notes(['Ky-', 'ri-', 'e', 'e-', 'lei-', 'son'], [['c'], ['d', 'e'], [], [], [], []]));
    expect(s.syllables).toBe(6);
    expect(s.notes).toBe(3);
    expect(s.text).toBe('Kyrie eleison');
  });

  it('seminar with an original: each participant edits one chant, all edits are taken without a conflict', () => {
    const S = source('S', 'Ka 1');
    const base = input('original', [S], [doc('d1', 'S', '1'), doc('d2', 'S', '2')], { d1: EMPTY, d2: EMPTY });
    const anna = input('anna', [S], [doc('d1', 'S', '1'), doc('d2', 'S', '2')], { d1: notes(['A'], [['c']]), d2: EMPTY });
    const ben = input('ben', [S], [doc('d1', 'S', '1'), doc('d2', 'S', '2')], { d1: EMPTY, d2: notes(['B'], [['d']]) });

    const plan = planMerge([anna, ben, base], 2);
    const sum = summarize(plan);
    expect(sum.documents).toBe(2);
    expect(sum.changed).toBe(2);
    expect(sum.conflicts).toBe(0);

    const result = applyMerge(plan, [anna, ben, base]);
    expect(result.documents.map((d) => d.id).sort()).toEqual(['d1', 'd2']);
    expect(variantStats(result.notes['d1']).text).toBe('A');
    expect(variantStats(result.notes['d2']).text).toBe('B');
  });

  it('with an original, two different edits of one chant are a conflict', () => {
    const S = source('S', 'Ka 1');
    const base = input('original', [S], [doc('d1', 'S', '1')], { d1: EMPTY });
    const anna = input('anna', [S], [doc('d1', 'S', '1')], { d1: notes(['A'], [['c']]) });
    const ben = input('ben', [S], [doc('d1', 'S', '1')], { d1: notes(['B', 'b'], [['d'], ['e']]) });
    const plan = planMerge([base, anna, ben], 0);
    const g = plan.documents[0];
    expect(g.status).toBe('conflict');
    expect(g.base).not.toBeNull();
    // the richest changed variant (Ben: two notes) is proposed
    expect(g.variants[g.suggested as number].holders).toEqual([2]);
  });

  it('without an original, the one input that differs from all others is proposed', () => {
    const S = source('S', 'Ka 1');
    const untouched = (l: string) => input(l, [S], [doc('d1', 'S', '1')], { d1: notes(['x', 'y'], [['c'], ['d']]) });
    const edited = input('carla', [S], [doc('d1', 'S', '1')], { d1: notes(['x'], [['c']]) });
    const inputs = [untouched('anna'), untouched('ben'), edited];
    const plan = planMerge(inputs);
    const g = plan.documents[0];
    expect(g.status).toBe('conflict');
    expect(g.variants[g.suggested as number].holders).toEqual([2]);
    expect(g.reason).toContain('carla');
  });

  it('with an original, a chant that only one participant added counts as added in that input', () => {
    const S = source('S', 'Ka 1');
    const base = input('original', [S], [], {});
    const anna = input('anna', [S], [doc('n1', 'S', '9')], { n1: notes(['N'], [['c']]) });
    const g = planMerge([base, anna], 0).documents[0];
    expect(g.status).toBe('changed');
    expect(g.reason).toBe('added in anna');
  });

  it('says so when no conflicting version has more notes or syllables', () => {
    const S = source('S', 'Ka 1');
    const a = input('a', [S], [doc('d1', 'S', '1')], { d1: notes(['A'], [['c']]) });
    const b = input('b', [S], [doc('d1', 'S', '1')], { d1: notes(['B'], [['d']]) });
    expect(planMerge([a, b]).documents[0].reason).toContain('same number of notes');
  });

  it('identical versions are no conflict', () => {
    const S = source('S', 'Ka 1');
    const a = input('a', [S], [doc('d1', 'S', '1')], { d1: notes(['x'], [['c']]) });
    const b = input('b', [S], [doc('d1', 'S', '1')], { d1: notes(['x'], [['c']]) });
    const plan = planMerge([a, b]);
    expect(plan.documents[0].status).toBe('identical');
    expect(plan.documents[0].variants[0].holders).toEqual([0, 1]);
  });

  it('sources with the same siglum but different ids become one source, and their chants move into it', () => {
    const a = input('a', [source('SA', 'Ka 1')], [doc('a1', 'SA', '1')], { a1: EMPTY });
    const b = input('b', [source('SB', ' ka 1 ')], [doc('b1', 'SB', '2')], { b1: EMPTY });
    const plan = planMerge([a, b]);
    expect(plan.sources.length).toBe(1);
    const result = applyMerge(plan, [a, b]);
    expect(result.sources.length).toBe(1);
    expect(result.documents.every((d) => d.quelle_id === 'SA')).toBeTrue();
  });

  it('chants with different ids but the same source and number are one group', () => {
    const a = input('a', [source('SA', 'Ka 1')], [doc('a1', 'SA', 'Ky 3')], { a1: notes(['A'], [['c']]) });
    const b = input('b', [source('SB', 'Ka 1')], [doc('b1', 'SB', 'ky 3')], { b1: notes(['B'], [['d']]) });
    const plan = planMerge([a, b]);
    expect(plan.documents.length).toBe(1);
    expect(plan.documents[0].match).toBe('same-number');
    expect(plan.documents[0].status).toBe('conflict');
  });

  it('two chants with one number inside the same input stay apart', () => {
    const S = source('S', 'Ka 1');
    const a = input('a', [S], [doc('d1', 'S', '5'), doc('d2', 'S', '5')], { d1: EMPTY, d2: EMPTY });
    expect(planMerge([a]).documents.length).toBe(2);
  });

  it('"keep all" writes every changed variant as its own chant, marked with its input', () => {
    const S = source('S', 'Ka 1');
    const a = input('anna', [S], [doc('d1', 'S', '1')], { d1: notes(['A'], [['c']]) });
    const b = input('ben', [S], [doc('d1', 'S', '1')], { d1: notes(['B'], [['d']]) });
    const plan = planMerge([a, b]);
    plan.documents[0].choice = 'all';
    const result = applyMerge(plan, [a, b]);
    expect(result.documents.length).toBe(2);
    const ids = result.documents.map((d) => d.id);
    expect(new Set(ids).size).toBe(2);
    expect(result.documents.map((d) => d.custom?.[MERGE_FROM_FIELD]).sort()).toEqual(['anna', 'ben']);
    expect(result.documents.every((d) => d.custom?.[MERGE_GROUP_FIELD] === 'd1')).toBeTrue();
    // one keeps the plain number, the other has the input's name appended
    expect(result.documents.some((d) => d.dokumenten_id === '1')).toBeTrue();
    expect(result.documents.some((d) => /^1 \[(anna|ben)\]$/.test(d.dokumenten_id))).toBeTrue();
    expect(result.keptSideBySide).toEqual([{ title: '1', ids }]);
    // the notes of each chant are its own variant
    expect(result.documents.map((d) => variantStats(result.notes[d.id]).text).sort()).toEqual(['A', 'B']);
  });

  it('a chosen variant is taken, and the inputs stay unchanged', () => {
    const S = source('S', 'Ka 1');
    const a = input('a', [S], [doc('d1', 'S', '1', { kommentar: 'from a' })], { d1: notes(['A'], [['c']]) });
    const b = input('b', [S], [doc('d1', 'S', '1', { kommentar: 'from b' })], { d1: notes(['B'], [['d']]) });
    const before = canonicalJson([a, b]);
    const plan = planMerge([a, b]);
    expect(plan.documents[0].variants[1].differingFields).toEqual(['kommentar', 'notation']);
    plan.documents[0].choice = 1;
    const result = applyMerge(plan, [a, b]);
    expect(result.documents[0].kommentar).toBe('from b');
    result.documents[0].kommentar = 'edited';
    expect(canonicalJson([a, b])).toBe(before);
  });

  it('source metadata changed by two inputs is a source conflict; changed by one is taken', () => {
    const base = input('original', [source('S', 'Ka 1')], [], {});
    const a = input('a', [source('S', 'Ka 1', { datierung: '12th c.' })], [], {});
    const b = input('b', [source('S', 'Ka 1')], [], {});
    let plan = planMerge([base, a, b], 0);
    expect(plan.sources[0].status).toBe('changed');
    expect(applyMerge(plan, [base, a, b]).sources[0].datierung).toBe('12th c.');

    const c = input('c', [source('S', 'Ka 1', { datierung: '13th c.' })], [], {});
    plan = planMerge([base, a, c], 0);
    expect(plan.sources[0].status).toBe('conflict');
    expect(summarize(plan).sourceConflicts).toBe(1);
  });

  it('settings come from the original and inputs with other settings are listed; analyses are kept once', () => {
    const S = source('S', 'Ka 1');
    const a = { ...input('a', [S], [], {}, { x: 1 }), analyses: [{ id: 'an1' }] };
    const b = { ...input('b', [S], [], {}, { x: 2 }), analyses: [{ id: 'an1' }, { id: 'an2' }] };
    const plan = planMerge([a, b], 1);
    expect(plan.settingsFrom).toBe(1);
    expect(plan.settingsDiffer).toEqual([0]);
    const result = applyMerge(plan, [a, b]);
    expect(result.settings).toEqual({ x: 2 });
    expect(result.analyses).toEqual([{ id: 'an1' }, { id: 'an2' }]);
  });
});
