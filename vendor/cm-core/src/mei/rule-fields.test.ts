// Generic conditions and value templates of the annotation rules (rule-fields.ts, annotations.ts). No DOM needed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  collectSites, evalFieldCondition, fieldConditionProblem, fieldProblem, fillTemplate, neumeEntries, readField, templateProblem,
  withNeume, withNote, RULE_FIELDS
} from './rule-fields.ts';
import type { RuleScope } from './rule-fields.ts';
import { buildAnnotationIndex, matchRule, previewRule, ruleProblem } from './annotations.ts';
import type { MeiAnnotationRule } from './mapping.model.ts';
import type { Note, RootContainer, Syllable } from '../document/model.ts';

const note = (uuid: string, base: Note['base'] = 'G', over: Partial<Note> = {}): Note =>
  ({ uuid, base, octave: 4, noteType: 'Normal', liquescent: false, focus: false, ...over });

const syllable = (uuid: string, text: string, neumes: Note[][][], over: Partial<Syllable> = {}): Syllable => ({
  kind: 'Syllable', uuid, text, syllableType: 'Normal',
  notes: { spaced: neumes.map(groups => ({ nonSpaced: groups.map(grouped => ({ grouped })) })) },
  ...over
});

/**
 * Two form parts. Form part 1 (data signatur = "A1") has line 1 with "Ky" (one neume of two notes, the second carries
 * flag V) and "ri" (no notes, type WithoutNotes). Form part 2 has line 2 with "e" (a second voice with one neume).
 */
function sampleRoot(): RootContainer {
  const ky = syllable('s1', 'Ky', [[[note('n1'), note('n2', 'A', { flags: ['V'], liquescent: true })]]]);
  const ri = syllable('s2', 'ri', [], { syllableType: 'WithoutNotes' });
  const e = syllable('s3', 'Ée', [[[note('n3', 'C', { octave: 5 })]]], {
    additionalMelodies: [{ spaced: [{ nonSpaced: [{ grouped: [note('n4', 'E')] }] }] }]
  });
  return {
    kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1',
    children: [
      { kind: 'FormteilContainer', uuid: 'f1', data: [{ name: 'signatur', data: 'A1' }], children: [{ kind: 'ZeileContainer', uuid: 'z1', children: [ky, ri] }] },
      { kind: 'FormteilContainer', uuid: 'f2', data: [], children: [{ kind: 'ZeileContainer', uuid: 'z2', voiceCount: 2, notation: 'adiastematic', children: [e] }] }
    ]
  };
}

function scopeOf(root: RootContainer, syllableUuid: string, noteUuid?: string, sigle?: string): RuleScope {
  const site = collectSites(root, sigle).find(s => s.syllable.uuid === syllableUuid)!;
  if (!noteUuid) return site.scope;
  for (const entry of neumeEntries(site.syllable)) {
    const n = entry.neume.nonSpaced.flatMap(g => g.grouped).find(x => x.uuid === noteUuid);
    if (n) return withNote(withNeume(site.scope, entry), n);
  }
  throw new Error('note not found');
}

const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule => ({
  id: 'r', name: 'rule', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over
});

describe('reading a field', () => {
  const root = sampleRoot();

  it('reads every level above the note', () => {
    const s = scopeOf(root, 's1', 'n2', 'CH-1');
    assert.equal(readField(s, 'source.siglum'), 'CH-1');
    assert.equal(readField(s, 'document.type'), 'Level1');
    assert.equal(readField(s, 'formteil.index'), 1);
    assert.equal(readField(s, 'formteil.data.signatur'), 'A1');
    assert.equal(readField(s, 'line.index'), 1);
    assert.equal(readField(s, 'line.notation'), 'diastematic');
    assert.equal(readField(s, 'syllable.text'), 'Ky');
    assert.equal(readField(s, 'syllable.index'), 1);
    assert.equal(readField(s, 'syllable.notes'), 2);
    assert.equal(readField(s, 'neume.pattern'), '[*uLV]');
    assert.equal(readField(s, 'neume.groups'), 1);
    assert.equal(readField(s, 'neume.notes'), 2);
    assert.equal(readField(s, 'note.pitch'), 'A4');
    assert.equal(readField(s, 'note.pname'), 'a');
    assert.equal(readField(s, 'note.index'), 2);
    assert.equal(readField(s, 'note.liquescent'), true);
    assert.deepEqual(readField(s, 'note.flags'), ['V']);
  });

  it('counts syllables, lines and form parts over the whole document, and voices from 1', () => {
    const s = scopeOf(root, 's3', 'n4');
    assert.equal(readField(s, 'syllable.index'), 3);
    assert.equal(readField(s, 'syllable.indexInLine'), 1);
    assert.equal(readField(s, 'line.index'), 2);
    assert.equal(readField(s, 'line.voices'), 2);
    assert.equal(readField(s, 'line.notation'), 'adiastematic');
    assert.equal(readField(s, 'formteil.index'), 2);
    assert.equal(readField(s, 'neume.voice'), 2);
    assert.equal(readField(s, 'neume.index'), 2);
  });

  it('gives no value for a level that does not apply, and reads hand-set attributes', () => {
    assert.equal(readField(scopeOf(root, 's2'), 'note.pitch'), undefined);
    assert.equal(readField(scopeOf(root, 's2'), 'neume.pattern'), undefined);
    const withAttrs = sampleRoot();
    (withAttrs.children[0] as any).children[0].children[0].notes.spaced[0].nonSpaced[0].grouped[0].meiAttrs = { tilt: 's' };
    (withAttrs.children[0] as any).children[0].children[0].meiAttrs = { type: 'x' };
    const s = scopeOf(withAttrs, 's1', 'n1');
    assert.equal(readField(s, 'note.mei.tilt'), 's');
    assert.equal(readField(s, 'note.mei.curve'), undefined);
    assert.equal(readField(s, 'syllable.mei.type'), 'x');
  });

  it('reads every field of the catalogue without throwing', () => {
    const s = scopeOf(root, 's1', 'n1');
    for (const f of RULE_FIELDS) assert.doesNotThrow(() => readField(s, f.path), f.path);
  });
});

describe('conditions', () => {
  const root = sampleRoot();
  const at = (syl: string, n?: string) => scopeOf(root, syl, n);

  it('compares text, numbers, booleans and lists', () => {
    assert.ok(evalFieldCondition({ field: 'syllable.text', op: 'is', value: 'Ky' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'syllable.text', op: 'isNot', value: 'ri' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'note.letter', op: 'isOneOf', value: 'C, G ,E' }, at('s1', 'n1')));
    assert.ok(!evalFieldCondition({ field: 'note.letter', op: 'isOneOf', value: 'C,E' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'note.oct', op: 'isOneOf', value: '4,5' }, at('s3', 'n3')));
    assert.ok(evalFieldCondition({ field: 'note.flags', op: 'isOneOf', value: 'X,V' }, at('s1', 'n2')));
    assert.match(fieldConditionProblem({ field: 'note.letter', op: 'isOneOf', value: ' , ' }) ?? '', /lists no value/);
    assert.ok(evalFieldCondition({ field: 'syllable.text', op: 'contains', value: 'Y' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'syllable.text', op: 'matches', value: '^k.$' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'note.oct', op: 'gte', value: '5' }, at('s3', 'n3')));
    assert.ok(!evalFieldCondition({ field: 'note.oct', op: 'gt', value: '5' }, at('s3', 'n3')));
    assert.ok(evalFieldCondition({ field: 'note.liquescent', op: 'is', value: 'true' }, at('s1', 'n2')));
    assert.ok(evalFieldCondition({ field: 'note.flags', op: 'is', value: 'V' }, at('s1', 'n2')));
    assert.ok(evalFieldCondition({ field: 'note.flags', op: 'matches', value: '^v$' }, at('s1', 'n2')));
    assert.ok(!evalFieldCondition({ field: 'note.flags', op: 'contains', value: 'V' }, at('s1', 'n1')));
  });

  it('"has a value" tests existence; every other operator is false where the level does not apply', () => {
    assert.ok(evalFieldCondition({ field: 'note.flags', op: 'isSet' }, at('s1', 'n2')));
    assert.ok(evalFieldCondition({ field: 'note.flags', op: 'isNotSet' }, at('s1', 'n1')));
    assert.ok(evalFieldCondition({ field: 'formteil.data.signatur', op: 'isSet' }, at('s1')));
    assert.ok(evalFieldCondition({ field: 'formteil.data.signatur', op: 'isNotSet' }, at('s3')));
    assert.ok(evalFieldCondition({ field: 'note.pitch', op: 'isNotSet' }, at('s2')));
    assert.ok(!evalFieldCondition({ field: 'note.pitch', op: 'isNot', value: 'C4' }, at('s2')));
  });

  it('reports why a condition cannot be evaluated, and never holds then', () => {
    assert.match(fieldConditionProblem({ field: 'syllable.txt', op: 'is', value: 'a' }) ?? '', /not a field.*Fields of "syllable"/);
    assert.match(fieldConditionProblem({ field: 'syllable.text', op: 'is' }) ?? '', /no value/);
    assert.match(fieldConditionProblem({ field: 'syllable.text', op: 'matches', value: '(' }) ?? '', /regular expression/);
    assert.match(fieldConditionProblem({ field: 'syllable.text', op: 'gt', value: '1' }) ?? '', /does not apply/);
    assert.match(fieldConditionProblem({ field: 'note.oct', op: 'gt', value: 'x' }) ?? '', /not a number/);
    assert.equal(fieldConditionProblem({ field: 'note.mei.tilt', op: 'is', value: 's' }), null);
    assert.equal(fieldProblem('note.pitch'), null);
    assert.ok(!evalFieldCondition({ field: 'syllable.txt', op: 'isNotSet' }, at('s1')));
  });
});

describe('value templates', () => {
  const root = sampleRoot();
  const s = scopeOf(root, 's3', 'n3');

  it('fills fields of every level, with functions', () => {
    assert.equal(fillTemplate('{note.pname}{note.oct}', s), 'c5');
    assert.equal(fillTemplate('{syllable.text|slug}', s), 'ee');
    assert.equal(fillTemplate('{syllable.text|upper}', s), 'ÉE');
    assert.equal(fillTemplate('s{syllable.index|pad:3}-n{neume.index}', s), 's003-n1');
    assert.equal(fillTemplate('{line.index}/{formteil.index}', s), '2/2');
  });

  it('keeps the old placeholders working', () => {
    assert.equal(fillTemplate('{pname}{oct} {syllable} {index}', scopeOf(root, 's1', 'n2')), 'a4 Ky 2');
  });

  it('leaves a word that is no field as written, and gives an empty string for a level that does not apply', () => {
    assert.equal(fillTemplate('{x} {note.pname}', scopeOf(root, 's2')), '{x} ');
    assert.equal(fillTemplate('{note.pname|nope}', s), '{note.pname|nope}');
  });

  it('reports a placeholder that looks like a field path but is not one', () => {
    assert.equal(templateProblem('{x}'), null);
    assert.equal(templateProblem('{syllable.text|slug}-{pname}'), null);
    assert.equal(templateProblem('{x.y}'), null);
    assert.match(templateProblem('{syllable.txt}') ?? '', /not a field/);
    assert.match(templateProblem('{syllable.text|shout}') ?? '', /not a function/);
    assert.match(templateProblem('{syllable.index|pad:x}') ?? '', /not a function/);
  });
});

describe('rules with generic conditions', () => {
  const root = sampleRoot();
  const keysOf = (m: Map<string, unknown>) => [...m.keys()].sort();

  it('a condition on the line restricts a rule to that line', () => {
    const idx = buildAnnotationIndex(root, [rule({ conditions: [{ field: 'line.index', op: 'is', value: '2' }] })]);
    assert.deepEqual(keysOf(idx.nc), ['n3', 'n4']);
  });

  it('conditions combine with each other and with the fixed conditions', () => {
    const idx = buildAnnotationIndex(root, [rule({
      match: { noteTypes: ['Normal'] },
      conditions: [{ field: 'syllable.text', op: 'is', value: 'Ky' }, { field: 'note.flags', op: 'contains', value: 'V' }]
    })]);
    assert.deepEqual(keysOf(idx.nc), ['n2']);
  });

  it('a rule for a voice and for a form part data field', () => {
    assert.deepEqual(keysOf(buildAnnotationIndex(root, [rule({ conditions: [{ field: 'neume.voice', op: 'gt', value: '1' }] })]).nc), ['n4']);
    assert.deepEqual(keysOf(buildAnnotationIndex(root, [rule({ conditions: [{ field: 'formteil.data.signatur', op: 'is', value: 'A1' }] })]).nc), ['n1', 'n2']);
  });

  it('source.siglum sees the siglum the export is given', () => {
    const r = rule({ conditions: [{ field: 'source.siglum', op: 'is', value: 'CH-1' }] });
    assert.equal(buildAnnotationIndex(root, [r], 'CH-1').nc.size, 4);
    assert.equal(buildAnnotationIndex(root, [r], 'D-2').nc.size, 0);
    assert.equal(buildAnnotationIndex(root, [r]).nc.size, 0);
  });

  it('a syllable rule can hold for a syllable without notes', () => {
    const r = rule({ target: 'syllable', conditions: [{ field: 'syllable.type', op: 'is', value: 'WithoutNotes' }], set: { type: '{syllable.text}' } });
    const idx = buildAnnotationIndex(root, [r]);
    assert.deepEqual(keysOf(idx.syllable), ['s2']);
    assert.deepEqual(idx.syllable.get('s2'), { type: 'ri' });
    assert.equal(previewRule(root, r).count, 1);
    // A condition that looks at the notes does not hold for a syllable without notes.
    const onNotes = buildAnnotationIndex(root, [rule({ target: 'syllable', conditions: [{ field: 'note.pname', op: 'isNotSet' }] })]);
    assert.equal(onNotes.syllable.has('s2'), false);
  });

  it('values read the place of each match', () => {
    const idx = buildAnnotationIndex(root, [rule({ set: { label: '{syllable.text|slug}-{neume.index}-{note.index}' } })]);
    assert.deepEqual(idx.nc.get('n2'), { label: 'ky-1-2' });
    assert.deepEqual(idx.nc.get('n4'), { label: 'ee-2-1' });
  });

  it('a rule with a bad condition or a bad placeholder is reported and skipped', () => {
    const badField = rule({ conditions: [{ field: 'note.pich', op: 'is', value: 'G4' }] });
    const badTemplate = rule({ set: { label: '{syllable.txt}' } });
    assert.match(ruleProblem(badField) ?? '', /not a field/);
    assert.match(ruleProblem(badTemplate) ?? '', /value of "label".*not a field/);
    assert.equal(matchRule(root, badField).length, 0);
    assert.equal(buildAnnotationIndex(root, [badField, badTemplate]).nc.size, 0);
  });
});

describe('rule actions: element name and write mode', () => {
  const root = sampleRoot();

  it('a rule can carry actions and no attribute', () => {
    const r = rule({ set: {}, actions: [{ kind: 'element', name: 'virga' }] });
    assert.equal(ruleProblem(r), null);
    assert.match(ruleProblem(rule({ set: {} })) ?? '', /no attribute and has no action/);
  });

  it('renames the elements a rule matches, and gives the name of a template per match', () => {
    const idx = buildAnnotationIndex(root, [
      rule({ set: {}, conditions: [{ field: 'note.flags', op: 'contains', value: 'V' }], actions: [{ kind: 'element', name: 'virga' }] }),
      rule({ set: {}, target: 'neume', conditions: [{ field: 'neume.voice', op: 'is', value: '2' }], actions: [{ kind: 'element', name: 'v{neume.voice}-{note.type|lower}' }] })
    ]);
    assert.deepEqual([...idx.elementName.nc.entries()], [['n2', 'virga']]);
    assert.deepEqual([...idx.elementName.neume.entries()], [['n4', 'v2-normal']]);
    assert.equal(idx.nc.size, 0, 'a rule without attributes writes no attribute entry');
  });

  it('a name that a template fills with something that is no element name is not set', () => {
    // The text of syllable s3 is "Ée": it starts with a letter that is not allowed in a name.
    const idx = buildAnnotationIndex(root, [rule({ target: 'syllable', set: {}, actions: [{ kind: 'element', name: '{syllable.text}' }] })]);
    assert.equal(idx.elementName.syllable.get('s3'), undefined);
    assert.equal(idx.elementName.syllable.get('s1'), 'Ky');
  });

  it('sets the write mode, and the later rule wins per kind of action', () => {
    const idx = buildAnnotationIndex(root, [
      rule({ target: 'neume', set: {}, actions: [{ kind: 'mode', mode: 'never' }, { kind: 'element', name: 'first' }] }),
      rule({ target: 'neume', set: {}, conditions: [{ field: 'neume.voice', op: 'is', value: '1' }], actions: [{ kind: 'element', name: 'second' }] }),
      rule({ target: 'neume', set: {}, conditions: [{ field: 'syllable.text', op: 'is', value: 'Ky' }], actions: [{ kind: 'mode', mode: 'several' }] })
    ]);
    assert.equal(idx.elementName.neume.get('n1'), 'second');
    assert.equal(idx.elementName.neume.get('n4'), 'first');
    assert.equal(idx.mode.neume.get('n1'), 'several');
    assert.equal(idx.mode.neume.get('n3'), 'never');
  });

  it('reports an action that cannot run, and skips the rule', () => {
    assert.match(ruleProblem(rule({ set: {}, actions: [{ kind: 'element', name: '' }] })) ?? '', /empty/);
    assert.match(ruleProblem(rule({ set: {}, actions: [{ kind: 'element', name: 'a:b' }] })) ?? '', /not an element name/);
    assert.match(ruleProblem(rule({ set: {}, actions: [{ kind: 'element', name: '{syllable.txt}' }] })) ?? '', /not a field/);
    assert.match(ruleProblem(rule({ set: {}, actions: [{ kind: 'mode', mode: 'several' }] })) ?? '', /does not apply to a note/);
    assert.match(ruleProblem(rule({ target: 'syllable', set: {}, actions: [{ kind: 'mode', mode: 'several' }] })) ?? '', /does not apply to a syllable/);
    assert.equal(ruleProblem(rule({ target: 'neume', set: {}, actions: [{ kind: 'mode', mode: 'several' }] })), null);
    const idx = buildAnnotationIndex(root, [rule({ set: { label: 'x' }, actions: [{ kind: 'mode', mode: 'several' }] })]);
    assert.equal(idx.nc.size, 0);
    assert.equal(idx.mode.nc.size, 0);
  });

  it('attributes and actions of one rule go to the same elements', () => {
    const idx = buildAnnotationIndex(root, [rule({ set: { type: 'v' }, conditions: [{ field: 'note.flags', op: 'contains', value: 'V' }], actions: [{ kind: 'mode', mode: 'never' }] })]);
    assert.deepEqual([...idx.nc.entries()], [['n2', { type: 'v' }]]);
    assert.deepEqual([...idx.mode.nc.entries()], [['n2', 'never']]);
  });
});
