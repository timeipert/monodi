// The parts of the annotation rules that need no DOM. The effect of a rule on the exported MEI is tested in the app
// (apps/monodi/src/app/mei/mei-annotations.spec.ts), because the emitter needs a browser DOM (see README.md).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAnnotationIndex, firstNoteOf, previewRule, ruleProblem, setHandAttr, withGenericConditions } from './annotations.ts';
import type { MeiAnnotationRule } from './mapping.model.ts';
import type { Note, RootContainer } from '../document/model.ts';

const note = (uuid: string, base: Note['base'] = 'G'): Note =>
  ({ uuid, base, octave: 4, noteType: 'Normal', liquescent: false, focus: false });

/** One line with one syllable; `neumes` lists the notes of each neume (a single ligature group per neume). */
function rootWith(text: string, neumes: Note[][]): RootContainer {
  return {
    kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1',
    children: [{
      kind: 'FormteilContainer', uuid: 'f', data: [],
      children: [{
        kind: 'ZeileContainer', uuid: 'z',
        children: [{
          kind: 'Syllable', uuid: 's', text, syllableType: 'Normal',
          notes: { spaced: neumes.map(grouped => ({ nonSpaced: [{ grouped }] })) }
        }]
      }]
    }]
  };
}

const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule => ({
  id: 'r', name: 'rule', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over
});

describe('MEI annotation rules without a DOM', () => {
  it('setHandAttr clears an attribute with an empty value and drops the empty map', () => {
    const n = note('a') as Note;
    setHandAttr(n, 'nc', 'tilt', 'n');
    assert.deepEqual(n.meiAttrs, { tilt: 'n' });
    setHandAttr(n, 'nc', 'tilt', '');
    assert.equal(n.meiAttrs, undefined);
  });

  it('reports why a rule cannot run', () => {
    assert.match(ruleProblem(rule({ match: { syllableText: '(' } })) ?? '', /regular expression/);
    assert.match(ruleProblem(rule({ match: { neume: { text: '*x', mode: 'whole', ignoreShapes: true } } })) ?? '', /pattern/);
    assert.match(ruleProblem(rule({ set: {} })) ?? '', /no attribute/);
    assert.match(ruleProblem(rule({ set: { 'xml:id': 'a' } })) ?? '', /xml:id/);
    assert.equal(ruleProblem(rule({})), null);
  });

  it('previewRule counts the elements a rule would write to', () => {
    const root = rootWith('a', [[note('a'), note('b', 'A')], [note('c')]]);
    assert.equal(previewRule(root, rule({ target: 'nc' })).count, 3);
    assert.equal(previewRule(root, rule({ target: 'neume' })).count, 2);
    assert.equal(previewRule(root, rule({ target: 'syllable' })).count, 1);
  });

  it('a rule on a neume pattern marks the chosen note only, and a rule with a problem is skipped', () => {
    const root = rootWith('Glo', [[note('n1'), note('n2', 'A')]]);
    const index = buildAnnotationIndex(root, [rule({ match: { neume: { text: '[*u]', mode: 'whole', ignoreShapes: true }, position: { which: 'last' } } })]);
    assert.deepEqual([...index.nc.keys()], ['n2']);
    assert.deepEqual(index.nc.get('n2'), { label: 'x' });
    const skipped = buildAnnotationIndex(root, [rule({ match: { syllableText: '(' } })]);
    assert.equal(skipped.nc.size, 0);
  });

  it('firstNoteOf returns the first note of a neume, or undefined for an empty one', () => {
    assert.equal(firstNoteOf({ nonSpaced: [{ grouped: [] }, { grouped: [note('x'), note('y')] }] })?.uuid, 'x');
    assert.equal(firstNoteOf({ nonSpaced: [] }), undefined);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Rules stored before generic conditions existed (state 2026-12-15) must write exactly what they wrote before. The
// functions below are the engine of baseline commit f7a4129e, kept verbatim as the reference.

import { compileNeumeQuery, neumesOfSyllable, pickTargetNotes } from '../document/flag-patterns.ts';
import * as VM from '../document/model.ts';

function legacyFill(template: string, n: Note, syllable: VM.Syllable, index: number): string {
  return template
    .replace(/\{pname\}/g, n.base.toLowerCase())
    .replace(/\{oct\}/g, String(n.octave))
    .replace(/\{syllable\}/g, syllable.text ?? '')
    .replace(/\{index\}/g, String(index));
}

function legacyIndex(root: RootContainer, rules: MeiAnnotationRule[], sigle?: string) {
  const out = { nc: new Map<string, Record<string, string>>(), neume: new Map<string, Record<string, string>>(), syllable: new Map<string, Record<string, string>>() };
  const notesOf = (ne: VM.NonSpaced) => ne.nonSpaced.flatMap(g => g.grouped);
  const re = (s?: string) => (s ? new RegExp(s, 'i') : null);
  for (const rule of rules) {
    if (!rule.enabled || (rule.sigle && rule.sigle !== sigle)) continue;
    const m = rule.match;
    const textRe = re(m.syllableText);
    const pitchRe = re(m.pitch);
    const neumeMatch = m.neume?.text ? compileNeumeQuery(m.neume) : null;
    const which = m.position?.which ?? 'all';
    const nth = m.position?.nth ?? 1;
    const types = m.noteTypes && m.noteTypes.length > 0 ? new Set(m.noteTypes) : null;
    for (const syl of VM.getSyllables(root)) {
      if (textRe && !textRe.test(syl.text ?? '')) continue;
      for (const neume of neumesOfSyllable(syl)) {
        const candidates = neumeMatch ? neumeMatch(neume).map(h => pickTargetNotes(h.notes, which, nth)) : [pickTargetNotes(notesOf(neume), which, nth)];
        for (const notes of candidates) {
          const kept = notes.filter(n =>
            (!types || types.has(n.noteType)) && (!pitchRe || pitchRe.test(`${n.base}${n.octave}`)) &&
            (m.liquescent === undefined || !!n.liquescent === m.liquescent) && (!m.flag || (n.flags ?? []).includes(m.flag)));
          if (kept.length === 0) continue;
          const put = (map: Map<string, Record<string, string>>, key: string, n: Note) => {
            const cur = map.get(key) ?? {};
            const idx = notesOf(neume).indexOf(n) + 1;
            for (const [name, value] of Object.entries(rule.set)) cur[name] = legacyFill(value, n, syl, idx);
            map.set(key, cur);
          };
          if (rule.target === 'nc') for (const n of kept) put(out.nc, n.uuid, n);
          else if (rule.target === 'neume') { const first = firstNoteOf(neume); if (first) put(out.neume, first.uuid, kept[0]); }
          else put(out.syllable, syl.uuid, kept[0]);
        }
      }
    }
  }
  return out;
}

describe('rules without generic conditions (stored before 2026-12-15)', () => {
  const n = (uuid: string, base: Note['base'], over: Partial<Note> = {}): Note => ({ ...note(uuid, base), ...over });
  const root: RootContainer = {
    kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1',
    children: [{
      kind: 'FormteilContainer', uuid: 'f', data: [],
      children: [{
        kind: 'ZeileContainer', uuid: 'z',
        children: [
          { kind: 'Syllable', uuid: 's1', text: 'Glo', syllableType: 'Normal', notes: { spaced: [
            { nonSpaced: [{ grouped: [n('a', 'G'), n('b', 'A', { flags: ['V'] }), n('c', 'F', { liquescent: true })] }, { grouped: [n('d', 'C', { octave: 5, noteType: 'Oriscus' })] }] },
            { nonSpaced: [{ grouped: [n('e', 'D')] }] }
          ] } },
          { kind: 'Syllable', uuid: 's2', text: 'ria', syllableType: 'Normal', notes: { spaced: [{ nonSpaced: [{ grouped: [n('f', 'G'), n('g', 'G')] }] }] },
            additionalMelodies: [{ spaced: [{ nonSpaced: [{ grouped: [n('h', 'E')] }] }] }] },
          { kind: 'Syllable', uuid: 's3', text: '', syllableType: 'WithoutNotes', notes: { spaced: [] } }
        ]
      }]
    }]
  };

  const rules: MeiAnnotationRule[] = [
    rule({ id: '1', set: { label: '{pname}{oct}-{index}-{syllable}' } }),
    rule({ id: '2', target: 'neume', match: { neume: { text: '[*u]', mode: 'contains', ignoreShapes: true }, position: { which: 'first' } }, set: { name: 'punctum', x: '{syllable}{index}' } }),
    rule({ id: '3', target: 'syllable', match: { syllableText: '^glo', pitch: '^[CDEFG]4$' }, set: { type: '{oct}' } }),
    rule({ id: '4', match: { noteTypes: ['Oriscus'], liquescent: false }, set: { tilt: 'se', note: '{oct}{pname}{unknown}{x.y}' } }),
    rule({ id: '5', match: { flag: 'V', position: { which: 'nth', nth: 1 } }, set: { label: 'v' }, sigle: 'CH-1' }),
    rule({ id: '6', match: { liquescent: true }, set: { curve: 'c' }, enabled: false }),
    rule({ id: '7', target: 'neume', match: { position: { which: 'last' } }, set: { label: '{pname}' } }),
    rule({ id: '8', set: { label: 'again' }, match: { pitch: 'G' } })
  ];

  const plain = (m: Map<string, Record<string, string>>) => Object.fromEntries([...m.entries()].sort());

  for (const sigle of [undefined, 'CH-1', 'D-2']) {
    it(`writes the same attributes as the engine before generic conditions (siglum ${sigle ?? 'none'})`, () => {
      const now = buildAnnotationIndex(root, rules, sigle);
      const before = legacyIndex(root, rules, sigle);
      assert.deepEqual(plain(now.nc), plain(before.nc));
      assert.deepEqual(plain(now.neume), plain(before.neume));
      assert.deepEqual(plain(now.syllable), plain(before.syllable));
      assert.ok(now.nc.size > 0 && now.neume.size > 0 && now.syllable.size > 0);
    });
  }

  it('writing the fixed note conditions as generic conditions changes nothing', () => {
    const converted = rules.map(withGenericConditions);
    assert.ok(converted.some(r => r.conditions && r.conditions.length > 0));
    assert.ok(converted.every(r => !r.match.pitch && !r.match.noteTypes && r.match.liquescent === undefined && !r.match.flag));
    for (const sigle of [undefined, 'CH-1']) {
      const before = buildAnnotationIndex(root, rules, sigle);
      const after = buildAnnotationIndex(root, converted, sigle);
      assert.deepEqual(plain(after.nc), plain(before.nc));
      assert.deepEqual(plain(after.neume), plain(before.neume));
      assert.deepEqual(plain(after.syllable), plain(before.syllable));
    }
  });
});
