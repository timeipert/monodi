/**
 * Templates behind the "New rule" and "Neume shapes" buttons of the MEI settings: a short list of the rules and shapes that are
 * asked for most often, each a plain-data description plus a builder. A person picks one, fills in at most three values, and gets
 * a finished rule or shape; the full builder stays one click away for everything else. No DOM, so the builders are tested in Node.
 *
 * A rule template makes an ordinary `MeiAnnotationRule` (see mapping.model.ts); nothing in the export knows about templates, so the
 * MEI that is written depends on the rule only.
 */
import type { MeiAnnotationRule, MeiPatternRule } from './mapping.model';
import { patternNoteCount } from './mapping.model';

export interface TemplateParam {
  key: string;
  label: string;
  /** The value a field starts with; it doubles as the example of what to type. */
  value: string;
  /** Short hint under the field; may be empty. */
  hint?: string;
}

export interface RuleTemplate {
  id: 'pitch-attribute' | 'shape-attribute' | 'rename-element' | 'leave-out' | 'label-from-text';
  title: string;
  /** Arrow example, as on the start page. */
  example: string;
  params: TemplateParam[];
  build(values: Record<string, string>, id: string): MeiAnnotationRule;
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const v = (values: Record<string, string>, key: string, fallback = ''): string => (values[key] ?? fallback).trim();
const rule = (id: string, name: string, over: Partial<MeiAnnotationRule>): MeiAnnotationRule =>
  ({ id, name, enabled: true, target: 'nc', match: {}, set: {}, ...over });

export const RULE_TEMPLATES: RuleTemplate[] = [
  {
    id: 'pitch-attribute',
    title: 'Set an attribute on every note with a pitch',
    example: 'pitch G4 → tilt="s"',
    params: [
      { key: 'pitch', label: 'Pitch', value: 'G4', hint: 'letter and octave' },
      { key: 'attribute', label: 'Attribute', value: 'tilt' },
      { key: 'value', label: 'Value', value: 's' }
    ],
    build: (x, id) => rule(id, `${v(x, 'attribute')}="${v(x, 'value')}" on ${v(x, 'pitch')}`, {
      target: 'nc',
      conditions: [{ field: 'note.pitch', op: 'matches', value: `^${escapeRegex(v(x, 'pitch'))}$` }],
      set: { [v(x, 'attribute')]: v(x, 'value') }
    })
  },
  {
    id: 'shape-attribute',
    title: 'Set an attribute on a neume shape',
    example: '[*ud] → type="torculus"',
    params: [
      { key: 'shape', label: 'Shape', value: '[*ud]', hint: 'pattern code, e.g. [*d] for two falling notes' },
      { key: 'attribute', label: 'Attribute', value: 'type' },
      { key: 'value', label: 'Value', value: 'torculus' }
    ],
    build: (x, id) => rule(id, `${v(x, 'attribute')}="${v(x, 'value')}" on ${v(x, 'shape')}`, {
      target: 'neume',
      match: { neume: { text: v(x, 'shape'), mode: 'whole', ignoreShapes: false } },
      set: { [v(x, 'attribute')]: v(x, 'value') }
    })
  },
  {
    id: 'rename-element',
    title: 'Write notes of a type under another element name',
    example: 'Oriscus → <oriscus>',
    params: [
      { key: 'noteType', label: 'Note type', value: 'Oriscus', hint: 'Oriscus, Quilisma, Strophicus …' },
      { key: 'name', label: 'Element name', value: 'oriscus' }
    ],
    build: (x, id) => rule(id, `${v(x, 'noteType')} as <${v(x, 'name')}>`, {
      target: 'nc',
      conditions: [{ field: 'note.type', op: 'is', value: v(x, 'noteType') }],
      actions: [{ kind: 'element', name: v(x, 'name') }]
    })
  },
  {
    id: 'leave-out',
    title: 'Leave out notes that match',
    example: 'Liquescent → not written',
    params: [
      { key: 'noteType', label: 'Note type', value: 'Liquescent', hint: 'Oriscus, Quilisma, Strophicus …' }
    ],
    build: (x, id) => rule(id, `Leave out ${v(x, 'noteType')}`, {
      target: 'nc',
      conditions: [{ field: 'note.type', op: 'is', value: v(x, 'noteType') }],
      actions: [{ kind: 'mode', mode: 'never' }]
    })
  },
  {
    id: 'label-from-text',
    title: 'Set a label from the syllable text',
    example: 'syllable text → label="ky-ri-e"',
    params: [],
    build: (_x, id) => rule(id, 'Label from syllable text', { target: 'syllable', set: { label: '{syllable.text|slug}' } })
  }
];

/** Builds the rule of a template; a value that is left empty falls back to the value the field started with. */
export function ruleFromTemplate(template: RuleTemplate, values: Record<string, string>, id: string): MeiAnnotationRule {
  const filled: Record<string, string> = {};
  for (const p of template.params) filled[p.key] = (values[p.key] ?? '').trim() || p.value;
  return template.build(filled, id);
}

/** Why a template cannot be built yet (null = fine): every field needs a value. */
export function ruleTemplateProblem(template: RuleTemplate, values: Record<string, string>): string | null {
  const empty = template.params.find(p => !(values[p.key] ?? '').trim());
  return empty ? `${empty.label} is empty.` : null;
}

/** A neume shape that the project usually names: the pattern code and the MEI form (`@type` of the `<neume>`). */
export interface ShapeTemplate { id: string; label: string; pattern: string; type: string }

/** The common shapes. A pattern code is one `*` plus one `u`, `d` or `e` per further note (up, down, equal); see `patternNoteCount`. */
export const SHAPE_TEMPLATES: ShapeTemplate[] = [
  { id: 'clivis',    label: 'Clivis',    pattern: '[*d]',  type: 'clivis' },
  { id: 'podatus',   label: 'Podatus',   pattern: '[*u]',  type: 'podatus' },
  { id: 'torculus',  label: 'Torculus',  pattern: '[*ud]', type: 'torculus' },
  { id: 'porrectus', label: 'Porrectus', pattern: '[*du]', type: 'porrectus' },
  { id: 'scandicus', label: 'Scandicus', pattern: '[*uu]', type: 'scandicus' }
];

/** The pattern rule of a shape template: `@type` on the neume, nothing on the notes. */
export function patternRuleFromShape(shape: ShapeTemplate, id: string): MeiPatternRule {
  const notes = patternNoteCount(shape.pattern);
  return { id, pattern: shape.pattern, enabled: true, neume: { type: shape.type }, nc: Array.from({ length: notes }, () => ({})) };
}
