import { MeiAnnotationRule } from '@monodi/core/mei';
import { describeCondition, describeRule, fieldGroups, needsValue, newCondition, operatorsFor, withField, withOperator } from './mei-rule-builder';

describe('rule builder helpers', () => {
  const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule =>
    ({ id: 'r', name: 'R', enabled: true, target: 'nc', match: {}, set: {}, ...over });

  it('groups the fields by level, outermost first', () => {
    const groups = fieldGroups();
    expect(groups.map(g => g.level)).toEqual(['source', 'formteil', 'line', 'syllable', 'neume', 'note']);
    expect(groups.find(g => g.level === 'note')!.fields.some(f => f.path === 'note.pitch')).toBeTrue();
  });

  it('offers only the operators that suit a field', () => {
    expect(operatorsFor('note.oct').map(o => o.op)).toContain('gt');
    expect(operatorsFor('note.oct').map(o => o.op)).not.toContain('matches');
    expect(operatorsFor('note.liquescent').map(o => o.op)).not.toContain('contains');
    expect(operatorsFor('syllable.text').map(o => o.op)).not.toContain('gt');
    expect(operatorsFor('no.such.field').length).toBeGreaterThan(5);
    expect(needsValue('isSet')).toBeFalse();
    expect(needsValue('is')).toBeTrue();
  });

  it('keeps operator and value when the field changes only while they still fit', () => {
    expect(withField({ field: 'note.pitch', op: 'matches', value: 'G' }, 'syllable.text')).toEqual({ field: 'syllable.text', op: 'matches', value: 'G' });
    expect(withField({ field: 'note.pitch', op: 'matches', value: 'G' }, 'note.oct')).toEqual({ field: 'note.oct', op: 'is', value: '' });
    expect(withField({ field: 'note.type', op: 'is', value: 'Oriscus' }, 'syllable.type')).toEqual({ field: 'syllable.type', op: 'is', value: '' });
    expect(withOperator({ field: 'note.flags', op: 'is', value: 'V' }, 'isSet')).toEqual({ field: 'note.flags', op: 'isSet' });
    expect(withOperator({ field: 'note.flags', op: 'isSet' }, 'is')).toEqual({ field: 'note.flags', op: 'is', value: '' });
  });

  it('describes a condition in words', () => {
    expect(describeCondition({ field: 'note.pitch', op: 'matches', value: 'G4' })).toBe('pitch matches "G4"');
    expect(describeCondition({ field: 'note.flags', op: 'isSet' })).toBe('note flags has a value');
    expect(describeCondition(newCondition('voice'))).toBe('voice is "2"');
  });

  it('describes a rule as one sentence', () => {
    expect(describeRule(rule({
      target: 'neume', match: { syllableText: '^ky' }, conditions: [{ field: 'note.pitch', op: 'is', value: 'G4' }],
      set: { tilt: 's' }, actions: [{ kind: 'element', name: 'punctum' }]
    }))).toBe('For the neume of every note where syllable text matches "^ky" and pitch is "G4": set @tilt = "s"; write it as <punctum>.');
    expect(describeRule(rule({ set: { label: 'x' } }))).toBe('For every note: set @label = "x".');
    expect(describeRule(rule({}))).toBe('For every note: nothing yet.');
    expect(describeRule(rule({ target: 'syllable', actions: [{ kind: 'mode', mode: 'never' }], sigle: 'CH-1' }))).toBe('For the syllable of every note where manuscript siglum is "CH-1": leave it out.');
  });

  it('describes the neume pattern and the notes of the pattern', () => {
    expect(describeRule(rule({ match: { neume: { text: '[*ud]', mode: 'whole', ignoreShapes: true }, position: { which: 'last' } }, set: { a: '1' } })))
      .toBe('For every note where the neume has the pattern "[*ud]" (last note of the match): set @a = "1".');
    expect(describeRule(rule({ match: { neume: { text: '*u', mode: 'contains', ignoreShapes: true } }, set: { a: '1' } })))
      .toBe('For every note where the neume contains the pattern "*u": set @a = "1".');
  });
});
