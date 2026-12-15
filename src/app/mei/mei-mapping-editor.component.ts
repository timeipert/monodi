import { Component, Input, Output, EventEmitter, OnInit, OnDestroy } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { APIService, ProjectSettings, Document as MonodiDocument } from '../api.service';
import { UserService } from '../user.service';
import { StatusLineService } from '../status-line.service';
import { v4 as uuidv4 } from 'uuid';
import { NoteFlagDef, RESERVED_FLAG_KEYS, flagShortcutKey, parseSvgToGlyph, validateFlagKey } from '@monodi/core/document';
import { MEI_PRESETS, MeiMappingProfileV2, MeiPatternRule, MeiSyllableTypeForm, MeiSyllableTypeKey, MeiSyllableTypeRule, DEFAULT_SYLLABLE_TYPES, DEFAULT_STAFF, syllableTypeRule, normalizePatternRule, patternBaseCode, patternNoteCount, defaultMeiProfile, upgradeMeiProfile, bodyStructureIssues, ENTITY_FIELDS, MEI_ELEMENT_SUGGESTIONS, MeiEntityKey, MeiEntityRule, StartRowId, StartTarget, SHAPE_TEMPLATES, ShapeTemplate, patternRuleFromShape, resetRow, rowChanged, emitMei, AttrIssue, MeiAttrDef, MeiSchemaCatalog, attributesOf, checkAttribute, findAttribute } from '@monodi/core/mei';
import { SAMPLE_DOCUMENT, SAMPLE_META } from './mei-sample';
import { validateMeiProfile, MeiValidationError } from './mei-validation';
import { checkAnnotations } from './mei-annotation-check';
import { OpenSourceEvent } from './mei-written-panel.component';
import { MeiSchemaRegistry } from './schema/mei-schema-registry.service';
import { RootContainer, ContainerKind, LinePartKind } from '../types/model';
import { downloadBlob } from '../download';

/** Above this syllable count the preview is truncated to the first N lines so
 *  a large chant doesn't freeze the debounced live-preview render. */
const PREVIEW_SYLLABLE_LIMIT = 40;
const PREVIEW_MAX_ZEILEN = 2;

type MeiTabId = 'start' | 'general' | 'levels' | 'elements' | 'header' | 'patterns' | 'flags' | 'rules' | 'schema' | 'written';

@Component({
    selector: 'app-mei-mapping-editor',
    templateUrl: './mei-mapping-editor.component.html',
    styleUrls: ['./mei-mapping-editor.component.css'],
    standalone: false
})
export class MeiMappingEditorComponent implements OnInit, OnDestroy {
  @Input() settings!: ProjectSettings;
  @Output() settingsChange = new EventEmitter<void>();

  selectedNodeId: string = 'start';
  entityFields = ENTITY_FIELDS;
  meiSuggestions = MEI_ELEMENT_SUGGESTIONS;
  commonAttributes = ['pname', 'oct', 'line', 'shape', 'curve', 'con', 'type', 'n', 'xml:id', 'startid', 'endid', 'corresp'];
  
  previewXml: string = '';
  validationErrors: MeiValidationError[] = [];

  // --- Preview source (built-in sample vs. a real workspace document) ---
  /** Selected preview source: 'sample' or a document id. */
  previewSourceId: string = 'sample';
  /** Workspace documents offered in the source selector; loaded lazily. */
  documentList: MonodiDocument[] = [];
  private documentsLoaded = false;
  loadingDocList = false;
  /** True while the chosen document's notes are being fetched. */
  loadingPreviewDoc = false;
  /** True when the preview was shortened for a very large document. */
  previewTruncated = false;

  /** The document currently feeding the preview (defaults to the sample). */
  private previewRoot: RootContainer = SAMPLE_DOCUMENT;
  private previewMeta: MonodiDocument = SAMPLE_META;

  /** Cache of the last fetched document so profile edits never refetch and
   *  re-selecting the same document is instant. */
  private cachedDocId: string | null = null;
  private cachedRoot: RootContainer | null = null;
  private cachedMeta: MonodiDocument | null = null;

  private token: string | null = null;
  private userSub?: Subscription;

  /** Two-click arm state for the per-entity "reset to default" action. */
  armedResetEntity: MeiEntityKey | null = null;
  private resetArmTimeout: any;

  /** Stable reference to the pristine default profile, used to detect and
   *  revert deviations. Never mutated. */
  private readonly defaultProfile: MeiMappingProfileV2 = defaultMeiProfile();

  /** Memoized "differs from default" results. Invalidated on every mutation
   *  via emitChange(), so entries are recomputed lazily on next read. */
  private diffCache: { entities: Partial<Record<MeiEntityKey, boolean>>; skeleton?: boolean } = { entities: {} };

  private settingsChange$ = new Subject<void>();

  constructor(
    private statusLine: StatusLineService,
    private api: APIService,
    private userService: UserService,
    private schemas: MeiSchemaRegistry,
  ) {}

  ngOnInit() {
    // The bundled schema loads in the background; the preview check uses it as soon as it is there.
    this.schemas.ready().then(() => this.updatePreview(), () => {});
    this.settingsChange$.pipe(
      debounceTime(300)
    ).subscribe(() => {
      this.updatePreview();
      this.settingsChange.emit();
    });

    this.userSub = this.userService.user.subscribe(u => this.token = u?.token ?? null);

    // Initial preview load
    setTimeout(() => this.updatePreview(), 50);
  }

  ngOnDestroy() {
    this.settingsChange$.complete();
    this.userSub?.unsubscribe();
    clearTimeout(this.resetArmTimeout);
  }

  // --- Preview source selection ---

  /** Lazily load the workspace document list the first time the selector is
   *  opened. Notes are NOT fetched here — only the lightweight document list. */
  ensureDocListLoaded() {
    if (this.documentsLoaded || this.loadingDocList) return;
    this.loadingDocList = true;
    this.api.listDocuments(this.token || '').subscribe({
      next: (res) => {
        if (res.kind === 'DocumentsRetrieved') {
          this.documentList = res.documents;
          this.documentsLoaded = true;
        }
        this.loadingDocList = false;
      },
      error: () => { this.loadingDocList = false; }
    });
  }

  /** Label for a document option in the source selector. */
  docLabel(d: MonodiDocument): string {
    return d.dokumenten_id || d.textinitium || d.id;
  }

  onPreviewSourceChange(event: Event) {
    const val = (event.target as HTMLSelectElement).value;
    this.previewSourceId = val;

    if (val === 'sample') {
      this.previewRoot = SAMPLE_DOCUMENT;
      this.previewMeta = SAMPLE_META;
      this.updatePreview();
      return;
    }

    // Serve from cache when re-selecting the same document.
    if (this.cachedDocId === val && this.cachedRoot && this.cachedMeta) {
      this.previewRoot = this.cachedRoot;
      this.previewMeta = this.cachedMeta;
      this.updatePreview();
      return;
    }

    const doc = this.documentList.find(d => d.id === val);
    if (!doc) { this.fallbackToSample('Document not found.'); return; }

    this.loadingPreviewDoc = true;
    this.api.getDocumentNotes(this.token || '', val).subscribe({
      next: (res) => {
        this.loadingPreviewDoc = false;
        if (res.kind === 'NotesRetrieved' && res.data) {
          this.previewRoot = res.data as RootContainer;
          this.previewMeta = doc;
          this.cachedDocId = val;
          this.cachedRoot = res.data as RootContainer;
          this.cachedMeta = doc;
          this.updatePreview();
        } else {
          this.fallbackToSample('This document has no transcription yet.');
        }
      },
      error: () => {
        this.loadingPreviewDoc = false;
        this.fallbackToSample('Failed to load the document transcription.');
      }
    });
  }

  private fallbackToSample(message: string) {
    this.statusLine.warning(message);
    this.previewSourceId = 'sample';
    this.previewRoot = SAMPLE_DOCUMENT;
    this.previewMeta = SAMPLE_META;
    this.updatePreview();
  }

  /** Total syllable count across the whole container tree. */
  private countSyllables(node: any): number {
    if (!node) return 0;
    if (node.kind === ContainerKind.ZeileContainer) {
      return (node.children || []).filter((c: any) => c.kind === LinePartKind.Syllable).length;
    }
    if (node.children) {
      return node.children.reduce((sum: number, c: any) => sum + this.countSyllables(c), 0);
    }
    return 0;
  }

  /** Build a shallow-copied RootContainer keeping only the first `maxZeilen`
   *  Zeile containers (in document order). The original is never mutated. */
  private truncateRoot(root: RootContainer, maxZeilen: number): RootContainer {
    const state = { zeilen: 0 };
    const cloneChildren = (children: any[]): any[] => {
      const out: any[] = [];
      for (const child of children) {
        if (state.zeilen >= maxZeilen) break;
        if (child.kind === ContainerKind.ZeileContainer) {
          out.push(child); // by reference; read-only in emitMei
          state.zeilen++;
        } else if (child.children) {
          // structural container (Formteil/Misc) — recurse, keep if non-empty
          const kept = cloneChildren(child.children);
          if (kept.length > 0) out.push({ ...child, children: kept });
        } else {
          // leaf container (e.g. Paratext) appearing before the cutoff
          out.push(child);
        }
      }
      return out;
    };
    return { ...root, children: cloneChildren(root.children) };
  }

  get hasValidationError(): boolean { return this.validationErrors.some(e => e.isError); }

  /** True for the tabs that are not an element of the entity tree. */
  get isPseudoNode(): boolean {
    return ['skeleton', 'levels', 'header', 'patterns', 'flags', 'rules', 'schema'].includes(this.selectedNodeId);
  }

  /** Document the rules panel counts matches on. */
  get rulesPreviewRoot(): RootContainer { return this.previewRoot; }

  get activeProfile(): MeiMappingProfileV2 | undefined {
    if (!this.settings || !this.settings.meiProfiles) return undefined;
    return this.settings.meiProfiles.find(p => p.id === this.settings.activeMeiProfileId);
  }

  onProfileChange(event: any) {
    const id = event.target.value;
    if (this.settings && id) {
      this.settings.activeMeiProfileId = id;
      this.emitChange(true); // immediate
    }
  }

  /**
   * Switches to the built-in profile of a preset (made from the preset when a person deleted it). Nothing is overwritten: the
   * profile that was active keeps its changes and stays in the profile list.
   */
  switchToPreset(presetId: string): void {
    const preset = MEI_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    this.settings.meiProfiles = this.settings.meiProfiles || [];
    let profile = this.settings.meiProfiles.find(p => p.presetId === presetId);
    if (!profile) {
      profile = preset.build();
      profile.id = preset.id;
      this.settings.meiProfiles.push(profile);
    }
    this.settings.activeMeiProfileId = profile.id;
    this.emitChange(true);
  }

  /** The syllable types of Monodi that are not normal, with the names of the editor. */
  readonly syllableTypeKeys: { key: MeiSyllableTypeKey; label: string }[] = [
    { key: 'WithoutNotes', label: 'Without notes' },
    { key: 'SourceEllipsis', label: 'Ellipsis of the source (...)' },
    { key: 'EditorialEllipsis', label: 'Ellipsis of the edition (<...>)' }
  ];
  readonly syllableTypeForms: { form: MeiSyllableTypeForm; label: string }[] = [
    { form: 'attribute', label: '<syllable type="…">' },
    { form: 'supplied', label: '<supplied> around the syllable' },
    { form: 'gap', label: '<gap/> in the syllable' },
    { form: 'none', label: 'Not written' }
  ];

  typeRule(key: MeiSyllableTypeKey): MeiSyllableTypeRule {
    return syllableTypeRule(this.activeProfile!, key) ?? DEFAULT_SYLLABLE_TYPES[key];
  }

  /** Writes a complete rule for the type, so the profile keeps it when the defaults change. */
  setTypeRule(key: MeiSyllableTypeKey, change: Partial<MeiSyllableTypeRule>) {
    const profile = this.activeProfile!;
    profile.syllableTypes = { ...profile.syllableTypes, [key]: { ...this.typeRule(key), ...change } };
    this.emitChange();
  }

  typeRuleDiffers(key: MeiSyllableTypeKey): boolean {
    return JSON.stringify(this.typeRule(key)) !== JSON.stringify(DEFAULT_SYLLABLE_TYPES[key]);
  }

  get staff() { return this.activeProfile?.staff ?? DEFAULT_STAFF; }

  setStaff(change: Partial<typeof DEFAULT_STAFF>) {
    this.activeProfile!.staff = { ...this.staff, ...change };
    this.emitChange();
  }

  emitChange(immediate: boolean = false) {
    // Any mutation invalidates the diff cache so the "modified" indicators
    // recompute on their next read (synchronously, before the debounce).
    this.diffCache = { entities: {} };
    if (immediate) {
      this.settingsChange.emit();
    } else {
      this.settingsChange$.next();
    }
  }

  /** Result panel shown next to the settings (off by default). */
  showPreview = false;

  togglePreview() {
    this.showPreview = !this.showPreview;
    if (this.showPreview) this.updatePreview();
  }

  /** Profile "Manage" menu open. */
  manageOpen = false;

  // --- Sections: the start page lists them, a click opens one ---
  /** Titles of the sections, for the breadcrumb. */
  readonly tabs: { id: MeiTabId; label: string }[] = [
    { id: 'start',    label: 'MEI export' },
    { id: 'general',  label: 'Structure' },
    { id: 'levels',   label: 'Element names' },
    { id: 'elements', label: 'Elements' },
    { id: 'header',   label: 'File header' },
    { id: 'flags',    label: 'Flags' },
    { id: 'patterns', label: 'Neume shapes' },
    { id: 'rules',    label: 'Rules' },
    { id: 'schema',   label: 'Schema' },
    { id: 'written',  label: 'What is written?' }
  ];

  /** The title of the open section, last part of the breadcrumb. */
  get crumb(): string { return this.tabs.find(t => t.id === this.tab)?.label ?? ''; }

  /** The row of the start page that a section belongs to; only rows with a default have one. */
  private static readonly SECTION_ROW: Partial<Record<MeiTabId, StartRowId>> = {
    general: 'structure', levels: 'levels', elements: 'elements', header: 'header', schema: 'schema'
  };

  /** The open section differs from the default, so "Reset to default" is offered. */
  get sectionChanged(): boolean {
    const id = MeiMappingEditorComponent.SECTION_ROW[this.tab];
    return !!id && !!this.activeProfile && rowChanged(this.activeProfile, id);
  }

  /** Reset of the open section waits for a second click. */
  armedSectionReset = false;
  private sectionResetTimer?: ReturnType<typeof setTimeout>;

  resetSection(): void {
    const id = MeiMappingEditorComponent.SECTION_ROW[this.tab];
    if (!id || !this.activeProfile) return;
    if (!this.armedSectionReset) {
      this.armedSectionReset = true;
      clearTimeout(this.sectionResetTimer);
      this.sectionResetTimer = setTimeout(() => { this.armedSectionReset = false; }, 4000);
      return;
    }
    this.resetStartRow(id);
  }

  /** A row of the start page was clicked: open its section (the Elements section with the entity of the row selected). */
  openStart(target: StartTarget): void {
    if (target.section === 'elements' && target.entity) this.selectNode(target.entity);
    else this.setTab(target.section);
  }

  /** Puts the settings of a row back to the default. */
  resetStartRow(id: StartRowId): void {
    if (!this.activeProfile) return;
    clearTimeout(this.sectionResetTimer);
    this.armedSectionReset = false;
    resetRow(this.activeProfile, id);
    this.emitChange(true);
    this.statusLine.success('Reset to the default.');
  }

  /** Last entity shown in the Elements tab, so switching tabs and back keeps the selection. */
  private lastEntity: MeiEntityKey = 'note';

  readonly entityGroups: { title: string; items: { key: MeiEntityKey; label: string; hint: string; depth: number }[] }[] = [
    { title: 'Text and layout', items: [
      { key: 'formteil', label: 'Section (Formteil)', hint: 'A part of the chant', depth: 0 },
      { key: 'zeile', label: 'Line', hint: 'One manuscript line', depth: 1 },
      { key: 'clef', label: 'Clef', hint: 'Clef at the start of a line', depth: 2 },
      { key: 'paratext', label: 'Paratext', hint: 'Rubrics and other text outside the melody', depth: 2 }
    ] },
    { title: 'Syllables', items: [
      { key: 'syllable', label: 'Syllable', hint: 'Text syllable with its notes', depth: 0 },
      { key: 'syllableText', label: 'Syllable text', hint: 'The words under the notes', depth: 1 }
    ] },
    { title: 'Neumes and notes', items: [
      { key: 'neume', label: 'Neume', hint: 'Notes written without a gap', depth: 0 },
      { key: 'note', label: 'Note', hint: 'A single note (default)', depth: 1 },
      { key: 'oriscus', label: 'Oriscus', hint: 'Replaces Note for oriscus notes', depth: 1 },
      { key: 'quilisma', label: 'Quilisma', hint: 'Replaces Note for quilisma notes', depth: 1 },
      { key: 'strophicus', label: 'Strophicus', hint: 'Replaces Note for strophicus notes', depth: 1 },
      { key: 'liquescent', label: 'Liquescent', hint: 'Replaces Note for liquescent notes', depth: 1 }
    ] }
  ];

  get tab(): MeiTabId {
    switch (this.selectedNodeId) {
      case 'skeleton': return 'general';
      case 'levels': return 'levels';
      case 'header': return 'header';
      case 'patterns': return 'patterns';
      case 'flags': return 'flags';
      case 'rules': return 'rules';
      case 'schema': return 'schema';
      case 'written': return 'written';
      case 'start': return 'start';
      default: return 'elements';
    }
  }

  setTab(t: MeiTabId) {
    this.selectNode(t === 'general' ? 'skeleton' : t === 'elements' ? this.lastEntity : t);
  }

  /** Rule that the Rules tab opens with (set when a row of "What is written?" is clicked). */
  focusRuleId?: string;

  /** A row of "What is written?" was clicked: open the place where its source is edited. */
  openSource(e: OpenSourceEvent): void {
    this.focusRuleId = undefined;
    if (e.source === 'rule') { this.focusRuleId = e.ruleId; this.setTab('rules'); }
    else if (e.source === 'flag') this.setTab('flags');
    else if (e.source === 'pattern') this.setTab('patterns');
    else if (/ in Levels$/.test(e.origin)) this.setTab('levels');
    else this.selectNode(e.target === 'nc' ? 'note' : e.target);
  }

  get selectedEntityMeta(): { label: string; hint: string } | undefined {
    for (const g of this.entityGroups) {
      const e = g.items.find(i => i.key === this.selectedNodeId);
      if (e) return e;
    }
    return undefined;
  }

  selectNode(id: string) {
    this.selectedNodeId = id;
    if (this.entityGroups.some(g => g.items.some(i => i.key === id))) this.lastEntity = id as MeiEntityKey;
    this.armedResetEntity = null; // never carry an armed reset across nodes
    this.armedSectionReset = false;
  }

  // --- Deviation detection (memoized) ---

  /** Deterministic stringify with sorted object keys, so two structurally
   *  equal rules compare equal regardless of property order. */
  private stableStringify(obj: any): string {
    if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) return '[' + obj.map(x => this.stableStringify(x)).join(',') + ']';
    const keys = Object.keys(obj).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + this.stableStringify(obj[k])).join(',') + '}';
  }

  /** True if the active profile's rule for `key` differs from the default. */
  entityDiffers(key: MeiEntityKey): boolean {
    const profile = this.activeProfile;
    if (!profile) return false;
    if (this.diffCache.entities[key] === undefined) {
      this.diffCache.entities[key] =
        this.stableStringify(profile.entities[key]) !== this.stableStringify(this.defaultProfile.entities[key]);
    }
    return this.diffCache.entities[key]!;
  }

  /** True if the skeleton chain or the header toggle differs from the default. */
  skeletonDiffers(): boolean {
    const profile = this.activeProfile;
    if (!profile) return false;
      this.diffCache.skeleton =
        this.stableStringify(profile.skeleton) !== this.stableStringify(this.defaultProfile.skeleton) ||
        profile.emitHeader !== this.defaultProfile.emitHeader ||
        profile.inlineInterventions !== this.defaultProfile.inlineInterventions;
    return this.diffCache.skeleton;
  }

  /** Convenience for the rule editor: does the currently selected entity differ? */
  get selectedEntityDiffers(): boolean {
    if (this.isPseudoNode) return false;
    return this.entityDiffers(this.selectedNodeId as MeiEntityKey);
  }

  /** Two-click revert of only the selected entity's rule to the default. */
  resetEntityToDefault() {
    if (!this.activeProfile || this.isPseudoNode) return;
    const key = this.selectedNodeId as MeiEntityKey;

    if (this.armedResetEntity !== key) {
      // First click — arm, auto-disarm after a few seconds.
      this.armedResetEntity = key;
      clearTimeout(this.resetArmTimeout);
      this.resetArmTimeout = setTimeout(() => { this.armedResetEntity = null; }, 4000);
      return;
    }

    // Second click — execute.
    clearTimeout(this.resetArmTimeout);
    this.armedResetEntity = null;
    this.activeProfile.entities[key] = JSON.parse(JSON.stringify(this.defaultProfile.entities[key]));
    this.emitChange(true);
    this.statusLine.success(`"${key}" reset to default.`);
  }

  // --- Note flags (user-defined, e.g. virga) ---
  newFlagLabel = '';
  /** Key typed by the user; empty means "use the suggestion". */
  newFlagKeyInput = '';

  // --- Flags and the MEI vocabulary ---

  /** MEI element of a note, as the profile names it. */
  get ncElement(): string { return this.activeProfile?.entities.note.tag || 'nc'; }

  private ncCatalogMemo?: { key: string; value: MeiSchemaCatalog | undefined };
  /** The schema catalog of the active profile (with its own additions), kept between change detection runs. */
  get ncCatalog(): MeiSchemaCatalog | undefined {
    const p = this.activeProfile;
    const key = JSON.stringify([p?.schemaId, p?.schemaExtensions]);
    if (!this.ncCatalogMemo || this.ncCatalogMemo.key !== key) {
      this.ncCatalogMemo = { key, value: p ? this.schemas.forProfile(p.schemaId, p.schemaExtensions) : undefined };
    }
    return this.ncCatalogMemo.value;
  }

  get ncAttrDefs(): MeiAttrDef[] { return this.ncCatalog ? attributesOf(this.ncCatalog, this.ncElement) : []; }

  /** Neume forms the schema lists for `@type` of a note (virga, punctum, …). */
  get ncTypeValues(): { value: string; doc?: string }[] {
    return (this.ncCatalog ? findAttribute(this.ncCatalog, this.ncElement, 'type')?.values : undefined) ?? [];
  }

  /** The MEI neume forms a flag can stand for, with the ones of the standard set first. */
  private readonly standardForms = ['virga', 'punctum', 'apostropha', 'bistropha', 'tristropha', 'virgastrata'];
  get standardFlagForms(): string[] {
    const have = new Set(this.noteFlags.map(f => f.mei?.['type']));
    const known = new Set(this.ncTypeValues.map(v => v.value));
    return this.standardForms.filter(v => known.has(v) && !have.has(v));
  }

  flagMeiType(fd: NoteFlagDef): string { return fd.mei?.['type'] ?? ''; }
  setFlagMeiType(fd: NoteFlagDef, value: string) {
    fd.mei = { ...(fd.mei ?? {}) };
    if (value) fd.mei['type'] = value; else delete fd.mei['type'];
    this.emitChange(true);
  }

  /** What the flag writes, as the export will: `<nc type="virga"/>`. */
  flagXml(fd: NoteFlagDef): string {
    const attrs = Object.entries(fd.mei ?? {}).filter(([, v]) => v !== '').map(([k, v]) => ` ${k}="${v}"`).join('');
    return `<${fd.meiTag || this.ncElement}${attrs}/>`;
  }

  flagIssues(fd: NoteFlagDef): AttrIssue[] {
    const el = fd.meiTag || this.ncElement;
    const out: AttrIssue[] = [];
    if (fd.meiTag && this.ncCatalog && !this.ncCatalog.elements[fd.meiTag]) out.push({ level: 'warning', message: `<${fd.meiTag}> is not an element of the schema "${this.ncCatalog.label}".` });
    for (const [k, v] of Object.entries(fd.mei ?? {})) {
      const issue = checkAttribute(this.ncCatalog, el, k, v, this.activeProfile?.attributePolicy ?? 'warn');
      if (issue) out.push(issue);
    }
    return out;
  }

  addFlagAttr(fd: NoteFlagDef, name: string) {
    fd.mei = { ...(fd.mei ?? {}) };
    if (!(name in fd.mei)) fd.mei[name] = '';
    this.emitChange();
  }

  /** Adds a flag for an MEI neume form (for example virga) with the connection already made. */
  addStandardFlag(value: string) {
    const label = value.charAt(0).toUpperCase() + value.slice(1);
    const free = this.freeFlagKeys;
    const key = label.toUpperCase().split('').find(c => free.includes(c)) ?? free[0];
    if (!key) { this.statusLine.error('All letters are taken.'); return; }
    this.noteFlags.push({ key, label, abbrev: key, mei: { type: value } });
    this.emitChange(true);
  }

  get noteFlags(): NoteFlagDef[] {
    return this.settings.noteFlags ??= [];
  }

  /** Letters still free for a new flag. */
  get freeFlagKeys(): string[] {
    const used = new Set(this.noteFlags.map(f => f.key));
    return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(k => !RESERVED_FLAG_KEYS.includes(k) && !used.has(k));
  }

  /** The label's first free letter (Virga → V), else the first free letter. */
  get suggestedFlagKey(): string {
    const free = this.freeFlagKeys;
    const fromLabel = this.newFlagLabel.toUpperCase().split('').find(c => free.includes(c));
    return fromLabel ?? free[0] ?? '';
  }

  /** Digit that toggles a flag in the editor (1-9, 0), or null beyond the tenth. */
  flagKeyFor(key: string): string | null {
    return flagShortcutKey(this.noteFlags, key);
  }

  get newFlagKey(): string {
    return this.newFlagKeyInput || this.suggestedFlagKey;
  }

  onFlagKeyInput(el: HTMLInputElement) {
    // Case does not matter to the user: v → V, and only the last typed letter counts.
    this.newFlagKeyInput = el.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(-1);
    el.value = this.newFlagKeyInput;
  }

  /** Why the form cannot be submitted yet (null = fine). Shown inline instead of failing on click. */
  get flagFormHint(): string | null {
    if (!this.newFlagLabel.trim()) return 'Give the flag a name, e.g. Virga.';
    const key = this.newFlagKey;
    if (!key) return 'All letters are taken.';
    const err = validateFlagKey(key, this.noteFlags);
    if (!err) return null;
    const alt = this.suggestedFlagKey;
    const reason = RESERVED_FLAG_KEYS.includes(key) ? `${key} is already used for a note type.`
      : `${key} is already used by another flag.`;
    return alt ? `${reason} Try ${alt}.` : reason;
  }

  addNoteFlag() {
    if (this.flagFormHint) return;
    const key = this.newFlagKey;
    const label = this.newFlagLabel.trim();
    // A name that is an MEI neume form (Virga, Punctum, …) is connected to it right away.
    const form = this.ncTypeValues.find(v => v.value === label.toLowerCase());
    this.noteFlags.push({ key, label, abbrev: key, mei: form ? { type: form.value } : {} });
    this.newFlagLabel = '';
    this.newFlagKeyInput = '';
    this.emitChange(true);
  }

  removeNoteFlag(i: number) {
    this.noteFlags.splice(i, 1);
    this.emitChange(true);
  }

  /** Loads an SVG file (paths only) as the flag's outline. */
  async onFlagSvg(event: Event, fd: NoteFlagDef) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const glyph = parseSvgToGlyph(await file.text());
    if (!glyph) {
      this.statusLine.error('No <path> with a viewBox found in this SVG.');
    } else {
      fd.svgPath = glyph.d;
      fd.viewBox = glyph.viewBox;
      this.emitChange(true);
    }
    (event.target as HTMLInputElement).value = '';
  }

  clearFlagSvg(fd: NoteFlagDef) {
    fd.svgPath = undefined;
    fd.viewBox = undefined;
    this.emitChange(true);
  }

  // --- Pattern rules (pattern [+ manuscript] → MEI attributes per nc) ---
  /** Structured nc attributes offered as quick fields; any other name can be added freely. */
  readonly ncAttributeNames = ['tilt', 'curve', 'con', 'q', 'ho', 'type', 'facs'];
  /** One-click attributes offered per note in a pattern rule. */
  readonly quickAttributes = ['tilt', 'curve', 'con', 'q', 'ho'];
  newPatternCode = '';
  newPatternSigle = '';

  get patternRules(): MeiPatternRule[] {
    const p = this.activeProfile;
    if (!p) return [];
    return p.patternRules ??= [];
  }

  /** Master/detail state of the Patterns tab. */
  selectedPattern: string | null = null;
  patternFilter = '';
  /** Manuscript the shown rule applies to; '' = all manuscripts. */
  scopeSigle = '';
  newOverrideSigle = '';
  knownSigles: string[] = [];
  private siglesLoaded = false;

  /** One entry per pattern code (its manuscript overrides are folded into it). */
  get patternList(): { code: string; overrides: number }[] {
    const byCode = new Map<string, number>();
    for (const r of this.patternRules) {
      byCode.set(r.pattern, (byCode.get(r.pattern) ?? 0) + (r.sigle ? 1 : 0));
    }
    const f = this.patternFilter.trim().toLowerCase();
    return Array.from(byCode, ([code, overrides]) => ({ code, overrides }))
      .filter(e => !f || e.code.toLowerCase().includes(f))
      .sort((x, y) => x.code.localeCompare(y.code));
  }

  get scopeRule(): MeiPatternRule | undefined {
    return this.patternRules.find(r => r.pattern === this.selectedPattern && (r.sigle || '') === this.scopeSigle);
  }

  get overrideSigles(): string[] {
    return this.patternRules.filter(r => r.pattern === this.selectedPattern && r.sigle).map(r => r.sigle!);
  }

  selectPattern(code: string) {
    this.selectedPattern = code;
    this.scopeSigle = '';
  }

  /** The common shapes that have no rule for all manuscripts yet. */
  get shapeTemplates(): ShapeTemplate[] {
    return SHAPE_TEMPLATES.filter(s => !this.patternRules.some(r => r.pattern === s.pattern && !r.sigle));
  }

  /** One click: the shape gets its rule (`@type` on the neume) and is selected, ready for more attributes. */
  addShapeTemplate(shape: ShapeTemplate) {
    if (this.shapeTemplates.includes(shape)) {
      this.patternRules.push(normalizePatternRule(patternRuleFromShape(shape, uuidv4())));
      this.emitChange(true);
    }
    this.patternFilter = '';
    this.selectPattern(shape.pattern);
  }

  addPatternRule() {
    const code = patternBaseCode(this.newPatternCode);
    if (!code || patternNoteCount(code) === 0) {
      this.statusLine.warning('Enter a pattern code such as [*ud] or *uu.');
      return;
    }
    if (!this.patternRules.some(r => r.pattern === code && !r.sigle)) {
      this.patternRules.push(normalizePatternRule({ id: uuidv4(), pattern: code, enabled: true, nc: [] }));
      this.emitChange(true);
    }
    this.newPatternCode = '';
    this.patternFilter = '';
    this.selectPattern(code);
  }

  removePattern(code: string) {
    if (!confirm(`Delete the rules for ${code}, including all manuscript overrides?`)) return;
    const p = this.activeProfile!;
    p.patternRules = this.patternRules.filter(r => r.pattern !== code);
    this.selectedPattern = null;
    this.emitChange(true);
  }

  ensureSiglesLoaded() {
    if (this.siglesLoaded) return;
    this.siglesLoaded = true;
    this.api.listSources(this.token || '').subscribe({
      next: res => {
        if (res.kind === 'SourcesRetrieved') {
          this.knownSigles = res.sources.map(s => s.quellensigle).filter(Boolean).sort();
        }
      },
      error: () => { this.siglesLoaded = false; }
    });
  }

  /** Starts a manuscript-specific rule as a copy of the all-manuscripts rule. */
  addOverride() {
    const sigle = this.newOverrideSigle.trim();
    if (!sigle || !this.selectedPattern) return;
    if (!this.patternRules.some(r => r.pattern === this.selectedPattern && r.sigle === sigle)) {
      const base = this.patternRules.find(r => r.pattern === this.selectedPattern && !r.sigle);
      this.patternRules.push(normalizePatternRule({
        id: uuidv4(), pattern: this.selectedPattern, sigle, enabled: true,
        nc: JSON.parse(JSON.stringify(base?.nc ?? [])),
        neume: base?.neume ? { ...base.neume } : undefined
      }));
      this.emitChange(true);
    }
    this.scopeSigle = sigle;
    this.newOverrideSigle = '';
  }

  removeOverride(sigle: string) {
    const p = this.activeProfile!;
    p.patternRules = this.patternRules.filter(r => !(r.pattern === this.selectedPattern && r.sigle === sigle));
    if (this.scopeSigle === sigle) this.scopeSigle = '';
    this.emitChange(true);
  }

  addRuleAttr(attrs: Record<string, string>, name: string) {
    if (!name.trim() || name === 'pname' || name === 'oct') return;
    if (!(name in attrs)) attrs[name] = '';
    this.emitChange();
  }

  removeRuleAttr(attrs: Record<string, string>, name: string) {
    delete attrs[name];
    this.emitChange();
  }

  ruleAttrNames(attrs: Record<string, string>): string[] {
    return Object.keys(attrs || {});
  }

  /** Copy the first nc's attributes to all other notes of the rule ("↓ all"). */
  copyFirstToAll(rule: MeiPatternRule) {
    rule.nc = rule.nc.map(() => ({ ...(rule.nc[0] || {}) }));
    this.emitChange();
  }

  /** Neume Viewer interchange: { [code]: { mei: [ncAttrs] } }; manuscript-specific rules are not part of that format. */
  exportPatternRules() {
    const out: Record<string, { mei: Record<string, string>[] }> = {};
    for (const r of this.patternRules.filter(r => !r.sigle && r.enabled)) out[r.pattern] = { mei: r.nc };
    const blob = new Blob([JSON.stringify({ patterns: out }, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'pattern-mei.json');
  }

  async importPatternRules(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const patterns = data.patterns ?? data;
      let n = 0;
      for (const [code, entry] of Object.entries<any>(patterns)) {
        if (!Array.isArray(entry?.mei)) continue;
        const base = patternBaseCode(code);
        const rule = normalizePatternRule({ id: uuidv4(), pattern: base, enabled: true, nc: entry.mei });
        const existing = this.patternRules.find(r => r.pattern === base && !r.sigle);
        if (existing) existing.nc = rule.nc; else this.patternRules.push(rule);
        n++;
      }
      this.emitChange(true);
      this.statusLine.success(`${n} pattern rule(s) imported.`);
    } catch {
      this.statusLine.error('Not a valid pattern library JSON.');
    }
    (event.target as HTMLInputElement).value = '';
  }

  get activeRule(): MeiEntityRule | undefined {
    if (!this.activeProfile || this.isPseudoNode) return undefined;
    return this.activeProfile.entities[this.selectedNodeId as MeiEntityKey];
  }

  // --- Live Preview & Validation ---

  private formatXml(node: Node, indentStr: string = '  ', currentIndent: string = ''): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.nodeValue || '').trim();
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    let result = currentIndent + `<${node.nodeName}`;
    const el = node as Element;
    
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      result += ` ${attr.name}="${attr.value}"`;
    }

    if (node.childNodes.length === 0) {
      return result + '/>';
    }

    let hasElementChildren = false;
    let childrenContent = '';

    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        hasElementChildren = true;
        childrenContent += '\n' + this.formatXml(child, indentStr, currentIndent + indentStr);
      } else if (child.nodeType === Node.TEXT_NODE) {
        childrenContent += (child.nodeValue || '').trim();
      }
    }

    if (hasElementChildren) {
      result += `>${childrenContent}\n${currentIndent}</${node.nodeName}>`;
    } else {
      result += `>${childrenContent}</${node.nodeName}>`;
    }

    return result;
  }

  updatePreview() {
    this.validationErrors = [];
    if (!this.activeProfile) return;

    // 1. Model Validation
    this.validationErrors.push(...validateMeiProfile(this.activeProfile));
    // The structure of the body (tab Levels): names the export cannot write, invalid MEI, what the import does not read back.
    this.validationErrors.push(...bodyStructureIssues(
      this.activeProfile, this.schemas.forProfile(this.activeProfile.schemaId, this.activeProfile.schemaExtensions)
    ).map(i => ({ entity: 'levels', message: `${i.level}: ${i.kind === 'mei' ? 'not valid MEI: ' : i.kind === 'import' ? 'import: ' : ''}${i.message}`, isError: i.kind === 'error' })));
    this.validationErrors.push(...checkAnnotations(
      this.previewRoot, this.activeProfile, this.schemas.forProfile(this.activeProfile.schemaId, this.activeProfile.schemaExtensions)
    ).map(i => ({ entity: i.element, message: `${i.where}: ${i.message}`, isError: i.level === 'error' })));

    // Guard very large documents so the debounced render stays snappy.
    let root = this.previewRoot;
    this.previewTruncated = false;
    if (this.countSyllables(root) > PREVIEW_SYLLABLE_LIMIT) {
      root = this.truncateRoot(root, PREVIEW_MAX_ZEILEN);
      this.previewTruncated = true;
    }

    // 2. Execution Validation
    let rawXml = '';
    try {
      rawXml = emitMei(root, this.activeProfile, this.previewMeta);
    } catch (e: any) {
      this.validationErrors.push({ message: `Emitter crashed: ${e.message}`, isError: true });
      this.previewXml = '<!-- Output suppressed due to emitter crash -->';
      return;
    }

    // 3. XML Parser Validation
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawXml, 'application/xml');
    const parserError = doc.querySelector('parsererror');
    if (parserError) {
      this.validationErrors.push({ message: 'Generated MEI contains invalid XML structure.', isError: true });
      this.previewXml = '<!-- Output suppressed due to malformed XML structure -->\n\n' + rawXml;
      return;
    }

    // Success -> format and display
    this.previewXml = this.formatXml(doc.documentElement);
  }

  copyXml() {
    if (this.previewXml) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(this.previewXml).then(() => {
          this.statusLine.success('XML copied to clipboard!');
        }).catch(() => {
          this.statusLine.error('Failed to copy XML.');
        });
      } else {
        this.statusLine.error('Clipboard API not supported on this origin (requires HTTPS or secure context).');
      }
    }
  }

  // --- Rule Editor Helpers ---

  addWrapper(value: string) {
    const val = value.trim();
    if (!val) return;
    
    if (this.selectedNodeId === 'skeleton' && this.activeProfile) {
      this.activeProfile.skeleton.push(val);
      this.emitChange();
    } else if (this.activeRule) {
      this.activeRule.wrappers.push(val);
      this.emitChange();
    }
  }

  removeWrapper(index: number) {
    if (this.selectedNodeId === 'skeleton' && this.activeProfile) {
      this.activeProfile.skeleton.splice(index, 1);
      this.emitChange();
    } else if (this.activeRule) {
      this.activeRule.wrappers.splice(index, 1);
      this.emitChange();
    }
  }

  moveWrapper(index: number, direction: -1 | 1) {
    const arr = this.selectedNodeId === 'skeleton' && this.activeProfile 
      ? this.activeProfile.skeleton 
      : this.activeRule?.wrappers;
      
    if (arr && index >= 0 && index < arr.length && index + direction >= 0 && index + direction < arr.length) {
      const temp = arr[index];
      arr[index] = arr[index + direction];
      arr[index + direction] = temp;
      this.emitChange();
    }
  }

  addAttribute() {
    if (this.activeRule) {
      this.activeRule.attributes.push({ name: '', source: 'static', value: '' });
      this.emitChange();
    }
  }

  removeAttribute(index: number) {
    if (this.activeRule) {
      this.activeRule.attributes.splice(index, 1);
      this.emitChange();
    }
  }

  // --- Profile Actions ---

  /** The presets the *Manage* menu offers (see MEI_PRESETS in the shared code). */
  readonly presets = MEI_PRESETS;

  onNewProfileFromPreset(presetId: string) {
    const preset = MEI_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const name = window.prompt('Enter name for the new profile:', preset.name);
    if (!name || name.trim().length === 0) return;
    const newProfile = preset.build();
    delete newProfile.presetId;              // a copy of a person, not the built-in profile
    newProfile.id = uuidv4();
    newProfile.name = name.trim();
    this.settings.meiProfiles = this.settings.meiProfiles || [];
    this.settings.meiProfiles.push(newProfile);
    this.settings.activeMeiProfileId = newProfile.id;
    this.emitChange(true);
    this.statusLine.success(`Profile "${newProfile.name}" created from the preset "${preset.name}".`);
  }

  /** Names of the voices from one text field: separated by `;`. */
  setVoiceLabels(text: string) {
    const labels = text.split(';').map(t => t.trim());
    while (labels.length > 0 && labels[labels.length - 1] === '') labels.pop();
    this.activeProfile!.voiceLabels = labels.length > 0 ? labels : undefined;
    this.emitChange();
  }

  onNewProfile() {
    const name = window.prompt('Enter name for the new profile:');
    if (name && name.trim().length > 0) {
      const newProfile = defaultMeiProfile();
      newProfile.id = uuidv4();
      newProfile.name = name.trim();
      
      this.settings.meiProfiles = this.settings.meiProfiles || [];
      this.settings.meiProfiles.push(newProfile);
      this.settings.activeMeiProfileId = newProfile.id;
      this.emitChange(true);
      this.statusLine.success(`Profile "${newProfile.name}" created.`);
    }
  }

  onDuplicateProfile() {
    if (!this.activeProfile) return;
    
    const name = window.prompt('Enter name for the duplicated profile:', `${this.activeProfile.name} (Copy)`);
    if (name && name.trim().length > 0) {
      // Deep copy the active profile
      const duplicatedProfile: MeiMappingProfileV2 = JSON.parse(JSON.stringify(this.activeProfile));
      duplicatedProfile.id = uuidv4();
      delete duplicatedProfile.presetId;     // a copy is the person's own profile, not the built-in one
      duplicatedProfile.name = name.trim();
      
      this.settings.meiProfiles?.push(duplicatedProfile);
      this.settings.activeMeiProfileId = duplicatedProfile.id;
      this.emitChange(true);
      this.statusLine.success(`Profile duplicated as "${duplicatedProfile.name}".`);
    }
  }

  onRenameProfile() {
    if (!this.activeProfile) return;
    
    const name = window.prompt('Rename profile:', this.activeProfile.name);
    if (name && name.trim().length > 0 && name !== this.activeProfile.name) {
      this.activeProfile.name = name.trim();
      this.emitChange(true);
    }
  }

  onDeleteProfile() {
    if (!this.activeProfile || !this.settings.meiProfiles) return;
    
    if (window.confirm(`Are you sure you want to delete the profile "${this.activeProfile.name}"?`)) {
      const idx = this.settings.meiProfiles.findIndex(p => p.id === this.settings.activeMeiProfileId);
      if (idx !== -1) {
        const [removed] = this.settings.meiProfiles.splice(idx, 1);
        // A built-in profile that is deleted stays deleted: remember it, or the next start would add it again.
        if (removed.presetId) this.settings.removedMeiPresets = [...(this.settings.removedMeiPresets ?? []), removed.presetId];
        
        if (this.settings.meiProfiles.length === 0) {
          // Recreate default
          const def = defaultMeiProfile();
          this.settings.meiProfiles.push(def);
          this.settings.activeMeiProfileId = def.id;
        } else {
          // Switch to first available
          this.settings.activeMeiProfileId = this.settings.meiProfiles[0].id;
        }
        this.emitChange(true);
        this.statusLine.success('Profile deleted.');
      }
    }
  }

  onResetProfile() {
    if (!this.activeProfile) return;
    
    if (window.confirm(`Are you sure you want to reset "${this.activeProfile.name}" to defaults? This cannot be undone.`)) {
      const def = defaultMeiProfile();
      this.activeProfile.entities = JSON.parse(JSON.stringify(def.entities));
      this.activeProfile.skeleton = JSON.parse(JSON.stringify(def.skeleton));
      this.activeProfile.emitHeader = def.emitHeader;
      this.activeProfile.inlineInterventions = def.inlineInterventions;
      this.activeProfile.structure = def.structure;
      for (const k of ['schemaConformant', 'syllableTypes', 'staff', 'lineBreaks', 'voices', 'adiastematic', 'accidentals', 'notation'] as const) delete this.activeProfile[k];
      this.emitChange(true);
      this.statusLine.success('Profile reset to defaults.');
    }
  }

  onExportProfile() {
    if (!this.activeProfile) return;
    
    const blob = new Blob([JSON.stringify(this.activeProfile, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `mei-profile-${this.activeProfile.name.replace(/\s+/g, '-').toLowerCase()}.json`);
  }

  onImportProfile(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    
    const file = input.files[0];
    const reader = new FileReader();
    
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = JSON.parse(content);
        
        if (parsed.version !== 2 || !parsed.entities || !parsed.skeleton) {
          throw new Error("Invalid profile format: Missing 'version: 2', 'entities', or 'skeleton'.");
        }
        
        // Every entity rule of the profile model (MeiEntityKey). Until 2026-11-05 this list named keys the model does not have
        // (liquescentElement, sb, paratextContainer, commentTree), so every exported profile was refused.
        const requiredEntities: MeiEntityKey[] = ['formteil', 'zeile', 'paratext', 'syllable', 'syllableText', 'neume', 'note', 'clef', 'oriscus', 'quilisma', 'strophicus', 'liquescent'];
        for (const req of requiredEntities) {
          if (!parsed.entities[req]) {
            throw new Error(`Invalid profile format: Missing entity configuration for "${req}".`);
          }
        }
        
        // A profile file written before 2026-11-05 has `notation` instead of `structure`; the upgrade writes the structure it means.
        const newProfile: MeiMappingProfileV2 = upgradeMeiProfile(parsed);
        newProfile.id = uuidv4();
        delete newProfile.presetId;
        
        const promptName = window.prompt("Enter name for the imported profile:", newProfile.name || "Imported Profile");
        if (promptName && promptName.trim().length > 0) {
          newProfile.name = promptName.trim();
        } else {
          input.value = ''; 
          return;
        }

        this.settings.meiProfiles = this.settings.meiProfiles || [];
        this.settings.meiProfiles.push(newProfile);
        this.settings.activeMeiProfileId = newProfile.id;
        
        this.emitChange(true);
        this.statusLine.success(`Profile imported as "${newProfile.name}".`);
      } catch (err: any) {
        this.statusLine.error(err.message || 'Error parsing imported profile file.');
      }
      
      input.value = '';
    };
    
    reader.readAsText(file);
  }
}
