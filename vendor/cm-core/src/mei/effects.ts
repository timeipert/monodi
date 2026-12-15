/**
 * "What is written?": every effect that the export profile has on one kind of MEI element (the note `nc`, the `neume`
 * or the `syllable`), in the order in which the export applies them, each with its source and with the later effects
 * that override it.
 *
 * What it is for. An attribute of an element can come from five places: the entity mapping and the body structure
 * (settings Export format), a note flag, a pattern rule (transcription equivalents), an annotation rule, or a person
 * who set it by hand in the editor. This file lists them in one place, so that a person can see what the export writes
 * on an element and why. It only reads the profile: nothing about how the export writes changes.
 *
 * Precedence (see `MEI-ANNOTATIONS.md`, section 1): a later source overrides an earlier one for the same attribute,
 * element name or write mode: mapping, flag, pattern rule, annotation rules in list order, by hand. A source that
 * applies only under a condition (a flag the note carries, a pattern, a rule with conditions) overrides only there.
 * `effectsOf` marks an effect `overridden` and `completely` when a later effect applies everywhere, and lists the later
 * conditional effects in `mayBeOverriddenBy` otherwise. A value set by hand overrides attributes always; it is a note
 * of the list (`byHandNote`) and not a row of it.
 */
import type { AnnotationTarget, MeiAnnotationRule, MeiEntityKey, MeiMappingProfileV2 } from './mapping.model';
import { ENTITY_FIELDS, patternBaseCode } from './mapping.model';
import { bodyStructureOf, effectiveNeumeMode, effectiveSyllableMode } from './structure';
import { ruleProblem } from './annotations';
import { describeRuleWhere } from './rule-text';
import type { NoteFlagDef } from '../document/note-flags';

/** Where an effect comes from, in order of precedence (a later one overrides an earlier one). */
export type EffectSource = 'mapping' | 'flag' | 'pattern' | 'rule';

export const EFFECT_SOURCES: { key: EffectSource; label: string; where: string }[] = [
  { key: 'mapping', label: 'Export settings', where: 'Export format → Elements and Levels' },
  { key: 'flag', label: 'Note flag', where: 'Annotations → Flags' },
  { key: 'pattern', label: 'Pattern rule', where: 'Annotations → Patterns' },
  { key: 'rule', label: 'Rule', where: 'Annotations → Rules' }
];

/** What an effect changes: an attribute, the element name, or whether the element is written. */
export type EffectKind = 'attribute' | 'element' | 'mode';

export interface Effect {
  /** Stable key within one list: source, origin and what it changes. */
  id: string;
  source: EffectSource;
  kind: EffectKind;
  /** Attribute name without `@`; `element` for the element name, `mode` for the write mode. */
  name: string;
  /** What is written: fixed text, a template, or a data field in angle quotes such as `‹pitch letter›`. */
  value: string;
  /** Who it comes from, for example `Note (nc) in Elements`, `Flag V (Virga)`, `Rule "tilt of virga"`. */
  origin: string;
  /** Id of the annotation rule or pattern rule, for a link to it. */
  ruleId?: string;
  /** When it applies, in words; empty when it applies at every element of this kind. */
  when: string;
  /** Applies at every element of this kind (no condition). */
  always: boolean;
  /** The rule is switched off, or has a problem and is skipped at export: it does not override anything. */
  inactive?: string;
  /** A later effect on the same attribute (element name, mode) that applies everywhere hides this one. */
  overridden?: { by: string; completely: boolean };
  /** Later effects on the same thing that apply only under a condition: this one still applies where none of them does. */
  mayBeOverriddenBy: string[];
}

export interface ElementEffects {
  target: AnnotationTarget;
  /** Name of the element as the entity mapping gives it. */
  element: string;
  effects: Effect[];
  /** Always shown under the list: what overrides all of it. */
  byHandNote: string;
}

const TARGET_ENTITY: Record<AnnotationTarget, MeiEntityKey> = { nc: 'note', neume: 'neume', syllable: 'syllable' };
const TARGET_LABEL: Record<AnnotationTarget, string> = { nc: 'Note (nc)', neume: 'Neume', syllable: 'Syllable' };

function fieldValue(entity: MeiEntityKey, key: string): string {
  const f = ENTITY_FIELDS[entity]?.find(x => x.key === key);
  return `‹${(f?.label ?? key).toLowerCase()}›`;
}

/** The effects of the entity mapping and of the body structure on an element, in the order the export writes them. */
function mappingEffects(profile: MeiMappingProfileV2, target: AnnotationTarget): Effect[] {
  const entity = TARGET_ENTITY[target];
  const rule = profile.entities[entity];
  const structure = bodyStructureOf(profile);
  const origin = `${TARGET_LABEL[target]} in Elements`;
  const out: Effect[] = [];
  const add = (kind: EffectKind, name: string, value: string, org: string, when = '') =>
    out.push({ id: `mapping|${org}|${kind}|${name}`, source: 'mapping', kind, name, value, origin: org, when, always: when === '', mayBeOverriddenBy: [] });

  add('element', 'element', `<${rule.tag}>`, origin);
  if (target === 'neume') add('mode', 'mode', effectiveNeumeMode(profile, structure), 'Neume in Levels');
  else if (target === 'syllable') add('mode', 'mode', effectiveSyllableMode(profile, structure), 'Syllable in Levels');
  else add('mode', 'mode', rule.enabled ? 'always' : 'never', origin);
  for (const a of rule.attributes) {
    const value = a.source === 'field' ? fieldValue(entity, a.value) : a.value;
    add('attribute', a.name, a.omitIfEmpty && a.source === 'field' ? `${value} (left out when empty)` : value, origin);
  }
  if (target === 'nc' && structure.stem.form === 'attribute' && structure.stem.attribute.trim()) {
    add('attribute', structure.stem.attribute.trim(), `${structure.stem.up} or ${structure.stem.down}`, 'Stem of a note in Levels', 'the note head has a stem (type Ascending or Descending)');
  }
  return out;
}

function flagEffects(flags: NoteFlagDef[]): Effect[] {
  const out: Effect[] = [];
  for (const f of flags) {
    const origin = `Flag ${f.key} (${f.label})`;
    const when = `the note carries the flag ${f.key}`;
    if (f.meiTag) out.push({ id: `flag|${f.key}|element`, source: 'flag', kind: 'element', name: 'element', value: `<${f.meiTag}>`, origin, when, always: false, mayBeOverriddenBy: [] });
    for (const [name, value] of Object.entries(f.mei ?? {})) {
      out.push({ id: `flag|${f.key}|attribute|${name}`, source: 'flag', kind: 'attribute', name, value, origin, when, always: false, mayBeOverriddenBy: [] });
    }
  }
  return out;
}

function patternEffects(profile: MeiMappingProfileV2, target: AnnotationTarget): Effect[] {
  const out: Effect[] = [];
  if (target === 'syllable') return out;
  for (const r of profile.patternRules ?? []) {
    const code = patternBaseCode(r.pattern);
    const origin = `Pattern ${code}${r.sigle ? ` (${r.sigle})` : ''}`;
    const sigle = r.sigle ? ` in manuscript ${r.sigle}` : '';
    const inactive = r.enabled ? undefined : 'switched off';
    if (target === 'neume') {
      for (const [name, value] of Object.entries(r.neume ?? {})) {
        out.push({ id: `pattern|${r.id}|neume|${name}`, source: 'pattern', kind: 'attribute', name, value, origin, ruleId: r.id, when: `the neume has the pattern ${code}${sigle}`, always: false, inactive, mayBeOverriddenBy: [] });
      }
    } else {
      r.nc.forEach((attrs, i) => {
        for (const [name, value] of Object.entries(attrs)) {
          out.push({ id: `pattern|${r.id}|nc${i}|${name}`, source: 'pattern', kind: 'attribute', name, value, origin, ruleId: r.id, when: `note ${i + 1} of a neume with the pattern ${code}${sigle}`, always: false, inactive, mayBeOverriddenBy: [] });
        }
      });
    }
  }
  return out;
}

/** True when a rule applies at every element of its kind: no condition of any kind. */
export function isUnconditional(rule: MeiAnnotationRule): boolean {
  return describeRuleWhere(rule).length === 0;
}

function ruleEffects(profile: MeiMappingProfileV2, target: AnnotationTarget): Effect[] {
  const out: Effect[] = [];
  for (const r of profile.annotationRules ?? []) {
    if (r.target !== target) continue;
    const origin = `Rule "${r.name}"`;
    const where = describeRuleWhere(r);
    const problem = ruleProblem(r);
    const inactive = !r.enabled ? 'switched off' : problem ? `skipped at export: ${problem}` : undefined;
    const base = { source: 'rule' as const, origin, ruleId: r.id, when: where.join(' and '), always: where.length === 0, inactive, mayBeOverriddenBy: [] as string[] };
    for (const [name, value] of Object.entries(r.set)) out.push({ ...base, id: `rule|${r.id}|attribute|${name}`, kind: 'attribute', name, value });
    for (const a of r.actions ?? []) {
      if (a.kind === 'element') out.push({ ...base, id: `rule|${r.id}|element`, kind: 'element', name: 'element', value: `<${a.name}>` });
      else out.push({ ...base, id: `rule|${r.id}|mode`, kind: 'mode', name: 'mode', value: a.mode });
    }
  }
  return out;
}

/** Marks which effects are overridden, working through each attribute (or element name, or mode) separately. */
function markOverrides(effects: Effect[]): void {
  const groups = new Map<string, Effect[]>();
  for (const e of effects) {
    const key = `${e.kind}|${e.name}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(e);
  }
  for (const list of groups.values()) {
    list.forEach((e, i) => {
      const later = list.slice(i + 1).filter(l => !l.inactive);
      const everywhere = [...later].reverse().find(l => l.always);
      if (everywhere) e.overridden = { by: everywhere.origin, completely: true };
      else e.mayBeOverriddenBy = later.map(l => l.origin);
    });
  }
}

/** All effects of the profile on one kind of element, in the order the export applies them. */
export function effectsOf(profile: MeiMappingProfileV2, target: AnnotationTarget, flags: NoteFlagDef[] = []): ElementEffects {
  const effects = [
    ...mappingEffects(profile, target),
    ...(target === 'nc' ? flagEffects(flags) : []),
    ...patternEffects(profile, target),
    ...ruleEffects(profile, target)
  ];
  markOverrides(effects);
  const element = profile.entities[TARGET_ENTITY[target]].tag;
  return {
    target, element, effects,
    byHandNote: 'An attribute set by hand in the editor (right-click → MEI attributes) overrides every row above, on that element only.'
  };
}
