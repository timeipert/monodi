/**
 * Plain-English wording of annotation rules: one sentence per rule and the "where" part alone. Used by the rule builder
 * (list and editor) and by the view "What is written?" of the MEI settings. No DOM, so it can be tested without a browser.
 */
import type { AnnotationTarget, MeiAnnotationRule } from './mapping.model';
import { CONDITION_OPERATORS, fieldDef } from './rule-fields';
import type { ConditionOperator, FieldCondition } from './rule-fields';

export function conditionNeedsValue(op: ConditionOperator): boolean {
  return CONDITION_OPERATORS.find(o => o.op === op)?.needsValue ?? true;
}

/** Short wording of an operator inside a sentence. */
const SHORT: Record<ConditionOperator, string> = {
  is: 'is', isNot: 'is not', isOneOf: 'is one of', contains: 'contains', matches: 'matches',
  lt: 'is less than', lte: 'is at most', gt: 'is greater than', gte: 'is at least', isSet: 'has a value', isNotSet: 'has no value'
};

/** An id is shown by its first eight characters, so a rule made for one line or syllable stays readable. */
function shown(field: string, value: string): string {
  return field.endsWith('.uuid') && value.length > 8 ? `${value.slice(0, 8)}…` : value;
}

/** "pitch matches "G4"" */
export function describeCondition(c: FieldCondition): string {
  const label = (fieldDef(c.field)?.label ?? c.field).toLowerCase();
  const op = SHORT[c.op] ?? c.op;
  return conditionNeedsValue(c.op) ? `${label} ${op} "${shown(c.field, String(c.value ?? ''))}"` : `${label} ${op}`;
}

/** The conditions of a rule as short phrases, for example `["syllable text matches \"^ky\"", "pitch is \"G4\""]`; empty when the rule applies everywhere. */
export function describeRuleWhere(rule: MeiAnnotationRule): string[] {
  const where: string[] = [];
  const m = rule.match;
  if (m.neume?.text) {
    const which = m.position?.which ?? 'all';
    const only = which === 'all' ? '' : which === 'nth' ? ` (note ${m.position?.nth ?? 1} of the match)` : ` (${which} note of the match)`;
    where.push(`the neume ${m.neume.mode === 'contains' ? 'contains' : 'has'} the pattern "${m.neume.text}"${only}`);
  }
  if (m.syllableText) where.push(`syllable text matches "${m.syllableText}"`);
  if (m.noteTypes?.length) where.push(`note type is one of "${m.noteTypes.join(', ')}"`);
  if (m.pitch) where.push(`pitch matches "${m.pitch}"`);
  if (m.liquescent !== undefined) where.push(m.liquescent ? 'the note is liquescent' : 'the note is not liquescent');
  if (m.flag) where.push(`note flag "${m.flag}" is set`);
  for (const c of rule.conditions ?? []) where.push(describeCondition(c));
  if (rule.sigle) where.push(`manuscript siglum is "${rule.sigle}"`);
  return where;
}

/** The actions of a rule as short phrases: `set @tilt = "s"`, `write it as <punctum>`, `leave it out`. */
export function describeRuleThen(rule: MeiAnnotationRule): string[] {
  const then: string[] = [];
  for (const [name, value] of Object.entries(rule.set)) then.push(`set @${name} = "${value}"`);
  for (const a of rule.actions ?? []) {
    if (a.kind === 'element') then.push(`write it as <${a.name || '…'}>`);
    else then.push(a.mode === 'never' ? 'leave it out' : a.mode === 'several' ? 'write it only when it has several notes' : 'always write it');
  }
  return then;
}

const TARGET_SUBJECT: Record<AnnotationTarget, string> = {
  nc: 'every note',
  neume: 'the neume of every note',
  syllable: 'the syllable of every note'
};

/**
 * One sentence for a rule, for example:
 * `For the neume of every note where syllable text matches "^ky" and pitch is "G4": set @tilt = "s"; write it as <punctum>.`
 */
export function describeRule(rule: MeiAnnotationRule): string {
  const where = describeRuleWhere(rule);
  const then = describeRuleThen(rule);
  const head = `For ${TARGET_SUBJECT[rule.target]}${where.length > 0 ? ' where ' + where.join(' and ') : ''}`;
  return then.length > 0 ? `${head}: ${then.join('; ')}.` : `${head}: nothing yet.`;
}
