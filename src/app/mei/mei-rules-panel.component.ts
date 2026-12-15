import { Component, EventEmitter, Input, OnChanges, OnInit, Output } from '@angular/core';
import * as VM from '../types/model';
import {
  AnnotationTarget, ConditionOperator, MODES_OF_TARGET, MeiAnnotationRule, MeiLevelMode, MeiMappingProfileV2, RULE_FIELDS, TEMPLATE_FUNCTIONS,
  conditionProblem, fieldConditionProblem, fieldDef, previewRule, ruleProblem, withGenericConditions, AttrIssue, MeiAttrDef, MeiSchemaCatalog,
  attributesOf, checkAttribute, FieldCondition, RULE_TEMPLATES, RuleTemplate, ruleFromTemplate, ruleTemplateProblem
} from '@monodi/core/mei';
import { ConditionPreset, LEVEL_TITLES, describeRule, fieldGroups, needsValue, newCondition, operatorsFor, withField, withOperator } from './mei-rule-builder';
import { newAnnotationRule } from './mei-annotation-rules';
import { targetElements } from './mei-annotation-check';
import { MeiSchemaRegistry } from './schema/mei-schema-registry.service';
import { getNoteFlagDefs } from '@monodi/core/document';

export const NOTE_TYPES = ['Normal', 'Oriscus', 'Quilisma', 'Strophicus', 'Liquescent', 'Ascending', 'Descending', 'Flat', 'Natural', 'Sharp'];

/**
 * Editor for the annotation rules of a MEI profile: "where these conditions hold, do this to the element". A rule
 * reads as one sentence (`describeRule`). Conditions are fields of the transcription (note, neume, syllable, line, form
 * part, source) with an operator and a value; what a rule does is setting attributes, writing the element under another
 * name and changing whether it is written (state 2026-12-15). Lives in the MEI settings tab "Rules". Each rule shows
 * how many places it matches in the preview document, so a rule can be checked before an export.
 */
@Component({
  selector: 'app-mei-rules-panel',
  templateUrl: './mei-rules-panel.component.html',
  standalone: false
})
export class MeiRulesPanelComponent implements OnInit, OnChanges {
  @Input() profile!: MeiMappingProfileV2;
  /** Document that the match counts are computed on (the editor's preview document). */
  @Input() previewRoot!: VM.RootContainer;
  /** Rule to select when the panel opens (from "What is written?"). */
  @Input() focusRuleId?: string;
  @Output() changed = new EventEmitter<void>();

  selectedId: string | null = null;
  readonly noteTypes = NOTE_TYPES;
  readonly flags = getNoteFlagDefs();
  readonly fieldGroups = fieldGroups();
  readonly fields = RULE_FIELDS;
  readonly levelTitles = LEVEL_TITLES;
  readonly functions = TEMPLATE_FUNCTIONS;
  readonly placeholderExample = '{syllable.text|slug}-{neume.index}';
  readonly presets: { key: ConditionPreset; label: string; title: string }[] = [
    { key: 'pitch', label: 'Pitch', title: 'Note pitch, for example G4 (a regular expression)' },
    { key: 'noteType', label: 'Note type', title: 'Oriscus, Quilisma, ...' },
    { key: 'flag', label: 'Note flag', title: 'A flag the note carries, for example V' },
    { key: 'liquescent', label: 'Liquescent', title: 'Whether the note is liquescent' },
    { key: 'syllableType', label: 'Syllable type', title: 'For example a syllable without notes' },
    { key: 'line', label: 'Line', title: 'The line the note stands in' },
    { key: 'voice', label: 'Voice', title: 'Main melody or a further voice' },
    { key: 'any', label: 'Any field…', title: 'Any other field of the transcription' }
  ];
  catalog?: MeiSchemaCatalog;
  private previewCache = new Map<string, { count: number; samples: string[] }>();
  private suggestionCache = new Map<AnnotationTarget, MeiAttrDef[]>();

  constructor(private registry: MeiSchemaRegistry) {}

  async ngOnInit(): Promise<void> {
    try { await this.registry.ready(); } catch { /* attributes are then not suggested or checked */ }
    this.loadCatalog();
  }

  ngOnChanges(): void {
    this.previewCache.clear();
    this.loadCatalog();
    if (this.focusRuleId && this.rules.some(r => r.id === this.focusRuleId)) this.selectedId = this.focusRuleId;
    if (!this.selectedId && this.rules.length > 0) this.selectedId = this.rules[0].id;
    this.normalizeSelected();
  }

  /**
   * A rule stored before 2026-12-15 holds its note type, pitch, liquescent and flag conditions as fixed fields. They are
   * moved into the list of conditions when the rule is opened, so that one list shows them all. The rule writes the same.
   */
  private normalizeSelected(): void {
    const r = this.selected;
    if (!r) return;
    const m = r.match;
    if (!(m.noteTypes?.length || m.pitch || m.liquescent !== undefined || m.flag)) return;
    const n = withGenericConditions(r);
    r.match = n.match;
    if (n.conditions) r.conditions = n.conditions;
  }

  private loadCatalog(): void {
    this.catalog = this.profile ? this.registry.forProfile(this.profile.schemaId, this.profile.schemaExtensions) : undefined;
    this.suggestionCache.clear();
  }

  get rules(): MeiAnnotationRule[] {
    return this.profile.annotationRules ?? (this.profile.annotationRules = []);
  }

  get selected(): MeiAnnotationRule | undefined {
    return this.rules.find(r => r.id === this.selectedId);
  }

  select(id: string): void { this.selectedId = id; this.normalizeSelected(); }

  // --- Templates behind "New rule" ---
  /** The gallery of templates is open (it opens with "New rule" and closes when a rule is made). */
  galleryOpen = false;
  readonly templates = RULE_TEMPLATES;
  /** The template whose values are being filled in. */
  pickedTemplate: RuleTemplate | null = null;
  templateValues: Record<string, string> = {};

  /** "New rule": a short gallery first; the empty rule is the last card. */
  openGallery(): void {
    this.galleryOpen = true;
    this.pickedTemplate = null;
  }

  closeGallery(): void {
    this.galleryOpen = false;
    this.pickedTemplate = null;
  }

  /** A card was clicked: a template without values makes its rule at once, the others ask for their values first. */
  pickTemplate(t: RuleTemplate): void {
    if (t.params.length === 0) { this.pickedTemplate = t; this.createFromTemplate(); return; }
    this.pickedTemplate = t;
    this.templateValues = Object.fromEntries(t.params.map(p => [p.key, p.value]));
  }

  get templateHint(): string | null {
    return this.pickedTemplate ? ruleTemplateProblem(this.pickedTemplate, this.templateValues) : null;
  }

  createFromTemplate(): void {
    const t = this.pickedTemplate;
    if (!t || this.templateHint) return;
    const r = ruleFromTemplate(t, this.templateValues, newAnnotationRule().id);
    this.rules.push(r);
    this.selectedId = r.id;
    this.closeGallery();
    this.touch();
  }

  add(): void {
    this.closeGallery();
    const r = newAnnotationRule();
    this.rules.push(r);
    this.selectedId = r.id;
    this.touch();
  }

  duplicate(r: MeiAnnotationRule): void {
    const copy: MeiAnnotationRule = { ...JSON.parse(JSON.stringify(r)), id: newAnnotationRule().id, name: r.name + ' (copy)' };
    this.rules.splice(this.rules.indexOf(r) + 1, 0, copy);
    this.selectedId = copy.id;
    this.touch();
  }

  remove(r: MeiAnnotationRule): void {
    const i = this.rules.indexOf(r);
    this.rules.splice(i, 1);
    this.selectedId = this.rules[Math.min(i, this.rules.length - 1)]?.id ?? null;
    this.touch();
  }

  move(r: MeiAnnotationRule, delta: number): void {
    const i = this.rules.indexOf(r);
    const j = i + delta;
    if (j < 0 || j >= this.rules.length) return;
    this.rules.splice(i, 1);
    this.rules.splice(j, 0, r);
    this.touch();
  }

  touch(): void {
    this.previewCache.clear();
    this.changed.emit();
  }

  // ---- conditions -------------------------------------------------------------------------

  /** The less common conditions are folded away unless one of them is set. */
  moreConditionsSet(r: MeiAnnotationRule): boolean {
    return !!(r.match.position || r.match.neume);
  }

  /** The sentence that describes a rule. */
  describe(r: MeiAnnotationRule): string { return describeRule(r); }

  get neumeText(): string { return this.selected?.match.neume?.text ?? ''; }
  set neumeText(v: string) {
    const r = this.selected!;
    if (v.trim()) r.match.neume = { text: v, mode: r.match.neume?.mode ?? 'whole', ignoreShapes: r.match.neume?.ignoreShapes ?? true };
    else delete r.match.neume;
    this.touch();
  }

  get neumeMode(): string { return this.selected?.match.neume?.mode ?? 'whole'; }
  set neumeMode(v: string) {
    const n = this.selected?.match.neume;
    if (n) { n.mode = v === 'contains' ? 'contains' : 'whole'; this.touch(); }
  }

  set ignoreShapes(v: boolean) {
    const n = this.selected?.match.neume;
    if (n) { n.ignoreShapes = !!v; this.touch(); }
  }

  set nth(v: number) {
    const p = this.selected?.match.position;
    if (p) { p.nth = Math.max(1, Math.floor(Number(v) || 1)); this.touch(); }
  }

  get position(): string { return this.selected?.match.position?.which ?? 'all'; }
  set position(v: string) {
    const r = this.selected!;
    if (v === 'all') delete r.match.position; else r.match.position = { which: v as 'first' | 'last' | 'nth', ...(v === 'nth' ? { nth: r.match.position?.nth ?? 2 } : {}) };
    this.touch();
  }

  setText(key: 'syllableText' | 'sigle', value: string): void {
    const r = this.selected!;
    if (key === 'sigle') { if (value.trim()) r.sigle = value.trim(); else delete r.sigle; }
    else if (value.trim()) r.match[key] = value; else delete r.match[key];
    this.touch();
  }

  // ---- conditions on fields ---------------------------------------------------------------

  get conditions(): FieldCondition[] { return this.selected?.conditions ?? []; }

  addCondition(preset: ConditionPreset): void {
    const r = this.selected!;
    (r.conditions ??= []).push(newCondition(preset));
    this.touch();
  }

  removeCondition(i: number): void {
    const r = this.selected!;
    r.conditions!.splice(i, 1);
    if (r.conditions!.length === 0) delete r.conditions;
    this.touch();
  }

  setConditionField(i: number, field: string): void {
    const list = this.selected!.conditions!;
    list[i] = withField(list[i], field.trim());
    this.touch();
  }

  setConditionOperator(i: number, op: string): void {
    const list = this.selected!.conditions!;
    list[i] = withOperator(list[i], op as ConditionOperator);
    this.touch();
  }

  setConditionValue(i: number, value: string): void {
    this.selected!.conditions![i].value = value;
    this.touch();
  }

  operatorsOf(c: FieldCondition) { return operatorsFor(c.field); }
  needsValue(c: FieldCondition): boolean { return needsValue(c.op); }
  conditionProblemOf(c: FieldCondition): string | null { return fieldConditionProblem(c); }
  /** The field is one the catalogue lists (not a name typed by hand that was never valid). */
  isListedField(c: FieldCondition): boolean { return RULE_FIELDS.some(f => f.path === c.field); }
  fieldHelp(c: FieldCondition): string { return fieldDef(c.field)?.description ?? ''; }

  /** A list of fixed values with "is one of" is shown as buttons that switch each value on and off. */
  isChoiceList(c: FieldCondition): boolean { return c.op === 'isOneOf' && this.valueChoices(c).length > 0; }
  chosen(c: FieldCondition, v: string): boolean { return (c.value ?? '').split(',').map(x => x.trim()).includes(v); }
  toggleChoice(i: number, v: string): void {
    const c = this.selected!.conditions![i];
    const set = new Set((c.value ?? '').split(',').map(x => x.trim()).filter(x => x));
    if (set.has(v)) set.delete(v); else set.add(v);
    c.value = this.valueChoices(c).filter(x => set.has(x)).join(',');
    this.touch();
  }

  /** Values to suggest for a condition: the fixed values of the field, or the flags of the project. */
  valueChoices(c: FieldCondition): string[] {
    if (c.field === 'note.flags') return this.flags.map(f => f.key);
    return fieldDef(c.field)?.values ?? [];
  }

  // ---- what the rule does to the element --------------------------------------------------

  readonly modeLabels: Record<MeiLevelMode, string> = { always: 'always', several: 'only when it has several notes', never: 'never (leave it out)' };

  get modesOfTarget(): MeiLevelMode[] { return MODES_OF_TARGET[this.selected?.target ?? 'nc']; }

  get elementName(): string {
    const a = [...(this.selected?.actions ?? [])].reverse().find(x => x.kind === 'element');
    return a && a.kind === 'element' ? a.name : '';
  }
  set elementName(v: string) {
    const r = this.selected!;
    const rest = (r.actions ?? []).filter(a => a.kind !== 'element');
    r.actions = v.trim() ? [...rest, { kind: 'element', name: v.trim() }] : rest;
    if (r.actions.length === 0) delete r.actions;
    this.touch();
  }

  get writeMode(): string {
    const a = [...(this.selected?.actions ?? [])].reverse().find(x => x.kind === 'mode');
    return a && a.kind === 'mode' ? a.mode : 'default';
  }
  set writeMode(v: string) {
    const r = this.selected!;
    const rest = (r.actions ?? []).filter(a => a.kind !== 'mode');
    r.actions = v === 'default' ? rest : [...rest, { kind: 'mode', mode: v as MeiLevelMode }];
    if (r.actions.length === 0) delete r.actions;
    this.touch();
  }

  /** A mode that does not suit the new target is dropped. */
  targetChanged(): void {
    const r = this.selected!;
    if (r.actions) {
      r.actions = r.actions.filter(a => a.kind !== 'mode' || MODES_OF_TARGET[r.target].includes(a.mode));
      if (r.actions.length === 0) delete r.actions;
    }
    this.suggestionCache.clear();
    this.touch();
  }

  // ---- attributes to set ------------------------------------------------------------------

  get setNames(): string[] { return Object.keys(this.selected?.set ?? {}); }

  get setRows(): { name: string; value: string }[] {
    return Object.entries(this.selected?.set ?? {}).map(([name, value]) => ({ name, value }));
  }

  /** Rows are keyed by name; renaming rebuilds the map in the same order. */
  renameAttr(oldName: string, newName: string): void {
    const set = this.selected!.set;
    const n = newName.trim();
    if (!n || n === oldName || n in set) return;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(set)) next[k === oldName ? n : k] = v;
    this.selected!.set = next;
    this.touch();
  }

  setAttrValue(name: string, value: string): void {
    this.selected!.set[name] = value;
    this.touch();
  }

  addAttr(name: string): void {
    const n = name.trim();
    if (!n || n in this.selected!.set) return;
    this.selected!.set[n] = '';
    this.touch();
  }

  removeAttr(name: string): void {
    delete this.selected!.set[name];
    this.touch();
  }

  suggestions(): MeiAttrDef[] {
    const r = this.selected;
    if (!r || !this.catalog) return [];
    let list = this.suggestionCache.get(r.target);
    if (!list) { list = attributesOf(this.catalog, targetElements(this.profile)[r.target]); this.suggestionCache.set(r.target, list); }
    return list;
  }

  valueOptions(name: string): string[] {
    return this.suggestions().find(a => a.name === name)?.values?.map(v => v.value) ?? [];
  }

  issue(name: string, value: string): AttrIssue | null {
    const r = this.selected!;
    return checkAttribute(this.catalog, targetElements(this.profile)[r.target], name, value.includes('{') ? null : value, this.profile.attributePolicy ?? 'warn');
  }

  get elementDoc(): string { return this.catalog?.elements[this.element]?.doc ?? ''; }
  get elementChildren(): string[] { return this.catalog?.elements[this.element]?.children ?? []; }

  get element(): string { return this.selected ? targetElements(this.profile)[this.selected.target] : ''; }

  problem(r: MeiAnnotationRule): string | null { return ruleProblem(r); }
  conditionProblem(r: MeiAnnotationRule): string | null { return conditionProblem(r); }

  preview(r: MeiAnnotationRule): { count: number; samples: string[] } {
    let p = this.previewCache.get(r.id);
    if (!p) { p = previewRule(this.previewRoot, r, 8); this.previewCache.set(r.id, p); }
    return p;
  }
}
