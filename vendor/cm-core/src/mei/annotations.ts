/**
 * MEI annotations: attributes on `<nc>`, `<neume>` and `<syllable>` that come from rules or from the
 * person editing, on top of what the entity mapping and the pattern rules write.
 *
 * Two sources, merged at export by `emitMei`:
 *   - annotation rules (`MeiAnnotationRule`, in the profile): `buildAnnotationIndex` evaluates them once
 *     per document and returns the attributes per note, neume and syllable;
 *   - attributes set by hand (`Note.meiAttrs`, `Note.meiNeumeAttrs`, `Syllable.meiAttrs`): they win.
 * Angular-free, so the dialog, the headless export and the tests use it directly.
 */
import * as VM from '../document/model';
import type { AnnotationTarget, MeiAnnotationRule, RuleAction } from './mapping.model';
import type { MeiLevelMode } from './structure';
import { compileNeumeQuery, neumesOfSyllable, pickTargetNotes } from '../document/flag-patterns';
import { isValidAttributeName } from './schema-catalog';
import {
  FIELD_LEVELS, collectSites, conditionsDeepestLevel, evalFieldConditions, fieldConditionsProblem, fillTemplate,
  neumeEntries, templateProblem, withNeume, withNote
} from './rule-fields';
import type { FieldCondition, RuleScope } from './rule-fields';

export type AttrMap = Record<string, string>;

export interface AnnotationIndex {
  /** note uuid → attributes for its `<nc>` */
  nc: Map<string, AttrMap>;
  /** uuid of the neume's first note → attributes for the `<neume>` */
  neume: Map<string, AttrMap>;
  /** syllable uuid → attributes for the `<syllable>` */
  syllable: Map<string, AttrMap>;
  /** Element name set by a rule (action `element`), under the same keys as the attributes. */
  elementName: { nc: Map<string, string>; neume: Map<string, string>; syllable: Map<string, string> };
  /** Write mode set by a rule (action `mode`), under the same keys as the attributes. */
  mode: { nc: Map<string, MeiLevelMode>; neume: Map<string, MeiLevelMode>; syllable: Map<string, MeiLevelMode> };
}

export function emptyIndex(): AnnotationIndex {
  return {
    nc: new Map(), neume: new Map(), syllable: new Map(),
    elementName: { nc: new Map(), neume: new Map(), syllable: new Map() },
    mode: { nc: new Map(), neume: new Map(), syllable: new Map() }
  };
}

/**
 * First note of a neume, or undefined when it has none. Generic so that a caller with its own note type (the app's
 * `Note` has enums where the shared one has string literals) gets that type back.
 */
export function firstNoteOf<N extends VM.Note>(neume: { nonSpaced: { grouped: N[] }[] }): N | undefined {
  for (const g of neume.nonSpaced) if (g.grouped.length > 0) return g.grouped[0];
  return undefined;
}

function notesOfNeume(neume: VM.NonSpaced): VM.Note[] {
  return neume.nonSpaced.flatMap(g => g.grouped);
}

function safeRegex(source: string | undefined): RegExp | null | 'none' {
  if (!source) return 'none';
  try { return new RegExp(source, 'i'); } catch { return null; }
}

/** Why the conditions of a rule cannot be evaluated (null = fine): an invalid regular expression or pattern code, or a generic condition that cannot be evaluated. */
export function conditionProblem(rule: MeiAnnotationRule): string | null {
  if (safeRegex(rule.match.syllableText) === null) return 'The syllable text is not a valid regular expression.';
  if (safeRegex(rule.match.pitch) === null) return 'The pitch is not a valid regular expression.';
  if (rule.match.neume?.text && !compileNeumeQuery(rule.match.neume)) return 'The neume pattern is not valid (use * u d e ? [ ]).';
  return fieldConditionsProblem(rule.conditions);
}

/** An element name a rule may write: letters, digits, `_`, `-`, `.`, starting with a letter or `_`; no prefix. */
const ELEMENT_NAME = /^[A-Za-z_][\w.-]*$/;

/** The write modes each target accepts. */
export const MODES_OF_TARGET: Record<AnnotationTarget, MeiLevelMode[]> = {
  nc: ['always', 'never'],
  neume: ['always', 'several', 'never'],
  syllable: ['always', 'never']
};

/** Why an action cannot run on `target` (null = fine). */
export function actionProblem(action: RuleAction, target: AnnotationTarget): string | null {
  if (action.kind === 'element') {
    if (!action.name.trim()) return 'The element name is empty.';
    const tpl = templateProblem(action.name);
    if (tpl) return `The element name: ${tpl}`;
    if (!action.name.includes('{') && !ELEMENT_NAME.test(action.name.trim())) return `"${action.name}" is not an element name (letters, digits, _ - . only, no prefix).`;
    return null;
  }
  if (action.kind === 'mode') {
    if (!MODES_OF_TARGET[target].includes(action.mode)) return `The mode "${action.mode}" does not apply to ${target === 'nc' ? 'a note' : target === 'neume' ? 'a neume' : 'a syllable'} (use ${MODES_OF_TARGET[target].join(', ')}).`;
    return null;
  }
  return 'Unknown action.';
}

/** Why a rule cannot run (null = fine): a condition that cannot be evaluated, attributes or actions that cannot be applied, or a value template that cannot be filled. */
export function ruleProblem(rule: MeiAnnotationRule): string | null {
  const cond = conditionProblem(rule);
  if (cond) return cond;
  const bad = Object.keys(rule.set).find(n => !isValidAttributeName(n));
  if (bad) return `"${bad}" is not an attribute name that can be set.`;
  if (Object.keys(rule.set).length === 0 && (rule.actions ?? []).length === 0) return 'The rule sets no attribute and has no action.';
  for (const [name, value] of Object.entries(rule.set)) {
    const problem = templateProblem(value);
    if (problem) return `The value of "${name}": ${problem}`;
  }
  for (const action of rule.actions ?? []) {
    const problem = actionProblem(action, rule.target);
    if (problem) return problem;
  }
  return null;
}

/**
 * The same rule with its fixed note-level conditions (note types, pitch, liquescent, flag) written as generic conditions,
 * so that the settings page shows one list of conditions. Writes exactly what the rule wrote before (tested in
 * `annotations.test.ts`). The syllable text, the neume pattern and the notes of the pattern stay in `match`: the first
 * one also decides whether a syllable without notes can match, the others have no form as a field condition.
 */
export function withGenericConditions(rule: MeiAnnotationRule): MeiAnnotationRule {
  const m = { ...rule.match };
  const conditions: FieldCondition[] = [...(rule.conditions ?? [])];
  if (m.noteTypes && m.noteTypes.length > 0) conditions.push({ field: 'note.type', op: 'isOneOf', value: m.noteTypes.join(',') });
  if (m.pitch) conditions.push({ field: 'note.pitch', op: 'matches', value: m.pitch });
  if (m.liquescent !== undefined) conditions.push({ field: 'note.liquescent', op: 'is', value: String(m.liquescent) });
  if (m.flag) conditions.push({ field: 'note.flags', op: 'is', value: m.flag });
  delete m.noteTypes; delete m.pitch; delete m.liquescent; delete m.flag;
  const out: MeiAnnotationRule = { ...rule, match: m };
  if (conditions.length > 0) out.conditions = conditions; else delete out.conditions;
  return out;
}

export interface RuleHit {
  syllable: VM.Syllable;
  neume: VM.NonSpaced;
  /**
   * Notes that matched (for target `neume` and `syllable` too: the notes that triggered the rule). Empty for a syllable
   * without notes that matched a rule whose target is the syllable and whose conditions look at no note or neume.
   */
  notes: VM.Note[];
  /** The place of the hit down to the neume (the note level is added per note with `withNote`), for value templates. */
  scope: RuleScope;
}

/** Every place where a rule's conditions hold. `sigle` is the manuscript siglum the export is given (field `source.siglum`). */
export function matchRule(root: VM.RootContainer, rule: MeiAnnotationRule, sigle?: string): RuleHit[] {
  if (conditionProblem(rule)) return [];
  const m = rule.match;
  const textRe = safeRegex(m.syllableText);
  const pitchRe = safeRegex(m.pitch);
  const neumeMatch = m.neume?.text ? compileNeumeQuery(m.neume) : null;
  const which = m.position?.which ?? 'all';
  const nth = m.position?.nth ?? 1;
  const types = m.noteTypes && m.noteTypes.length > 0 ? new Set(m.noteTypes) : null;
  const conditions = rule.conditions && rule.conditions.length > 0 ? rule.conditions : undefined;
  const looksAtNotes = !!(m.neume?.text || m.position || types || m.pitch || m.liquescent !== undefined || m.flag)
    || FIELD_LEVELS.indexOf(conditionsDeepestLevel(conditions)) >= FIELD_LEVELS.indexOf('neume');
  const hits: RuleHit[] = [];

  for (const site of collectSites(root, sigle)) {
    const syl = site.syllable;
    if (textRe instanceof RegExp && !textRe.test(syl.text ?? '')) continue;
    for (const entry of neumeEntries(syl)) {
      const neume = entry.neume;
      let candidates: VM.Note[][];
      if (neumeMatch) {
        candidates = neumeMatch(neume).map(h => pickTargetNotes(h.notes, which, nth));
      } else {
        candidates = [pickTargetNotes(notesOfNeume(neume), which, nth)];
      }
      const neumeScope = withNeume(site.scope, entry);
      for (const notes of candidates) {
        const kept = notes.filter(n =>
          (!types || types.has(n.noteType)) &&
          (!(pitchRe instanceof RegExp) || pitchRe.test(`${n.base}${n.octave}`)) &&
          (m.liquescent === undefined || !!n.liquescent === m.liquescent) &&
          (!m.flag || (n.flags ?? []).includes(m.flag)) &&
          (!conditions || evalFieldConditions(conditions, withNote(neumeScope, n))));
        if (kept.length > 0) hits.push({ syllable: syl, neume, notes: kept, scope: neumeScope });
      }
    }
    // A syllable without notes (for example a lost passage) has no neume to test. A rule for the syllable that looks
    // at no note and no neume can still hold there, for example "syllable.type is WithoutNotes".
    if (conditions && rule.target === 'syllable' && !looksAtNotes && site.scope.syllable?.notes === 0
      && evalFieldConditions(conditions, site.scope)) {
      hits.push({ syllable: syl, neume: { nonSpaced: [] }, notes: [], scope: site.scope });
    }
  }
  return hits;
}

/** The rules that apply to a document, in the order they are evaluated: those of the profile, then those stored in the document (`RootContainer.meiRules`). */
export function rulesOfDocument(root: VM.RootContainer, profileRules: MeiAnnotationRule[] | undefined): MeiAnnotationRule[] {
  return [...(profileRules ?? []), ...(root.meiRules ?? [])];
}

/**
 * Evaluates the rules (those enabled and valid for `sigle`) in order into the attributes per element. `rules` are the
 * rules of the profile; the rules stored in the document follow them (see `rulesOfDocument`), so a later rule of the
 * document wins over an earlier one of the profile.
 */
export function buildAnnotationIndex(root: VM.RootContainer, rules: MeiAnnotationRule[] | undefined, sigle?: string): AnnotationIndex {
  const index = emptyIndex();
  for (const rule of rulesOfDocument(root, rules)) {
    if (!rule.enabled || (rule.sigle && rule.sigle !== sigle)) continue;
    // Skipped like a rule with a bad condition: a placeholder that names no field would write its own text into the MEI,
    // and an action that cannot run would write something the person did not ask for.
    if (Object.values(rule.set).some(v => templateProblem(v)) || (rule.actions ?? []).some(a => actionProblem(a, rule.target))) continue;
    for (const hit of matchRule(root, rule, sigle)) {
      const put = (target: AnnotationTarget, key: string, note: VM.Note | undefined) => {
        const scope = note ? withNote(hit.scope, note) : hit.scope;
        if (Object.keys(rule.set).length > 0 || (rule.actions ?? []).length === 0) {
          const cur = index[target].get(key) ?? {};
          for (const [name, value] of Object.entries(rule.set)) cur[name] = fillTemplate(value, scope);
          index[target].set(key, cur);
        }
        for (const action of rule.actions ?? []) {
          if (action.kind === 'mode') index.mode[target].set(key, action.mode);
          else {
            const name = fillTemplate(action.name, scope).trim();
            if (ELEMENT_NAME.test(name)) index.elementName[target].set(key, name);
          }
        }
      };
      if (rule.target === 'nc') for (const n of hit.notes) put('nc', n.uuid, n);
      else if (rule.target === 'neume') { const first = firstNoteOf(hit.neume); if (first) put('neume', first.uuid, hit.notes[0]); }
      else put('syllable', hit.syllable.uuid, hit.notes[0]);
    }
  }
  return index;
}

/** Attributes of one element: rules first, then what was set by hand. */
export function mergedAttrs(fromRules: AttrMap | undefined, byHand: AttrMap | undefined): AttrMap {
  return { ...(fromRules ?? {}), ...(byHand ?? {}) };
}

/** Sets the attributes on an element; names that cannot be written (invalid, or `xml:id`) and empty values are skipped. */
export function applyAnnotationAttrs(element: Element, attrs: AttrMap | undefined): void {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === '' || value == null || !isValidAttributeName(name)) continue;
    element.setAttribute(name, value);
  }
}

/** Sets or clears (empty value) one hand-set attribute; removes the map when it becomes empty. */
export function setHandAttr(holder: { meiAttrs?: AttrMap; meiNeumeAttrs?: AttrMap }, target: AnnotationTarget, name: string, value: string | null): void {
  const key = target === 'neume' ? 'meiNeumeAttrs' : 'meiAttrs';
  const map = { ...(holder[key] ?? {}) };
  if (value === null || value === '') delete map[name]; else map[name] = value;
  if (Object.keys(map).length > 0) holder[key] = map; else delete holder[key];
}

/** Dry run of a rule for the settings page: how many elements it would write to, with a few examples. */
export function previewRule(root: VM.RootContainer, rule: MeiAnnotationRule, maxSamples = 5, sigle?: string): { count: number; samples: string[] } {
  const hits = matchRule(root, rule, sigle);
  const seen = new Set<string>();
  const samples: string[] = [];
  for (const h of hits) {
    if (rule.target === 'nc') h.notes.forEach(n => seen.add(n.uuid));
    else seen.add(rule.target === 'neume' ? (firstNoteOf(h.neume)?.uuid ?? '') : h.syllable.uuid);
    if (samples.length < maxSamples) samples.push(`${h.syllable.text || '(no text)'}: ${h.notes.map(n => n.base + n.octave).join(' ')}`);
  }
  return { count: seen.size, samples };
}

/** Flat, sharp and natural: the export writes them as `<accid>` (profile option `accidentals`), not as a note. */
export function isAccidentalType(noteType: string | undefined): boolean {
  return noteType === 'Flat' || noteType === 'Sharp' || noteType === 'Natural';
}

/** Name for a note of one of these types, for menus and headings. */
export function accidentalName(noteType: string | undefined): string {
  return noteType === 'Flat' ? 'flat' : noteType === 'Sharp' ? 'sharp' : noteType === 'Natural' ? 'natural' : '';
}
