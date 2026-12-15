/**
 * Helpers of the rule builder on the settings page (Settings → MEI Mapping → Annotations → Rules): which fields and
 * operators a condition offers, and the plain-English sentence that describes a rule. No Angular, so the sentence and
 * the menus can be tested without a browser.
 */
import {
  CONDITION_OPERATORS, ConditionOperator, FIELD_LEVELS, FieldCondition, FieldLevel, OperatorDef, RULE_FIELDS, RuleFieldDef, conditionNeedsValue, fieldDef
} from '@monodi/core/mei';

/** Menu titles of the levels a field can belong to, outermost first. */
export const LEVEL_TITLES: Record<FieldLevel, string> = {
  source: 'Manuscript and document',
  formteil: 'Form part',
  line: 'Line',
  syllable: 'Syllable',
  neume: 'Neume',
  note: 'Note'
};

export interface FieldGroup { level: FieldLevel; title: string; fields: RuleFieldDef[] }

/** The fields for a menu, grouped by level. */
export function fieldGroups(): FieldGroup[] {
  return FIELD_LEVELS.map(level => ({ level, title: LEVEL_TITLES[level], fields: RULE_FIELDS.filter(f => f.level === level) }))
    .filter(g => g.fields.length > 0);
}

/** The operators that suit a field; every operator for a field that is not (or no longer) known. */
export function operatorsFor(field: string): OperatorDef[] {
  const def = fieldDef(field);
  return def ? CONDITION_OPERATORS.filter(o => o.types.includes(def.type)) : CONDITION_OPERATORS;
}

export function needsValue(op: ConditionOperator): boolean { return conditionNeedsValue(op); }

/** Conditions the "Add condition" buttons make, each a starting point to complete. */
export type ConditionPreset = 'pitch' | 'noteType' | 'flag' | 'liquescent' | 'syllableType' | 'line' | 'voice' | 'any';

export function newCondition(preset: ConditionPreset): FieldCondition {
  switch (preset) {
    case 'pitch': return { field: 'note.pitch', op: 'matches', value: '' };
    case 'noteType': return { field: 'note.type', op: 'isOneOf', value: '' };
    case 'flag': return { field: 'note.flags', op: 'is', value: '' };
    case 'liquescent': return { field: 'note.liquescent', op: 'is', value: 'true' };
    case 'syllableType': return { field: 'syllable.type', op: 'is', value: 'WithoutNotes' };
    case 'line': return { field: 'line.index', op: 'is', value: '1' };
    case 'voice': return { field: 'neume.voice', op: 'is', value: '2' };
    default: return { field: 'note.pitch', op: 'is', value: '' };
  }
}

/** The condition after its field was changed: the operator and value are kept only while they still make sense. */
export function withField(c: FieldCondition, field: string): FieldCondition {
  const ops = operatorsFor(field);
  const keepOp = ops.some(o => o.op === c.op);
  const op = keepOp ? c.op : ops[0].op;
  const def = fieldDef(field);
  const keepValue = keepOp && (!def?.values || def.values.includes(c.value ?? ''));
  return { field, op, ...(needsValue(op) ? { value: keepValue ? c.value ?? '' : '' } : {}) };
}

/** The condition after its operator was changed: the value is dropped for an operator that needs none. */
export function withOperator(c: FieldCondition, op: ConditionOperator): FieldCondition {
  return { field: c.field, op, ...(needsValue(op) ? { value: c.value ?? '' } : {}) };
}

export { describeCondition, describeRule } from '@monodi/core/mei';
