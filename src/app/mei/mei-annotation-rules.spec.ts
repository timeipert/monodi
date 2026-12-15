import { MeiAnnotationRule } from '@monodi/core/mei';
import { sanitizeAnnotationRules } from './mei-annotation-rules';

describe('sanitizeAnnotationRules', () => {
  const stored = (over: object = {}) => ({ id: 'a', name: 'A', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over });

  it('keeps a rule stored before generic conditions as it is, without a conditions field', () => {
    const [r] = sanitizeAnnotationRules([stored({ match: { pitch: '^G4$' } })]);
    expect(r).toEqual({ id: 'a', name: 'A', enabled: true, target: 'nc', match: { pitch: '^G4$' }, set: { label: 'x' } } as MeiAnnotationRule);
    expect('conditions' in r).toBeFalse();
  });

  it('keeps well-formed generic conditions, also for a field that does not exist (the rules page warns about it)', () => {
    const [r] = sanitizeAnnotationRules([stored({ conditions: [
      { field: 'line.index', op: 'is', value: '2' },
      { field: 'note.flags', op: 'isSet' },
      { field: 'old.field', op: 'is', value: 'x' }
    ] })]);
    expect(r.conditions).toEqual([
      { field: 'line.index', op: 'is', value: '2' },
      { field: 'note.flags', op: 'isSet' },
      { field: 'old.field', op: 'is', value: 'x' }
    ]);
  });

  it('drops a condition without a field or with an unknown operator, and the list when nothing is left', () => {
    const [r] = sanitizeAnnotationRules([stored({ conditions: [{ field: '', op: 'is' }, { field: 'note.oct', op: 'near', value: '4' }, null, 3] })]);
    expect('conditions' in r).toBeFalse();
  });

  it('keeps well-formed actions, also one that cannot run, and drops malformed ones', () => {
    const [r] = sanitizeAnnotationRules([stored({ set: {}, actions: [
      { kind: 'element', name: 'virga' }, { kind: 'element', name: 'a:b' }, { kind: 'mode', mode: 'never' },
      { kind: 'mode', mode: 'sometimes' }, { kind: 'element' }, { kind: 'unknown' }, null
    ] })]);
    expect(r.actions).toEqual([{ kind: 'element', name: 'virga' }, { kind: 'element', name: 'a:b' }, { kind: 'mode', mode: 'never' }]);
    expect('actions' in sanitizeAnnotationRules([stored({ actions: [] })])[0]).toBeFalse();
  });
});
