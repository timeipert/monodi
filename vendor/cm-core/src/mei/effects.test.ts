// "What is written?": the effects of a profile on one kind of element, with their sources and overrides (effects.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { effectsOf, isUnconditional } from './effects.ts';
import { defaultMeiProfile } from './mapping.model.ts';
import type { MeiAnnotationRule, MeiMappingProfileV2, MeiPatternRule } from './mapping.model.ts';
import type { NoteFlagDef } from '../document/note-flags.ts';

const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule =>
  ({ id: 'r', name: 'rule', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over });

const profile = (rules: MeiAnnotationRule[] = [], patternRules: MeiPatternRule[] = []): MeiMappingProfileV2 =>
  ({ ...defaultMeiProfile(), annotationRules: rules, patternRules });

const virga: NoteFlagDef = { key: 'V', label: 'Virga', abbrev: 'V', mei: { type: 'virga', tilt: 's' }, meiTag: 'virga' };
const find = (list: ReturnType<typeof effectsOf>, source: string, name: string, origin?: string) =>
  list.effects.find(e => e.source === source && e.name === name && (!origin || e.origin.includes(origin)));

describe('what is written: the effects on an element', () => {
  it('lists the export settings first: element name, mode and the attributes of the entity mapping', () => {
    const e = effectsOf(profile(), 'nc');
    assert.equal(e.element, 'nc');
    assert.equal(e.effects[0].source, 'mapping');
    assert.equal(find(e, 'mapping', 'element')!.value, '<nc>');
    assert.equal(find(e, 'mapping', 'mode')!.value, 'always');
    const pname = find(e, 'mapping', 'pname')!;
    assert.match(pname.value, /^‹.+›/);
    assert.equal(pname.always, true);
    assert.ok(e.effects.every(x => x.source === 'mapping'));
  });

  it('adds the effects of flags, pattern rules and annotation rules in the order the export applies them', () => {
    const patterns: MeiPatternRule[] = [{ id: 'p1', pattern: '[*u]', enabled: true, neume: { type: 'clivis' }, nc: [{}, { tilt: 'n' }] }];
    const e = effectsOf(profile([rule({ name: 'R1', set: { tilt: 'se' } })], patterns), 'nc', [virga]);
    const sources = e.effects.map(x => x.source);
    assert.deepEqual([...new Set(sources)], ['mapping', 'flag', 'pattern', 'rule']);
    assert.equal(find(e, 'flag', 'element')!.value, '<virga>');
    assert.equal(find(e, 'flag', 'tilt')!.when, 'the note carries the flag V');
    assert.equal(find(e, 'pattern', 'tilt')!.when, 'note 2 of a neume with the pattern [*u]');
    assert.equal(find(e, 'rule', 'tilt')!.origin, 'Rule "R1"');
  });

  it('shows the neume and syllable effects of their own entity, pattern rules and rules', () => {
    const patterns: MeiPatternRule[] = [{ id: 'p1', pattern: '[*u]', enabled: true, neume: { type: 'clivis' }, nc: [{}, {}] }];
    const neume = effectsOf(profile([rule({ target: 'neume', set: { name: 'x' } })], patterns), 'neume');
    assert.equal(neume.element, 'neume');
    assert.ok(find(neume, 'pattern', 'type'));
    assert.ok(find(neume, 'rule', 'name'));
    const syllable = effectsOf(profile([rule({ target: 'syllable', set: { name: 'x' } })], patterns), 'syllable');
    assert.equal(syllable.element, 'syllable');
    assert.equal(syllable.effects.some(x => x.source === 'pattern' || x.source === 'flag'), false);
    assert.equal(effectsOf(profile([rule({ target: 'nc' })]), 'neume').effects.some(x => x.source === 'rule'), false);
  });

  it('a later effect that applies everywhere overrides an earlier one completely', () => {
    const e = effectsOf(profile([rule({ name: 'First', set: { tilt: 's' } }), rule({ id: 'r2', name: 'Second', set: { tilt: 'n' } })]), 'nc');
    const first = e.effects.find(x => x.origin === 'Rule "First"')!;
    assert.deepEqual(first.overridden, { by: 'Rule "Second"', completely: true });
    assert.equal(e.effects.find(x => x.origin === 'Rule "Second"')!.overridden, undefined);
  });

  it('a later effect with a condition only may override', () => {
    const e = effectsOf(profile([
      rule({ name: 'Everywhere', set: { tilt: 's' } }),
      rule({ id: 'r2', name: 'Only liquescent', match: { liquescent: true }, set: { tilt: 'n' } })
    ]), 'nc', [virga]);
    const every = e.effects.find(x => x.origin === 'Rule "Everywhere"')!;
    assert.equal(every.overridden, undefined);
    assert.deepEqual(every.mayBeOverriddenBy, ['Rule "Only liquescent"']);
    // The flag comes before the unconditional rule, so that rule hides it completely.
    assert.deepEqual(find(e, 'flag', 'tilt')!.overridden, { by: 'Rule "Everywhere"', completely: true });
  });

  it('an unconditional rule hides the flag it follows, and the flag may override the mapping', () => {
    const e = effectsOf(profile([rule({ name: 'All', set: { tilt: 's' } })]), 'nc', [virga]);
    assert.deepEqual(find(e, 'flag', 'tilt')!.overridden, { by: 'Rule "All"', completely: true });
    const e2 = effectsOf(profile(), 'nc', [{ ...virga, mei: { pname: 'x' } }]);
    assert.deepEqual(find(e2, 'mapping', 'pname')!.mayBeOverriddenBy, ['Flag V (Virga)']);
  });

  it('a rule that is switched off or cannot run overrides nothing, and says why', () => {
    const e = effectsOf(profile([
      rule({ name: 'Base', set: { tilt: 's' } }),
      rule({ id: 'off', name: 'Off', enabled: false, set: { tilt: 'n' } }),
      rule({ id: 'bad', name: 'Bad', set: { tilt: '{syllable.txt}' } })
    ]), 'nc');
    assert.equal(e.effects.find(x => x.origin === 'Rule "Base"')!.overridden, undefined);
    assert.equal(e.effects.find(x => x.origin === 'Rule "Off"')!.inactive, 'switched off');
    assert.match(e.effects.find(x => x.origin === 'Rule "Bad"')!.inactive ?? '', /skipped at export: .*not a field/);
  });

  it('element name and write mode are compared like attributes, and conditions are written in words', () => {
    const e = effectsOf(profile([rule({ name: 'Rename', set: {}, match: { pitch: '^G4$' }, actions: [{ kind: 'element', name: 'punctum' }, { kind: 'mode', mode: 'never' }] })]), 'nc', [virga]);
    assert.deepEqual(find(e, 'mapping', 'element')!.mayBeOverriddenBy, ['Flag V (Virga)', 'Rule "Rename"']);
    const rename = find(e, 'rule', 'element')!;
    assert.equal(rename.value, '<punctum>');
    assert.equal(rename.when, 'pitch matches "^G4$"');
    assert.equal(rename.always, false);
    assert.equal(find(e, 'rule', 'mode')!.value, 'never');
  });

  it('isUnconditional is true only for a rule without any condition', () => {
    assert.equal(isUnconditional(rule({})), true);
    assert.equal(isUnconditional(rule({ sigle: 'CH-1' })), false);
    assert.equal(isUnconditional(rule({ conditions: [{ field: 'note.oct', op: 'is', value: '4' }] })), false);
    assert.equal(isUnconditional(rule({ match: { syllableText: 'a' } })), false);
  });
});
