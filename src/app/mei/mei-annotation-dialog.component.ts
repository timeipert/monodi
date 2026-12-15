import { Component, Input, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import {
  AnnotationTarget, AttrIssue, DocumentRuleScope, MeiAnnotationRule, MeiAttrDef, MeiSchemaCatalog, RuleLike, SCOPE_LABELS, ScopeSubject,
  attributesOf, checkAttribute, describeRule, findAttribute, isValidAttributeName, likeOptions, previewRule, ruleProblem, scopedRule, scopesOf
} from '@monodi/core/mei';
import { RootContainer } from '../types/model';
import { getActiveMeiProfile } from './mei-annotation-context';
import { targetElements } from './mei-annotation-check';
import { MeiSchemaRegistry } from './schema/mei-schema-registry.service';
import { glyphFor, linkPath } from './mei-attribute-glyphs';
import { GLYPH_PATHS } from '../notes/glyph-paths';
import { NoteFlagDef } from '@monodi/core/document';
import { flagFor, flagWrites } from './mei-review';

/** What the dialog returns: the attributes set by hand and, for a note, its flags. */
export interface MeiAnnotationResult {
  attrs: Record<string, string>;
  /** The flags of the note after the edit (only for a note, `nc`). */
  flags?: string[];
  /** A rule to store in the document: set when the dialog was applied with a scope wider than this element. `attrs` is then unchanged. */
  rule?: MeiAnnotationRule;
  /** All rules stored in the document after the edit; set only when a rule was switched off or deleted in the list. */
  documentRules?: MeiAnnotationRule[];
}

/** The shapes of a neume component that can be picked by looking at them (see `mei-attribute-glyphs.ts`). */
const SHAPE_GROUPS: { attr: string; label: string; values: string[] }[] = [
  { attr: 'tilt', label: 'Tilt (direction of the stroke)', values: ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'] },
  { attr: 'curve', label: 'Curve', values: ['a', 'c'] },
  { attr: 'rellen', label: 'Length of the stroke', values: ['s', 'l'] },
  { attr: 'con', label: 'Connection to the previous note', values: ['g', 'l', 'e'] },
  { attr: 'angled', label: 'Angled', values: ['true'] },
  { attr: 'hooked', label: 'Hooked', values: ['true'] },
  { attr: 'ligated', label: 'Ligated', values: ['true'] }
];

interface Row { name: string; value: string }

/**
 * Edit the MEI attributes that are set by hand on a note (`<nc>`), a neume or a syllable. The
 * attributes offered and the values accepted come from the schema catalog of the active MEI profile;
 * an attribute the schema does not know can still be added (a warning, or an error in strict mode).
 * For a note, the dialog also sets its flags: a flag is the Monodi marker of an MEI form (for example V *Virga* writes `type="virga"`),
 * and a value set by hand that a flag writes exactly is offered as that flag. Returns a MeiAnnotationResult through `modal.close`.
 */
@Component({
  selector: 'app-mei-annotation-dialog',
  templateUrl: './mei-annotation-dialog.component.html',
  standalone: false
})
export class MeiAnnotationDialogComponent implements OnInit {
  @Input() target: AnnotationTarget = 'nc';
  /** Attributes set by hand so far. */
  @Input() attrs: Record<string, string> = {};
  /** Attributes that rules would set on this element, shown for information. */
  @Input() fromRules: Record<string, string> = {};
  /** Attributes the export mapping generates for this element; shown locked. Setting the same name overrides them. */
  @Input() generated: Record<string, string> = {};
  /** What is being edited, for the title (for example `Note G4 in "Glo"`). */
  @Input() subject = '';
  /** MEI element to edit when it is not the one the profile maps the target to (an accidental is an `accid`, not an `nc`). */
  @Input() elementName = '';
  /** The note flags of the project (for a note only). */
  @Input() flagDefs: NoteFlagDef[] = [];
  /** The flags of the note before the edit. */
  @Input() flags: string[] = [];
  /** The open document; with `place` it lets the dialog offer a rule for a wider scope and count what it reaches. */
  @Input() root?: RootContainer;
  /** Where the element is (syllable, line) and what "like this one" compares; see `scopeSubject`. */
  @Input() place?: ScopeSubject;
  /** Id for a rule made in this dialog. */
  @Input() newRuleId = 'new-rule';
  /** A copy of the rules stored in the document, for the list at the bottom. */
  @Input() documentRules: MeiAnnotationRule[] = [];

  /** `this` sets the attributes by hand on this element; the other values make a rule stored in the document. */
  scope: 'this' | DocumentRuleScope = 'this';
  like: RuleLike = 'any';
  ruleName = '';
  documentRulesChanged = false;
  /** The section "More attributes and options" is open; see `opensMore`. */
  moreOpen = false;
  private handRows: Row[] = [];
  private ruleRows: Row[] = [];

  /** The flags of the note as chosen in the dialog. */
  activeFlags: string[] = [];

  rows: Row[] = [];
  newName = '';
  loading = true;
  loadError = '';
  catalog?: MeiSchemaCatalog;
  element = 'nc';
  readonly profile = getActiveMeiProfile();
  readonly strict = this.profile?.attributePolicy === 'strict';
  available: MeiAttrDef[] = [];
  favorites: string[] = [];

  constructor(public modal: NgbActiveModal, private registry: MeiSchemaRegistry) {}

  async ngOnInit(): Promise<void> {
    this.rows = Object.entries(this.attrs).map(([name, value]) => ({ name, value }));
    this.activeFlags = [...this.flags];
    if (this.elementName) this.element = this.elementName;
    else if (this.profile) this.element = targetElements(this.profile)[this.target];
    else this.element = this.target;
    try {
      await this.registry.ready();
    } catch (e) {
      this.loadError = 'The bundled schema could not be loaded; attributes are not checked.';
    }
    this.catalog = this.registry.forProfile(this.profile?.schemaId, this.profile?.schemaExtensions);
    this.available = this.catalog ? attributesOf(this.catalog, this.element) : [];
    this.moreOpen = this.opensMore;
    const prefix = this.element + '@';
    this.favorites = (this.profile?.favoriteAttributes ?? []).filter(f => f.startsWith(prefix)).map(f => f.slice(prefix.length));
    this.loading = false;
  }

  get schemaLabel(): string { return this.catalog?.label ?? 'no schema'; }

  // --- scope: this element by hand, or a rule stored in the document ---

  /** A rule with a scope is offered for an element of the editor; not for an accidental and not without a document. */
  get canScope(): boolean { return !!this.root && !!this.place && !this.elementName && this.scopes.length > 0; }
  get scopes(): DocumentRuleScope[] { return this.place ? scopesOf(this.target, this.place) : []; }
  get likes(): { key: RuleLike; label: string }[] { return this.place ? likeOptions(this.target, this.place) : []; }
  scopeLabel(s: DocumentRuleScope): string { return SCOPE_LABELS[s]; }
  get kindName(): string { return this.target === 'nc' ? 'note' : this.target; }
  get ruleMode(): boolean { return this.canScope && this.scope !== 'this'; }

  /** The buttons of "Apply to": the element itself, then the wider places. */
  get scopeButtons(): { key: 'this' | DocumentRuleScope; label: string }[] {
    return [
      { key: 'this', label: `This ${this.kindName}` },
      ...this.scopes.map(s => ({ key: s as 'this' | DocumentRuleScope, label: `In ${SCOPE_LABELS[s]}` }))
    ];
  }

  /**
   * The simple form shows the shapes of a note, its flags and "Apply to"; everything else is in "More attributes and options".
   * The section starts open when it holds something the person has set (an attribute that no shape shows, a rule stored in the
   * document) and when the simple form would be empty (a neume or a syllable has no shapes and no flags).
   */
  get opensMore(): boolean {
    const shapeNames = new Set(this.shapeGroups.map(g => g.attr));
    const hasShapesOrFlags = this.shapeGroups.length > 0 || this.showFlags;
    return !hasShapesOrFlags || this.rows.some(r => !shapeNames.has(r.name)) || this.documentRules.length > 0;
  }

  setScope(s: 'this' | DocumentRuleScope): void {
    if (s === this.scope) return;
    if (this.scope === 'this') this.handRows = this.rows; else this.ruleRows = this.rows;
    this.rows = s === 'this' ? this.handRows : this.ruleRows;
    this.scope = s;
    if (!this.likes.some(l => l.key === this.like)) this.like = 'any';
  }

  /** The attributes of the rows that have a value. */
  private get filledAttrs(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of this.rows) if (r.value.trim() !== '') out[r.name] = r.value.trim();
    return out;
  }

  /** The rule the dialog would store now (only in rule mode). */
  get draftRule(): MeiAnnotationRule | undefined {
    if (!this.ruleMode || !this.place || this.scope === 'this') return undefined;
    return scopedRule({ id: this.newRuleId, target: this.target, scope: this.scope, like: this.like, attrs: this.filledAttrs, subject: this.place, name: this.ruleName });
  }

  get draftSentence(): string { const r = this.draftRule; return r ? describeRule(r) : ''; }

  get draftProblem(): string {
    const r = this.draftRule;
    if (!r) return '';
    if (Object.keys(r.set).length === 0) return 'Add at least one attribute with a value.';
    return ruleProblem(r) ?? '';
  }

  private previewKey = '';
  private previewCount = 0;
  /** How many elements the rule would reach, counted in the open document (cached until the rule changes). */
  get draftCount(): number {
    const r = this.draftRule;
    if (!r || !this.root || Object.keys(r.set).length === 0) return 0;
    const key = JSON.stringify(r);
    if (key !== this.previewKey) { this.previewKey = key; this.previewCount = previewRule(this.root, r, 0).count; }
    return this.previewCount;
  }

  // --- rules already stored in the document ---

  ruleSentence(r: MeiAnnotationRule): string { return describeRule(r); }
  ruleProblemOf(r: MeiAnnotationRule): string { return ruleProblem(r) ?? ''; }

  toggleDocumentRule(r: MeiAnnotationRule): void {
    r.enabled = !r.enabled;
    this.documentRulesChanged = true;
  }

  deleteDocumentRule(r: MeiAnnotationRule): void {
    this.documentRules = this.documentRules.filter(x => x !== r);
    this.documentRulesChanged = true;
  }

  def(name: string): MeiAttrDef | undefined {
    return this.catalog ? findAttribute(this.catalog, this.element, name) : undefined;
  }

  issue(row: Row): AttrIssue | null {
    if (this.rows.filter(r => r.name === row.name).length > 1) return { level: 'error', message: `@${row.name} appears twice.` };
    // A value of a rule may hold placeholders such as {pname}; it is only known when the rule runs.
    if (this.ruleMode && row.value.includes('{')) return null;
    return checkAttribute(this.catalog, this.element, row.name, row.value, this.profile?.attributePolicy ?? 'warn');
  }

  /** Suggested values for the attribute, from the schema. */
  valueOptions(row: Row): string[] {
    return this.def(row.name)?.values?.map(v => v.value) ?? [];
  }

  valueTitle(name: string): string {
    const d = this.def(name);
    if (!d) return '';
    const kind = d.typeName ?? d.type;
    return `${kind}${d.list ? ' (list)' : ''}${d.min !== undefined || d.max !== undefined ? ` ${d.min ?? ''}–${d.max ?? ''}` : ''}`;
  }

  get newNameProblem(): string {
    const n = this.newName.trim();
    if (!n) return '';
    if (!isValidAttributeName(n)) return `"${n}" is not a valid attribute name.`;
    if (this.rows.some(r => r.name === n)) return `@${n} is already set.`;
    return '';
  }

  /** The typed name is not in the schema (it can still be added unless strict). */
  get newNameUnknown(): boolean {
    const n = this.newName.trim();
    return !!n && !!this.catalog && !this.newNameProblem && !this.def(n);
  }

  get newNameDoc(): string { return this.def(this.newName.trim())?.doc ?? ''; }

  add(name: string = this.newName): void {
    const n = name.trim();
    if (!n || this.rows.some(r => r.name === n) || !isValidAttributeName(n)) return;
    this.rows.push({ name: n, value: '' });
    this.newName = '';
  }

  remove(i: number): void {
    this.rows.splice(i, 1);
  }

  /** The shape groups the element has attributes for (only a note, `nc`, has them). */
  get shapeGroups() {
    return this.target === 'nc' ? SHAPE_GROUPS.filter(g => this.available.some(a => a.name === g.attr)) : [];
  }

  shapeValue(attr: string): string | undefined {
    return this.rows.find(r => r.name === attr)?.value.trim() || undefined;
  }

  /** Picks a shape; picking the one that is set removes it. */
  setShape(attr: string, value: string): void {
    const row = this.rows.find(r => r.name === attr);
    if (row && row.value.trim() === value) { this.rows.splice(this.rows.indexOf(row), 1); return; }
    if (row) row.value = value; else this.rows.push({ name: attr, value });
  }

  /** Path data of the drawing for a shape, relative to the centre of the note head. */
  shapePath(attr: string, value: string): string { return glyphFor(attr, value)?.d ?? ''; }

  /** The outline of Monodi's normal note head, centred on the origin (the head glyph is drawn at 24..36 × 0..60, centre 30, 30). */
  readonly headPath = GLYPH_PATHS['Normal'];

  /**
   * For a shape that joins two heads (`ligated`, `con="e"`): the place of the other head in the button (relative to the first) and the
   * band between them, as the staff draws it; null for the other shapes.
   */
  shapeLink(attr: string, value: string): { x: number; y: number; band: string } | null {
    const link = glyphFor(attr, value)?.link;
    if (link === 'next') return { x: 13, y: 5, band: linkPath({ x: 0, y: 0 }, { x: 13, y: 5 }) };
    if (link === 'previous') return { x: -13, y: -5, band: linkPath({ x: -13, y: -5 }, { x: 0, y: 0 }) };
    return null;
  }

  shapeLabel(attr: string, value: string): string { return value === 'true' ? attr : `${attr}="${value}"`; }

  get elementDoc(): string { return this.catalog?.elements[this.element]?.doc ?? ''; }
  get elementChildren(): string[] { return this.catalog?.elements[this.element]?.children ?? []; }

  get rowNames(): string[] { return this.rows.map(r => r.name); }

  get canApply(): boolean {
    if (this.ruleMode && this.draftProblem) return false;
    return this.rows.every(r => r.value.trim() === '' || this.issue(r)?.level !== 'error');
  }

  apply(): void {
    let result: MeiAnnotationResult;
    if (this.ruleMode) {
      // A rule: the attributes of this element stay as they were.
      result = { attrs: { ...this.attrs }, rule: this.draftRule };
    } else {
      result = { attrs: this.filledAttrs };
      if (this.showFlags) result.flags = [...this.activeFlags];
    }
    if (this.documentRulesChanged) result.documentRules = this.documentRules;
    this.modal.close(result);
  }

  /** Flags are offered for a note (not for an accidental, a neume or a syllable) when the project has any; a rule for a wider scope sets no flags. */
  get showFlags(): boolean { return this.target === 'nc' && !this.elementName && this.flagDefs.length > 0 && !this.ruleMode; }

  isFlagOn(key: string): boolean { return this.activeFlags.includes(key); }

  toggleFlag(key: string): void {
    this.activeFlags = this.isFlagOn(key) ? this.activeFlags.filter(k => k !== key) : [...this.activeFlags, key];
  }

  flagWrites(def: NoteFlagDef): string { return flagWrites(def) || 'nothing (no MEI form chosen)'; }

  /** A flag that writes exactly this value; the row can be replaced by it (see flagFor). */
  flagForRow(row: Row): NoteFlagDef | undefined {
    return this.showFlags && row.value.trim() ? flagFor(row.name, row.value.trim(), this.flagDefs) : undefined;
  }

  /** Replaces the hand-set value by the flag that writes the same. */
  useFlag(row: Row, def: NoteFlagDef): void {
    this.rows.splice(this.rows.indexOf(row), 1);
    if (!this.isFlagOn(def.key)) this.activeFlags = [...this.activeFlags, def.key];
  }

  /** Names the flags of the note wrote before the edit: the generated list shows them in the flag section instead. */
  private get namesFromFlags(): Set<string> {
    const names = new Set<string>();
    for (const key of this.flags) for (const n of Object.keys(this.flagDefs.find(d => d.key === key)?.mei ?? {})) names.add(n);
    return names;
  }

  get generatedEntries(): { name: string; value: string }[] {
    const fromFlags = this.showFlags ? this.namesFromFlags : new Set<string>();
    return Object.entries(this.generated).filter(([n]) => !this.rows.some(r => r.name === n) && !fromFlags.has(n)).map(([name, value]) => ({ name, value }));
  }

  get ruleEntries(): { name: string; value: string }[] {
    return Object.entries(this.fromRules).map(([name, value]) => ({ name, value }));
  }
}
