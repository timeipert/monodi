/**
 * Fields of a transcription that an annotation rule can look at, and the value templates that read them.
 *
 * What it is for. An annotation rule (`MeiAnnotationRule`, see `mapping.model.ts`) sets MEI attributes where its
 * conditions hold. Besides the fixed conditions of a rule (`match`: neume pattern, syllable text, pitch, note type,
 * liquescent, flag), a rule can carry any number of generic conditions of the form "field, operator, value"
 * (`FieldCondition`), and the values it writes can contain placeholders that read any field (`{syllable.text}`,
 * `{neume.index}`, `{note.pname}{note.oct}`). This file defines the fields, reads them from the place being tested
 * (the *scope*), evaluates conditions and fills templates. It has no DOM and no Angular, so the settings page, the
 * export and the tests all use it.
 *
 * The scope. A rule is tested once per note of a neume of a syllable. The scope therefore holds the note and every
 * level above it: neume, syllable, line, form part (Monodi: `FormteilContainer`, the unit of a chant such as an
 * antiphon) and the source. A field of a level that does not exist at the place (for example a note field when a
 * syllable has no notes) has no value; "is set" is false there and every other operator is false.
 *
 * Authoritative for which field paths exist: `RULE_FIELDS` and `DYNAMIC_FIELD_PREFIXES` below.
 */
import * as VM from '../document/model';
import { extractPattern } from '../document/pattern';

/** The levels of a transcription a field can belong to, outermost first. */
export type FieldLevel = 'source' | 'formteil' | 'line' | 'syllable' | 'neume' | 'note';

export const FIELD_LEVELS: FieldLevel[] = ['source', 'formteil', 'line', 'syllable', 'neume', 'note'];

/** The kind of value a field has; it decides which operators make sense. */
export type FieldType = 'text' | 'number' | 'boolean' | 'list';

export interface RuleFieldDef {
  /** Path written in conditions and templates, `level.name`. */
  path: string;
  level: FieldLevel;
  type: FieldType;
  /** Short name for menus. */
  label: string;
  /** One sentence for a tooltip: what the field holds. */
  description: string;
  /** Allowed values, when there is a fixed list (shown as suggestions). */
  values?: string[];
}

export const RULE_FIELDS: RuleFieldDef[] = [
  { path: 'source.siglum', level: 'source', type: 'text', label: 'Manuscript siglum', description: 'Short name of the manuscript the document belongs to (empty when the export is not given one).' },
  { path: 'document.type', level: 'source', type: 'text', label: 'Document type', description: 'Document type of the transcription, for example Level1.' },

  { path: 'formteil.index', level: 'formteil', type: 'number', label: 'Form part number', description: 'Position of the form part in the document, counted from 1. Not set outside a form part.' },
  { path: 'formteil.uuid', level: 'formteil', type: 'text', label: 'Form part id', description: 'Unique id of the form part.' },

  { path: 'line.index', level: 'line', type: 'number', label: 'Line number', description: 'Position of the line in the document, counted from 1.' },
  { path: 'line.uuid', level: 'line', type: 'text', label: 'Line id', description: 'Unique id of the line.' },
  { path: 'line.voices', level: 'line', type: 'number', label: 'Voices in the line', description: 'Number of voices of the line (1 when the line has a single melody).' },
  { path: 'line.notation', level: 'line', type: 'text', label: 'Line notation', description: 'How the line is written: diastematic (pitched) or adiastematic (contour only).', values: ['diastematic', 'adiastematic'] },

  { path: 'syllable.text', level: 'syllable', type: 'text', label: 'Syllable text', description: 'The text of the syllable.' },
  { path: 'syllable.type', level: 'syllable', type: 'text', label: 'Syllable type', description: 'Type of the syllable.', values: ['Normal', 'WithoutNotes', 'SourceEllipsis', 'EditorialEllipsis'] },
  { path: 'syllable.uuid', level: 'syllable', type: 'text', label: 'Syllable id', description: 'Unique id of the syllable.' },
  { path: 'syllable.index', level: 'syllable', type: 'number', label: 'Syllable number', description: 'Position of the syllable in the document, counted from 1.' },
  { path: 'syllable.indexInLine', level: 'syllable', type: 'number', label: 'Syllable number in the line', description: 'Position of the syllable in its line, counted from 1.' },
  { path: 'syllable.neumes', level: 'syllable', type: 'number', label: 'Neumes in the syllable', description: 'Number of neumes of the syllable, over all voices.' },
  { path: 'syllable.notes', level: 'syllable', type: 'number', label: 'Notes in the syllable', description: 'Number of notes of the syllable, over all voices.' },

  { path: 'neume.index', level: 'neume', type: 'number', label: 'Neume number', description: 'Position of the neume in its syllable (over all voices), counted from 1.' },
  { path: 'neume.voice', level: 'neume', type: 'number', label: 'Voice', description: 'Voice of the neume: 1 for the main melody, 2 and above for further voices.' },
  { path: 'neume.pattern', level: 'neume', type: 'text', label: 'Neume pattern', description: 'Pattern code of the whole neume, for example [*ud]: * first note, u up, d down, e equal, [ ] a ligature.' },
  { path: 'neume.notes', level: 'neume', type: 'number', label: 'Notes in the neume', description: 'Number of notes of the neume.' },
  { path: 'neume.groups', level: 'neume', type: 'number', label: 'Groups in the neume', description: 'Number of groups (ligatures or single notes) of the neume.' },

  { path: 'note.pitch', level: 'note', type: 'text', label: 'Pitch', description: 'Letter and octave written together, for example G4.' },
  { path: 'note.letter', level: 'note', type: 'text', label: 'Pitch letter', description: 'Letter of the note in capitals, for example G.', values: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] },
  { path: 'note.pname', level: 'note', type: 'text', label: 'Pitch name (lower case)', description: 'Letter of the note in lower case, as MEI writes it in @pname, for example g.', values: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
  { path: 'note.oct', level: 'note', type: 'number', label: 'Octave', description: 'Octave number of the note.' },
  { path: 'note.type', level: 'note', type: 'text', label: 'Note type', description: 'Type of the note.', values: ['Normal', 'Oriscus', 'Quilisma', 'Strophicus', 'Liquescent', 'Ascending', 'Descending', 'Flat', 'Natural', 'Sharp'] },
  { path: 'note.liquescent', level: 'note', type: 'boolean', label: 'Liquescent', description: 'Whether the note is liquescent.', values: ['true', 'false'] },
  { path: 'note.flags', level: 'note', type: 'list', label: 'Note flags', description: 'Keys of the flags the note carries, for example V. "Is" and "contains" both test whether the list has the key.' },
  { path: 'note.index', level: 'note', type: 'number', label: 'Note number in the neume', description: 'Position of the note in its neume, counted from 1.' },
  { path: 'note.group', level: 'note', type: 'number', label: 'Group number', description: 'Position of the note\'s group in its neume, counted from 1.' },
  { path: 'note.indexInGroup', level: 'note', type: 'number', label: 'Note number in the group', description: 'Position of the note in its group, counted from 1.' },
  { path: 'note.uuid', level: 'note', type: 'text', label: 'Note id', description: 'Unique id of the note.' }
];

/**
 * Fields whose last part is a name chosen by the person: an MEI attribute set by hand on the element
 * (`note.mei.tilt`) or an entry of the form part's data (`formteil.data.signatur`).
 */
export const DYNAMIC_FIELD_PREFIXES: { prefix: string; level: FieldLevel; label: string; description: string }[] = [
  { prefix: 'note.mei.', level: 'note', label: 'Attribute set by hand on the note', description: 'Value of an MEI attribute set by hand on the note, for example note.mei.tilt.' },
  { prefix: 'neume.mei.', level: 'neume', label: 'Attribute set by hand on the neume', description: 'Value of an MEI attribute set by hand on the neume, for example neume.mei.name.' },
  { prefix: 'syllable.mei.', level: 'syllable', label: 'Attribute set by hand on the syllable', description: 'Value of an MEI attribute set by hand on the syllable.' },
  { prefix: 'formteil.data.', level: 'formteil', label: 'Data field of the form part', description: 'Value of a data field of the form part, for example formteil.data.signatur.' }
];

/** Old placeholder names of the value templates and the field each one stands for. */
export const TEMPLATE_ALIASES: Record<string, string> = {
  pname: 'note.pname',
  oct: 'note.oct',
  syllable: 'syllable.text',
  index: 'note.index'
};

const FIELD_BY_PATH = new Map(RULE_FIELDS.map(f => [f.path, f]));

/** The definition of a field path (also for a dynamic one), or undefined for an unknown path. */
export function fieldDef(path: string): RuleFieldDef | undefined {
  const fixed = FIELD_BY_PATH.get(path);
  if (fixed) return fixed;
  const dyn = DYNAMIC_FIELD_PREFIXES.find(d => path.startsWith(d.prefix) && path.length > d.prefix.length);
  if (!dyn) return undefined;
  return { path, level: dyn.level, type: 'text', label: dyn.label, description: dyn.description };
}

/** Why a field path cannot be used (null = fine). Names the closest known path when there is one. */
export function fieldProblem(path: string): string | null {
  if (fieldDef(path)) return null;
  const level = path.split('.')[0];
  const sameLevel = RULE_FIELDS.filter(f => f.path.startsWith(level + '.')).map(f => f.path);
  const hint = sameLevel.length > 0 ? ` Fields of "${level}": ${sameLevel.join(', ')}.` : '';
  return `"${path}" is not a field of the transcription.${hint}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Scope

export interface FormteilScope { index: number; uuid: string; data: Record<string, string> }
export interface LineScope { index: number; uuid: string; voices: number; notation: string }
export interface SyllableScope { syllable: VM.Syllable; index: number; indexInLine: number; neumes: number; notes: number }
export interface NeumeScope { neume: VM.NonSpaced; index: number; voice: number }
export interface NoteScope { note: VM.Note; index: number; group: number; indexInGroup: number }

/** The place a rule is tested at: the note and every level above it. A level that does not apply is left out. */
export interface RuleScope {
  siglum?: string;
  documentType?: string;
  formteil?: FormteilScope;
  line?: LineScope;
  syllable?: SyllableScope;
  neume?: NeumeScope;
  note?: NoteScope;
}

/** A syllable with everything above it; the neume and note levels are added per place by `withNeume` and `withNote`. */
export interface SyllableSite { syllable: VM.Syllable; scope: RuleScope }

function notesOfNeume(neume: VM.NonSpaced): VM.Note[] {
  return neume.nonSpaced.flatMap(g => g.grouped);
}

/** The neumes of a syllable over every voice, in the order of `neumesOfSyllable`, each with its voice (1-based). */
export function neumeEntries(syllable: VM.Syllable): NeumeScope[] {
  const voices = [syllable.notes, ...(syllable.additionalMelodies ?? [])];
  const out: NeumeScope[] = [];
  voices.forEach((v, vi) => {
    for (const neume of v?.spaced ?? []) out.push({ neume, index: out.length + 1, voice: vi + 1 });
  });
  return out;
}

/** Every syllable of the document in reading order, with its form part, line, syllable and source levels. */
export function collectSites(root: VM.RootContainer, siglum?: string): SyllableSite[] {
  const sites: SyllableSite[] = [];
  let formteilCount = 0;
  let lineCount = 0;
  let syllableCount = 0;
  const base: RuleScope = { siglum, documentType: root.documentType };

  const walk = (c: VM.Container, formteil: FormteilScope | undefined) => {
    switch (c.kind) {
      case VM.ContainerKind.RootContainer:
      case VM.ContainerKind.MiscContainer:
        for (const child of c.children as VM.Container[]) walk(child, formteil);
        return;
      case VM.ContainerKind.FormteilContainer: {
        const data: Record<string, string> = {};
        for (const d of c.data ?? []) data[d.name] = d.data;
        const here: FormteilScope = { index: ++formteilCount, uuid: c.uuid, data };
        for (const child of c.children as VM.Container[]) walk(child, here);
        return;
      }
      case VM.ContainerKind.ParatextContainer:
        return;
      case VM.ContainerKind.ZeileContainer: {
        const line: LineScope = { index: ++lineCount, uuid: c.uuid, voices: c.voiceCount ?? 1, notation: c.notation ?? 'diastematic' };
        let inLine = 0;
        for (const part of c.children) {
          if (part.kind !== VM.LinePartKind.Syllable) continue;
          const entries = neumeEntries(part);
          const notes = entries.reduce((n, e) => n + notesOfNeume(e.neume).length, 0);
          sites.push({
            syllable: part,
            scope: { ...base, formteil, line, syllable: { syllable: part, index: ++syllableCount, indexInLine: ++inLine, neumes: entries.length, notes } }
          });
        }
        return;
      }
    }
  };
  walk(root, undefined);
  return sites;
}

/** The scope of a neume of the syllable of `site`. */
export function withNeume(scope: RuleScope, neume: NeumeScope): RuleScope {
  return { ...scope, neume, note: undefined };
}

/** The scope of one note: position in its neume and in its group are worked out from the neume. */
export function withNote(scope: RuleScope, note: VM.Note): RuleScope {
  const neume = scope.neume?.neume;
  let index = 0;
  let group = 0;
  let indexInGroup = 0;
  if (neume) {
    let n = 0;
    neume.nonSpaced.forEach((g, gi) => {
      g.grouped.forEach((x, xi) => {
        n++;
        if (x === note) { index = n; group = gi + 1; indexInGroup = xi + 1; }
      });
    });
  }
  return { ...scope, note: { note, index, group, indexInGroup } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading a field

export type FieldValue = string | number | boolean | string[] | undefined;

/** The value of a field at the scope, or undefined when the level does not apply there or the field is unknown. */
export function readField(scope: RuleScope, path: string): FieldValue {
  switch (path) {
    case 'source.siglum': return scope.siglum ?? '';
    case 'document.type': return scope.documentType;
    case 'formteil.index': return scope.formteil?.index;
    case 'formteil.uuid': return scope.formteil?.uuid;
    case 'line.index': return scope.line?.index;
    case 'line.uuid': return scope.line?.uuid;
    case 'line.voices': return scope.line?.voices;
    case 'line.notation': return scope.line?.notation;
    case 'syllable.text': return scope.syllable ? scope.syllable.syllable.text ?? '' : undefined;
    case 'syllable.type': return scope.syllable?.syllable.syllableType;
    case 'syllable.uuid': return scope.syllable?.syllable.uuid;
    case 'syllable.index': return scope.syllable?.index;
    case 'syllable.indexInLine': return scope.syllable?.indexInLine;
    case 'syllable.neumes': return scope.syllable?.neumes;
    case 'syllable.notes': return scope.syllable?.notes;
    case 'neume.index': return scope.neume?.index;
    case 'neume.voice': return scope.neume?.voice;
    case 'neume.pattern': return scope.neume ? extractPattern(scope.neume.neume) : undefined;
    case 'neume.notes': return scope.neume ? notesOfNeume(scope.neume.neume).length : undefined;
    case 'neume.groups': return scope.neume?.neume.nonSpaced.length;
    case 'note.pitch': return scope.note ? `${scope.note.note.base}${scope.note.note.octave}` : undefined;
    case 'note.letter': return scope.note?.note.base;
    case 'note.pname': return scope.note?.note.base.toLowerCase();
    case 'note.oct': return scope.note?.note.octave;
    case 'note.type': return scope.note?.note.noteType;
    case 'note.liquescent': return scope.note ? !!scope.note.note.liquescent : undefined;
    case 'note.flags': return scope.note ? [...(scope.note.note.flags ?? [])] : undefined;
    case 'note.index': return scope.note ? scope.note.index : undefined;
    case 'note.group': return scope.note?.group;
    case 'note.indexInGroup': return scope.note?.indexInGroup;
    case 'note.uuid': return scope.note?.note.uuid;
  }
  if (path.startsWith('note.mei.')) return scope.note ? scope.note.note.meiAttrs?.[path.slice('note.mei.'.length)] : undefined;
  if (path.startsWith('neume.mei.')) {
    const first = scope.neume ? notesOfNeume(scope.neume.neume)[0] : undefined;
    return first ? first.meiNeumeAttrs?.[path.slice('neume.mei.'.length)] : undefined;
  }
  if (path.startsWith('syllable.mei.')) return scope.syllable ? scope.syllable.syllable.meiAttrs?.[path.slice('syllable.mei.'.length)] : undefined;
  if (path.startsWith('formteil.data.')) return scope.formteil?.data[path.slice('formteil.data.'.length)];
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Conditions

export type ConditionOperator =
  | 'is' | 'isNot' | 'isOneOf' | 'contains' | 'matches'
  | 'lt' | 'lte' | 'gt' | 'gte'
  | 'isSet' | 'isNotSet';

export interface OperatorDef { op: ConditionOperator; label: string; needsValue: boolean; types: FieldType[] }

/** The operators for menus, in display order, with the field types each one suits. */
export const CONDITION_OPERATORS: OperatorDef[] = [
  { op: 'is', label: 'is', needsValue: true, types: ['text', 'number', 'boolean', 'list'] },
  { op: 'isNot', label: 'is not', needsValue: true, types: ['text', 'number', 'boolean', 'list'] },
  { op: 'isOneOf', label: 'is one of (comma-separated)', needsValue: true, types: ['text', 'number', 'list'] },
  { op: 'contains', label: 'contains', needsValue: true, types: ['text', 'list'] },
  { op: 'matches', label: 'matches (regular expression)', needsValue: true, types: ['text', 'list'] },
  { op: 'lt', label: 'is less than', needsValue: true, types: ['number'] },
  { op: 'lte', label: 'is at most', needsValue: true, types: ['number'] },
  { op: 'gt', label: 'is greater than', needsValue: true, types: ['number'] },
  { op: 'gte', label: 'is at least', needsValue: true, types: ['number'] },
  { op: 'isSet', label: 'has a value', needsValue: false, types: ['text', 'number', 'boolean', 'list'] },
  { op: 'isNotSet', label: 'has no value', needsValue: false, types: ['text', 'number', 'boolean', 'list'] }
];

/** One generic condition of a rule: the field at `field` is tested against `value`. */
export interface FieldCondition {
  field: string;
  op: ConditionOperator;
  /** What to compare with; not used by `isSet` and `isNotSet`. For `matches`, a JavaScript regular expression (case-insensitive). */
  value?: string;
}

const NUMERIC_OPS: ConditionOperator[] = ['lt', 'lte', 'gt', 'gte'];

function tryRegex(source: string): RegExp | null {
  try { return new RegExp(source, 'i'); } catch { return null; }
}

/** Why a condition cannot be evaluated (null = fine). */
export function fieldConditionProblem(c: FieldCondition): string | null {
  const def = fieldDef(c.field);
  if (!def) return fieldProblem(c.field);
  const op = CONDITION_OPERATORS.find(o => o.op === c.op);
  if (!op) return `"${c.op}" is not an operator.`;
  if (!op.types.includes(def.type)) return `"${op.label}" does not apply to "${c.field}" (a ${def.type} field).`;
  if (op.needsValue && (c.value === undefined || c.value === '')) return `The condition on "${c.field}" has no value.`;
  if (c.op === 'isOneOf' && oneOfItems(c.value).length === 0) return `The condition on "${c.field}" lists no value.`;
  if (c.op === 'matches' && tryRegex(c.value ?? '') === null) return `The value of the condition on "${c.field}" is not a valid regular expression.`;
  if (NUMERIC_OPS.includes(c.op) && !Number.isFinite(Number(c.value))) return `The value of the condition on "${c.field}" is not a number.`;
  return null;
}

/** The items of a comma-separated list value, spaces around an item removed. */
function oneOfItems(value: string | undefined): string[] {
  return (value ?? '').split(',').map(x => x.trim()).filter(x => x !== '');
}

function isEmpty(v: FieldValue): boolean {
  return v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

function sameValue(v: Exclude<FieldValue, undefined>, expected: string): boolean {
  if (Array.isArray(v)) return v.includes(expected);
  if (typeof v === 'number') return v === Number(expected) && expected.trim() !== '';
  if (typeof v === 'boolean') return String(v) === expected.trim().toLowerCase();
  return v === expected;
}

/** Tests one condition at a scope. An invalid condition never holds. */
export function evalFieldCondition(c: FieldCondition, scope: RuleScope): boolean {
  if (fieldConditionProblem(c)) return false;
  const v = readField(scope, c.field);
  const expected = c.value ?? '';
  switch (c.op) {
    case 'isSet': return !isEmpty(v);
    case 'isNotSet': return isEmpty(v);
  }
  if (v === undefined) return false;
  switch (c.op) {
    case 'is': return sameValue(v, expected);
    case 'isNot': return !sameValue(v, expected);
    case 'isOneOf': return oneOfItems(expected).some(item => sameValue(v, item));
    case 'contains':
      return Array.isArray(v) ? v.includes(expected) : String(v).toLowerCase().includes(expected.toLowerCase());
    case 'matches': {
      const re = tryRegex(expected);
      if (!re) return false;
      return Array.isArray(v) ? v.some(x => re.test(x)) : re.test(String(v));
    }
    case 'lt': return Number(v) < Number(expected);
    case 'lte': return Number(v) <= Number(expected);
    case 'gt': return Number(v) > Number(expected);
    case 'gte': return Number(v) >= Number(expected);
  }
  return false;
}

/** Why the conditions of a rule cannot be evaluated: the first problem of any of them (null = fine). */
export function fieldConditionsProblem(conditions: FieldCondition[] | undefined): string | null {
  for (const c of conditions ?? []) {
    const p = fieldConditionProblem(c);
    if (p) return p;
  }
  return null;
}

/** All conditions hold. An empty list holds everywhere. */
export function evalFieldConditions(conditions: FieldCondition[] | undefined, scope: RuleScope): boolean {
  return (conditions ?? []).every(c => evalFieldCondition(c, scope));
}

/** The highest level a condition list looks at (`source` for an empty list). Tells whether a note must exist. */
export function conditionsDeepestLevel(conditions: FieldCondition[] | undefined): FieldLevel {
  let deepest = 0;
  for (const c of conditions ?? []) {
    const def = fieldDef(c.field);
    if (def) deepest = Math.max(deepest, FIELD_LEVELS.indexOf(def.level));
  }
  return FIELD_LEVELS[deepest];
}

// ---------------------------------------------------------------------------------------------------------------------
// Value templates

/** Functions a placeholder can apply after the field, `{syllable.text|lower}`; several can be chained. */
export const TEMPLATE_FUNCTIONS: { name: string; description: string }[] = [
  { name: 'lower', description: 'lower case' },
  { name: 'upper', description: 'upper case' },
  { name: 'trim', description: 'remove spaces at both ends' },
  { name: 'slug', description: 'lower case, letters and digits only, other runs become "-" (for ids and labels)' },
  { name: 'pad:N', description: 'pad a number with zeros to N digits, for example {syllable.index|pad:3} gives 007' }
];

/** First parts of the field paths: the levels, plus `document`. */
const KNOWN_LEVEL_NAMES = ['source', 'document', 'formteil', 'line', 'syllable', 'neume', 'note'];

const PLACEHOLDER = /\{([^{}]+)\}/g;

function applyFunction(value: string, fn: string): string | null {
  const [name, arg] = fn.split(':');
  switch (name.trim()) {
    case 'lower': return value.toLowerCase();
    case 'upper': return value.toUpperCase();
    case 'trim': return value.trim();
    case 'slug': return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    case 'pad': {
      const n = Number(arg);
      return Number.isInteger(n) && n > 0 && n <= 20 ? value.padStart(n, '0') : null;
    }
  }
  return null;
}

function resolvePath(raw: string): string {
  return TEMPLATE_ALIASES[raw] ?? raw;
}

function stringOf(v: FieldValue): string {
  if (v === undefined) return '';
  return Array.isArray(v) ? v.join(' ') : String(v);
}

/**
 * Fills the placeholders of a value template. Text in braces that is neither a field nor an old placeholder is not a
 * placeholder and stays as written (`{x}`); a placeholder that reads a level that does not apply
 * at the scope gives an empty string.
 */
export function fillTemplate(template: string, scope: RuleScope): string {
  return template.replace(PLACEHOLDER, (whole, inner: string) => {
    const parts = inner.split('|');
    const path = resolvePath(parts[0].trim());
    if (!fieldDef(path)) return whole;
    let out = stringOf(readField(scope, path));
    for (const fn of parts.slice(1)) {
      const next = applyFunction(out, fn.trim());
      if (next === null) return whole;
      out = next;
    }
    return out;
  });
}

/** Why a template cannot be filled (null = fine): a placeholder that looks like a field path but is not one, or a function that does not exist. */
export function templateProblem(template: string): string | null {
  for (const m of template.matchAll(PLACEHOLDER)) {
    const parts = m[1].split('|');
    const path = resolvePath(parts[0].trim());
    if (!fieldDef(path)) {
      // Only a name that starts with a level of the transcription (`syllable.txt`) or has functions is taken as a mistake;
      // other text in braces was never a placeholder and stays as written.
      if (parts.length > 1 || KNOWN_LEVEL_NAMES.includes(path.split('.')[0]) && path.includes('.')) return fieldProblem(path) ?? `"${path}" is not a field.`;
      continue;
    }
    for (const fn of parts.slice(1)) {
      if (applyFunction('0', fn.trim()) === null) return `"${fn.trim()}" is not a function of a placeholder (use ${TEMPLATE_FUNCTIONS.map(f => f.name).join(', ')}).`;
    }
  }
  return null;
}
