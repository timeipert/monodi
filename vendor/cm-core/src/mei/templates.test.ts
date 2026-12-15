// Templates of the MEI settings: rules and shapes built from a few values (templates.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RULE_TEMPLATES, SHAPE_TEMPLATES, patternRuleFromShape, ruleFromTemplate, ruleTemplateProblem } from './templates.ts';
import { patternNoteCount } from './mapping.model.ts';
import { describeRule } from './rule-text.ts';
import { fieldConditionsProblem, templateProblem } from './rule-fields.ts';

const tpl = (id: string) => RULE_TEMPLATES.find(t => t.id === id)!;

describe('rule templates', () => {
  it('offers five templates; each starts with values that are its own example', () => {
    assert.deepEqual(RULE_TEMPLATES.map(t => t.id), ['pitch-attribute', 'shape-attribute', 'rename-element', 'leave-out', 'label-from-text']);
    for (const t of RULE_TEMPLATES) assert.ok(t.params.length <= 3, t.id);
  });

  it('"every G4" sets the attribute on notes of that pitch only', () => {
    const r = ruleFromTemplate(tpl('pitch-attribute'), { pitch: 'G4', attribute: 'tilt', value: 's' }, 'r1');
    assert.equal(r.id, 'r1');
    assert.equal(r.target, 'nc');
    assert.deepEqual(r.set, { tilt: 's' });
    assert.deepEqual(r.conditions, [{ field: 'note.pitch', op: 'matches', value: '^G4$' }]);
    assert.ok(new RegExp(r.conditions![0].value!).test('G4'));
    assert.ok(!new RegExp(r.conditions![0].value!).test('G44'));
    assert.equal(r.name, 'tilt="s" on G4');
  });

  it('a pitch with a regular-expression character is matched literally', () => {
    const r = ruleFromTemplate(tpl('pitch-attribute'), { pitch: 'B♭3.', attribute: 'x', value: '1' }, 'r');
    assert.ok(new RegExp(r.conditions![0].value!).test('B♭3.'));
    assert.ok(!new RegExp(r.conditions![0].value!).test('B♭3x'));
  });

  it('an empty field falls back to the starting value', () => {
    const r = ruleFromTemplate(tpl('pitch-attribute'), { pitch: '  ' }, 'r');
    assert.deepEqual(r.set, { tilt: 's' });
    assert.equal(ruleTemplateProblem(tpl('pitch-attribute'), { pitch: ' ', attribute: 'a', value: 'b' }), 'Pitch is empty.');
    assert.equal(ruleTemplateProblem(tpl('pitch-attribute'), { pitch: 'G4', attribute: 'a', value: 'b' }), null);
  });

  it('the shape template matches the whole neume and sets the attribute on the neume', () => {
    const r = ruleFromTemplate(tpl('shape-attribute'), {}, 'r');
    assert.equal(r.target, 'neume');
    assert.deepEqual(r.match.neume, { text: '[*ud]', mode: 'whole', ignoreShapes: false });
    assert.deepEqual(r.set, { type: 'torculus' });
  });

  it('the element template renames, the leave-out template writes nothing', () => {
    const rename = ruleFromTemplate(tpl('rename-element'), { noteType: 'Quilisma', name: 'quilisma' }, 'r');
    assert.deepEqual(rename.actions, [{ kind: 'element', name: 'quilisma' }]);
    assert.deepEqual(rename.conditions, [{ field: 'note.type', op: 'is', value: 'Quilisma' }]);
    const out = ruleFromTemplate(tpl('leave-out'), {}, 'r');
    assert.deepEqual(out.actions, [{ kind: 'mode', mode: 'never' }]);
  });

  it('the label template sets a label on the syllable from its text', () => {
    const r = ruleFromTemplate(tpl('label-from-text'), {}, 'r');
    assert.equal(r.target, 'syllable');
    assert.deepEqual(r.set, { label: '{syllable.text|slug}' });
  });

  it('every template builds a rule with valid conditions and a readable sentence', () => {
    for (const t of RULE_TEMPLATES) {
      const r = ruleFromTemplate(t, {}, 'r');
      assert.equal(fieldConditionsProblem(r.conditions), null, t.id);
      for (const value of Object.values(r.set)) assert.equal(templateProblem(value), null, t.id);
      assert.ok(describeRule(r).length > 10, t.id);
      assert.equal(r.enabled, true);
    }
  });
});

describe('shape templates', () => {
  it('lists the five common shapes with a pattern code that has the right note count', () => {
    assert.deepEqual(SHAPE_TEMPLATES.map(s => s.id), ['clivis', 'podatus', 'torculus', 'porrectus', 'scandicus']);
    assert.deepEqual(SHAPE_TEMPLATES.map(s => patternNoteCount(s.pattern)), [2, 2, 3, 3, 3]);
  });

  it('a shape becomes a pattern rule with @type on the neume and one empty entry per note', () => {
    const r = patternRuleFromShape(SHAPE_TEMPLATES[2], 'p1');
    assert.deepEqual(r, { id: 'p1', pattern: '[*ud]', enabled: true, neume: { type: 'torculus' }, nc: [{}, {}, {}] });
  });
});
