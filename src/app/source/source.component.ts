import { importFormatOptions, importMei, importRequestOf } from '../mei/mei-import';
import { documentIdFromFileName, newImportedDocument } from '../mei/mei-import-document';
import type { MeiImportResult } from '../mei/mei-import';
import { PdfDialogLauncher } from '../pdf-export-dialog.component';
import { ChangeDetectorRef, Component, OnInit, ViewChild, TemplateRef } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { UserService, User } from '../user.service';
import { APIService, Source, Document } from '../api.service'
import { VolpianoService } from '../volpiano.service';
import { StatusLineService } from '../status-line.service';
import { assertNever, compareNatural } from '../../utils';
import { Subscription, combineLatest, finalize, firstValueFrom } from 'rxjs';
import { AnalyzedPattern } from '../transcription-analyzer.service';
import { analyzeDocument, extractDocumentFolios } from '@monodi/core/document';
import { ProjectSettings } from '../api.service';
import { defaultSetup, NotationSetup, readSetup } from '../notation-set';
import { buildIndex, indexDocument, TNeume, TranscriptionIndex } from '../notation-links';
import { NotationView } from '../notationsdokumentation/notation-docs-view/notation-docs-view.component';
import { NavigationService } from '../notationsdokumentation/navigation.service';
import { PageTitleService } from '../page-title.service';
import { Header, BatchField } from '../smart-table/smart-table.component';
import { NotesStore } from '../notes-store';
import { ContainerKind, RootContainer } from '../types/model';
import { sourceDescription, setSourceDescription } from '../source-description';
import { safeStorage } from '../safe-storage';
import { HasChanges } from '../ConfirmDeactivateGuard';
import { MetadataGridComponent } from '../metadata-grid/metadata-grid.component';

/** A document's notes with what the notation analysis needs to know about it. */
interface NotationInput {
  root: RootContainer;
  id: string;
  quelle_id: string;
  /** `dokumenten_id`: Neume Viewer references name a document by it. */
  label: string;
  foliostart?: string;
  zeilenstart?: string;
}

export interface DocColDef {
  key: keyof Document | string;
  label: string;
  visible: boolean;
}

const DEFAULT_DOC_COLS: DocColDef[] = [
  { key: 'dokumenten_id',          label: 'Document ID',           visible: true  },
  { key: 'textinitium',            label: 'Text Initium',          visible: true  },
  { key: 'gattung1',               label: 'Genre 1',               visible: true  },
  { key: 'gattung2',               label: 'Genre 2',               visible: true  },
  { key: 'festtag',                label: 'Feast Day',             visible: false },
  { key: 'feier',                  label: 'Celebration',           visible: false },
  { key: 'foliostart',             label: 'Folio Start',           visible: false },
  { key: 'zeilenstart',            label: 'Line Start',            visible: false },
  { key: 'druckausgabe',           label: 'Print Edition',         visible: false },
  { key: 'bibliographischerverweis', label: 'Bibliographic Ref.',  visible: false },
  { key: 'editionsstatus',         label: 'Edition Status',        visible: false },
  { key: 'kommentar',              label: 'Comment',               visible: false },
];

const DOC_COLS_KEY = 'monodi_doc_cols';

@Component({
    selector: 'app-source',
    templateUrl: './source.component.html',
    styleUrls: ['./source.component.css'],
    standalone: false
})
export class SourceComponent implements OnInit, HasChanges {
  /** Documents tab: the list, or the sheet (this source's documents edited like a spreadsheet). Kept in this browser. */
  docView: 'list' | 'sheet' = safeStorage.get('monodi_source_docs_view') === 'sheet' ? 'sheet' : 'list';
  @ViewChild(MetadataGridComponent) private grid?: MetadataGridComponent;
  setDocView(v: 'list' | 'sheet'): void { this.docView = v; safeStorage.set('monodi_source_docs_view', v); }
  /** Leaving with unsaved edits in the sheet asks first (router guard). */
  hasChanges(): boolean { return this.grid?.hasChanges() ?? false; }

  subs: Subscription[] = [];
  source: Source | undefined = undefined;
  documents: Document[] = [];
  user: User | null = null;
  settings: ProjectSettings | null = null;
  /** The workspace's standard set of the notation documentation (a field: the view must not get a new object on every pass). */
  notationSetup: NotationSetup = defaultSetup();
  isSaving = false;

  // Volpiano import
  @ViewChild('meiImport', { static: false }) meiImportModal!: TemplateRef<any>;
  /** A value of `importFormatOptions`: `auto`, `neume`, `premensural` or `profile:<id>` (an export profile of the project). */
  meiImportFormat = 'auto';
  get meiImportFormats(): { value: string; label: string }[] { return importFormatOptions(this.settings?.meiProfiles); }
  meiImportDocId = '';
  meiImportError = '';
  meiImportResult?: MeiImportResult;
  private meiImportText = '';
  @ViewChild('volpianoImport', { static: false }) volpianoImportModal!: TemplateRef<any>;
  volpianoImportText = '';
  volpianoImportAlignedText = '';
  volpianoImportDocId = '';
  volpianoImportWarnings: string[] = [];

  // Tab state
  activeTab: 'documents' | 'notation' | 'description' = 'documents';
  /** The notation documentation's view, or the scan editor. */
  activeNotationTab: NotationView | 'annotate' = 'table';

  // Notation analysis
  allPatterns: AnalyzedPattern[] = [];
  /** Unique pattern IDs across all analysed documents, for the scan editor (a field: an input must not get a new array on every pass). */
  documentPatternIds: string[] = [];
  /** The transcription's neumes, placed as the Neumen-Editor places them, for the notation documentation; null until read. */
  transcriptionIndex: TranscriptionIndex | null = null;
  /** The documents whose neumes are in the index. */
  notationDocuments: Document[] = [];
  sourceFolios: string[] = [];
  isLoadingNotation = false;
  notationLoaded = false;

  showDocColPicker = false;
  showMetadataPanel = false;
  showSigleDialog = false;
  /** New source: the optional metadata fields stay folded away until asked for. */
  showMoreMeta = false;
  documentsLoaded = false;
  iiifGalleryPattern = '';
  docCols: DocColDef[] = [];

  get visibleDocCols(): DocColDef[] {
    return this.docCols.filter(c => c.visible);
  }

  loadDocCols() {
    try {
      const saved = safeStorage.get(DOC_COLS_KEY);
      if (saved) {
        const parsed: DocColDef[] = JSON.parse(saved);
        this.docCols = DEFAULT_DOC_COLS.map(def => {
          const match = parsed.find(p => p.key === def.key);
          return match ? { ...def, visible: match.visible } : def;
        });
      } else {
        this.docCols = DEFAULT_DOC_COLS.map(c => ({ ...c }));
      }
    } catch {
      this.docCols = DEFAULT_DOC_COLS.map(c => ({ ...c }));
    }
    this.updateDocHeaders();
  }

  saveDocCols() {
    safeStorage.setJson(DOC_COLS_KEY, this.docCols);
    this.updateDocHeaders();
  }

  constructor(
    private api: APIService,
    private router: Router,
    private userService: UserService,
    private route: ActivatedRoute,
    private statusLine: StatusLineService,
    private location: Location,
    private cdr: ChangeDetectorRef,
    private modalService: NgbModal,
    private volpiano: VolpianoService,
    private pageTitle: PageTitleService,
    private pdfDialog: PdfDialogLauncher,
    private navigation: NavigationService) {
    this.loadDocCols();
  }

  /** All documents of this manuscript as one PDF: contents table, every document on its own pages, collected apparatus. */
  printManuscript() {
    if (!this.documents.length) return;
    const docs = [...this.documents].sort((a, b) => compareNatural(a.dokumenten_id, b.dokumenten_id));
    const title = [this.source?.quellensigle, this.source?.bibliothekssignatur].filter(Boolean).join(' · ') || 'Manuscript';
    this.pdfDialog.open({ docs, title });
  }

  /** The documents selected in the table, as one PDF. */
  printDocuments(selected: Document[]) {
    if (!selected.length) return;
    const docs = [...selected].sort((a, b) => compareNatural(a.dokumenten_id, b.dokumenten_id));
    this.pdfDialog.open({ docs, title: this.source?.quellensigle || '' });
  }

  ngOnInit() {
    // Restore panel state from the URL so a reload keeps you on the same tab.
    const q = this.route.snapshot.queryParamMap;
    const tab = q.get('tab');
    if (tab === 'documents' || tab === 'notation' || tab === 'description') this.activeTab = tab;
    const ntab = q.get('ntab');
    if (ntab === 'table' || ntab === 'lines' || ntab === 'tree' || ntab === 'data' || ntab === 'annotate') this.activeNotationTab = ntab;
    // addresses of the earlier sub-tabs
    else if (ntab === 'select' || ntab === 'docs') this.activeNotationTab = 'table';
    else if (ntab === 'view') this.activeNotationTab = 'lines';

    this.subs.push(combineLatest([this.userService.user, this.route.paramMap]).subscribe(([user, params]) => {
      this.user = user;
      if (this.user) {
        this.api.getSettings(this.user.token).subscribe(res => {
          if (res.kind === 'SettingsRetrieved') {
            this.settings = res.settings;
            this.notationSetup = readSetup(res.settings);
            this.cdr.markForCheck();
          }
        });
      }
      const id = params.get("id");
      if (id !== null) {
        this.retrieveForId(id);
      } else {
        this.pageTitle.set('New Source');
        this.showMetadataPanel = true;
        this.source = {
          id: undefined,
          quellensigle: "",
          herkunftsregion: "",
          herkunftsort: "",
          herkunftsinstitution: "",
          ordenstradition: "",
          quellentyp: "",
          bibliotheksort: "",
          bibliothek: "",
          bibliothekssignatur: "",
          kommentar: "",
          datierung: "",
          custom: {}
        };
        this.cdr.markForCheck();
      }

    }));
  }

  /** The siglum was renamed, or this source merged into another: show the source that stays. */
  sigleChanged(keepId: string): void {
    this.showSigleDialog = false;
    if (this.source?.id === keepId) this.retrieveForId(keepId);
    else this.router.navigate(['/source', keepId]);
  }

  /** Reads this source's documents again (the sheet changed them; the list shows the new values at once). */
  reloadDocuments(): void {
    const id = this.source?.id;
    if (!this.user || !id) return;
    this.api.listDocuments(this.user.token).subscribe(res => {
      if (res.kind !== 'DocumentsRetrieved') return;
      this.documents = res.documents.filter(d => d.quelle_id === id);
      this.cdr.markForCheck();
    });
  }

  retrieveForId(id: string): void {
    if (this.user) {
      this.api.getSource(this.user.token, id).subscribe(res => {
        switch (res.kind) {
          case 'LoginRequired': this.userService.logout(); break;
          case 'SourceNotFound':
            this.source = undefined;
            this.cdr.markForCheck();
            break;
          case 'SourceRetrieved':
            this.source = res.source;
            if (!this.source.custom) this.source.custom = {};
            this.pageTitle.set(
              this.source.quellensigle || this.source.bibliothekssignatur || 'Source',
              this.source.herkunftsinstitution || undefined
            );
            this.notationLoaded = false;
            this.allPatterns = [];
            this.documentPatternIds = [];
            this.transcriptionIndex = null;
            this.notationDocuments = [];
            this.sourceFolios = [];
            // Reload landed directly on the notation tab (?tab=notation): load it now.
            if (this.activeTab === 'notation' && this.source?.id) {
              this.loadNotation();
            }
            this.cdr.markForCheck();
            break;
          case 'InsufficientPermissions': this.userService.logout(); break;
          default: assertNever(res);
        }
      });

      this.api.listDocuments(this.user.token).subscribe(res => {
        switch (res.kind) {
          case 'LoginRequired': this.userService.logout(); break;
          case 'DocumentsRetrieved':
            this.documents = res.documents.filter(d => d.quelle_id === id);
            this.documentsLoaded = true;
            this.cdr.markForCheck();
            break;
          default: assertNever(res);
        }
      });
    }
  }

  /** The source's description (Markdown), kept in `custom.description`. */
  get description(): string { return sourceDescription(this.source); }
  set description(text: string) { if (this.source) setSourceDescription(this.source, text); }

  save(): void {
    if (this.source) {
      if (this.source.id) {
        this.update();
      } else {
        this.create();
      }
    }
  }

  private saveAgain = false;

  /** Saves a value that a button set. A save that is running would ignore the request, so it is repeated afterwards. */
  saveStructured(): void {
    if (this.isSaving) this.saveAgain = true;
    else this.save();
  }

  private saveDone(): void {
    this.isSaving = false;
    if (!this.saveAgain) return;
    this.saveAgain = false;
    this.save();
  }

  create(): void {
    if (this.user && this.source && !this.isSaving) {
      this.isSaving = true;
      this.api.createSource(this.user.token, this.source).pipe(
        finalize(() => this.saveDone())
      ).subscribe({
        next: res => {
          switch (res.kind) {
            case 'LoginRequired': this.userService.logout(); break;
            case 'SourceCreated': 
              this.statusLine.success("Saved successfully.");
              if (this.source) this.source.id = res.id;
              this.location.replaceState('/source/' + res.id);
              break;
            default: assertNever(res);
          }
        },
        error: e => this.saveFailed(e),
      });
    }
  }

  update(): void {
    if (this.user && this.source && this.source.id && !this.isSaving) {
      this.isSaving = true;
      this.api.updateSource(this.user.token, this.source).pipe(
        finalize(() => this.saveDone())
      ).subscribe({
        next: res => {
          switch (res.kind) {
            case 'LoginRequired': this.userService.logout(); break;
            case 'Ok':
              // Removed toast to prevent spamming on autosave
              if (this.source && this.source.quellensigle) {
                  }
              break;
            case 'SourceNotFound': this.statusLine.error("It looks like this source was deleted in the meantime."); break;
            default: assertNever(res);
          }
        },
        error: e => this.saveFailed(e),
      });
    }
  }

  private lastSaveErrorToast = 0;

  /**
   * A failed save (the storage is full, say) must not leave `isSaving` set: every later save is ignored while it
   * is, so the person would keep editing a source that is no longer being saved. `finalize` above clears it;
   * this tells them, at most once in a while since autosave retries on every edit.
   */
  private saveFailed(error: unknown): void {
    console.error('Saving the source failed', error);
    if (Date.now() - this.lastSaveErrorToast < 10_000) return;
    this.lastSaveErrorToast = Date.now();
    this.statusLine.error('The source could not be saved: ' + (error instanceof Error ? error.message : String(error)), 'Save failed');
  }

  deleteDocument(d: Document): void {
    if (confirm(`Delete document ${d.dokumenten_id}?`)) {
      if (this.user) {
        this.api.removeDocument(this.user.token, d.id).subscribe(res => {
          if (res.kind === 'Ok') {
            this.statusLine.success("Document deleted.");
            if (this.source?.id) {
              this.retrieveForId(this.source.id);
            }
          }
        });
      }
    }
  }

  openMeiImport(): void {
    this.meiImportFormat = 'auto';
    this.meiImportDocId = '';
    this.meiImportError = '';
    this.meiImportResult = undefined;
    this.meiImportText = '';
    this.modalService.open(this.meiImportModal, { size: 'lg' });
  }

  onMeiFilePicked(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (!this.meiImportDocId) this.meiImportDocId = documentIdFromFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      this.meiImportText = String(reader.result ?? '');
      this.previewMeiImport();
      this.cdr.markForCheck();
    };
    reader.readAsText(file);
  }

  /** Reads the chosen file with the chosen format; shows what was found or why it cannot be read. */
  previewMeiImport(): void {
    this.meiImportError = '';
    this.meiImportResult = undefined;
    if (!this.meiImportText) return;
    try {
      this.meiImportResult = importMei(this.meiImportText, importRequestOf(this.meiImportFormat, this.settings?.meiProfiles));
    } catch (e) {
      this.meiImportError = e instanceof Error ? e.message : String(e);
    }
  }

  doMeiImport(): void {
    const result = this.meiImportResult;
    if (!this.user || !this.source || !this.source.id || !result) return;
    const doc = newImportedDocument(this.source.id, this.meiImportDocId.trim() || result.title);
    this.api.createDocument(this.user.token, { document: doc, notes: result.root }).subscribe(res => {
      switch (res.kind) {
        case 'LoginRequired': this.userService.logout(); break;
        case 'DocumentCreated':
          if (result.warnings.length > 0) this.statusLine.warning(result.warnings.slice(0, 5).join('; '), 'MEI import warnings');
          this.statusLine.success('Document created from MEI.');
          this.modalService.dismissAll();
          this.router.navigate(['/document', this.source!.id, res.id]);
          break;
        default: assertNever(res);
      }
    });
  }

  openVolpianoImport(): void {
    this.volpianoImportText = '';
    this.volpianoImportAlignedText = '';
    this.volpianoImportDocId = '';
    this.volpianoImportWarnings = [];
    this.modalService.open(this.volpianoImportModal, { size: 'lg' });
  }

  /** Create a new document under this source from a pasted Volpiano string. */
  doVolpianoImport(): void {
    if (!this.user || !this.source || !this.source.id) return;
    const raw = this.volpianoImportText.trim();
    if (!raw) {
      this.statusLine.error('Please paste a Volpiano string.');
      return;
    }

    let result;
    try {
      result = this.volpiano.import(raw, this.volpianoImportAlignedText.trim() || undefined);
    } catch (e) {
      this.statusLine.error('Could not read Volpiano: ' + e);
      return;
    }
    this.volpianoImportWarnings = result.warnings;

    const doc: Document = {
      id: '',
      quelle_id: this.source.id,
      dokumenten_id: this.volpianoImportDocId.trim(),
      gattung1: '',
      gattung2: '',
      festtag: '',
      feier: '',
      textinitium: '',
      bibliographischerverweis: '',
      druckausgabe: '',
      zeilenstart: '',
      foliostart: '',
      kommentar: '',
      editionsstatus: '',
      custom: {},
    };

    this.api.createDocument(this.user.token, { document: doc, notes: result.root }).subscribe(res => {
      switch (res.kind) {
        case 'LoginRequired': this.userService.logout(); break;
        case 'DocumentCreated':
          if (result.warnings.length > 0) {
            this.statusLine.warning(result.warnings.slice(0, 5).join('; '), 'Volpiano import warnings');
          }
          this.statusLine.success('Document created from Volpiano.');
          this.modalService.dismissAll();
          this.router.navigate(['/document', this.source!.id, res.id]);
          break;
        default: assertNever(res);
      }
    });
  }

  addToSettings(category: keyof ProjectSettings, value: string | undefined) {
    if (!value || !value.trim() || !this.settings || !this.user) return;
    const val = value.trim();
    const arr = this.settings[category] as any;
    if (Array.isArray(arr) && !arr.includes(val)) {
      arr.push(val);
      this.api.updateSettings(this.user.token, this.settings).subscribe(() => {
        this.statusLine.success(`Added ${val} to ${category}`);
      });
    }
  }

  /** The scan editor, at this folio if one is given (from a line of the notation documentation). */
  annotateScans(folio: string) {
    if (!this.source?.id || !this.source.iiifManifestUrl) return;
    this.activeNotationTab = 'annotate';
    if (folio) this.navigation.openIiifViewerForFolio(this.source.id, folio);
    else this.syncTabUrl();
  }

  /** The print dialog for all documents, with the notation documentation ticked. */
  printNotation() {
    const docs = [...this.documents].sort((a, b) => compareNatural(a.dokumenten_id, b.dokumenten_id));
    const title = [this.source?.quellensigle, this.source?.bibliothekssignatur].filter(Boolean).join(' · ') || 'Manuscript';
    this.pdfDialog.open({ docs, title, startWith: { notationDocumentation: true } });
  }

  switchTab(tab: 'documents' | 'notation' | 'description') {
    this.activeTab = tab;
    this.syncTabUrl();
    // Eagerly load notation when switching to notation tab — patterns feed the annotator and viewer
    if (tab === 'notation' && !this.notationLoaded && this.source?.id) {
      this.loadNotation();
    }
  }

  setNotationTab(tab: NotationView | 'annotate') {
    this.activeNotationTab = tab;
    this.syncTabUrl();
  }

  /** Mirror the current panel state into the URL query string so the exact
   *  tab is linkable and survives a reload. */
  private syncTabUrl() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: this.activeTab, ntab: this.activeNotationTab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  loadNotation() {
    if (!this.user || !this.source?.id) return;
    this.isLoadingNotation = true;
    this.allPatterns = [];
    this.documentPatternIds = [];
    this.transcriptionIndex = null;
    this.sourceFolios = [];
    const sourceId = this.source.id;
    const token = this.user.token;

    this.api.listDocuments(token).subscribe({
      next: res => {
        const docs = res.kind === 'DocumentsRetrieved' ? res.documents.filter(d => d.quelle_id === sourceId) : [];
        this.notationDocuments = docs;
        if (docs.length === 0) {
          this.finishNotation(sourceId, []);
          return;
        }

        // In the order of the documents, not of whichever read finishes first.
        const loaded: (NotationInput | undefined)[] = new Array(docs.length);
        let remaining = docs.length;
        docs.forEach((doc, i) => {
          this.api.getDocumentNotes(token, doc.id).pipe(
            // Whether it worked or not: one unreadable document must not keep the spinner going for good.
            finalize(() => { if (--remaining === 0) this.finishNotation(sourceId, loaded.filter((d): d is NotationInput => !!d)); })
          ).subscribe({
            next: noteRes => {
              if (noteRes.kind === 'NotesRetrieved') {
                loaded[i] = { root: noteRes.data, id: doc.id, quelle_id: doc.quelle_id, label: doc.dokumenten_id, foliostart: doc.foliostart, zeilenstart: doc.zeilenstart };
              }
            },
            error: e => console.warn('Could not read the notes of document', doc.id, e),
          });
        });
      },
      error: e => {
        console.warn('Could not list the documents of source', sourceId, e);
        this.finishNotation(sourceId, []);
      },
    });
  }

  /** Analyses what was loaded, after the spinner has had a chance to paint. */
  private finishNotation(sourceId: string, docsData: NotationInput[]) {
    setTimeout(() => {
      if (this.source?.id !== sourceId) return;   // another source was opened meanwhile; its own load decides
      try {
        let patterns: AnalyzedPattern[] = [];
        const folios = new Set<string>();
        const sigle = this.source?.quellensigle ?? '';
        const neumes: TNeume[] = [];
        for (const d of docsData) {
          patterns = patterns.concat(analyzeDocument(d.root, d.quelle_id || 'Unknown', d.id || 'Unknown'));
          extractDocumentFolios(d.root, d.foliostart).forEach(f => folios.add(f));
          neumes.push(...indexDocument(d.root, { id: d.id, label: d.label, foliostart: d.foliostart, zeilenstart: d.zeilenstart, sigle }));
        }
        this.allPatterns = patterns;
        this.documentPatternIds = Array.from(new Set(patterns.map(p => p.patternId)));
        this.sourceFolios = Array.from(folios);
        this.transcriptionIndex = buildIndex(neumes);
      } catch (e) {
        console.error('Analysing the notation failed', e);
        this.statusLine.error('The notation of this source could not be analysed.');
      } finally {
        this.transcriptionIndex ??= buildIndex([]);   // read or not, the documentation stops waiting for it
        this.isLoadingNotation = false;
        this.notationLoaded = true;
        this.cdr.detectChanges();
      }
    }, 0);
  }

  addToSettingsCustom(category: string, value: string | undefined) {
    if (!value || !value.trim() || !this.settings || !this.user) return;
    const val = value.trim();
    if (!this.settings.customLists) this.settings.customLists = {};
    if (!this.settings.customLists[category]) this.settings.customLists[category] = [];
    if (!this.settings.customLists[category].includes(val)) {
      this.settings.customLists[category].push(val);
      this.api.updateSettings(this.user.token, this.settings).subscribe(() => {
        this.statusLine.success(`Added ${val} to ${category}`);
      });
    }
  }

  ngOnDestroy(): void {
    for (const s of this.subs) {
      s.unsubscribe();
    }
  }

  docHeaders: Header<Document>[] = [];

  /** A field, not a getter: it feeds an `@Input`, and a getter would hand the table a new array on every
   *  change-detection pass. */
  readonly docBatchFields: BatchField[] = [
    { key: 'textinitium', label: 'Text Initium' },
    { key: 'gattung1', label: 'Genre 1' },
    { key: 'gattung2', label: 'Genre 2' },
    { key: 'festtag', label: 'Feast Day' },
    { key: 'feier', label: 'Celebration' },
    { key: 'foliostart', label: 'Folio Start' },
    { key: 'zeilenstart', label: 'Line Start' },
    { key: 'druckausgabe', label: 'Print Edition' },
    { key: 'bibliographischerverweis', label: 'Bibliographic Ref.' },
    { key: 'editionsstatus', label: 'Edition Status' },
    { key: 'kommentar', label: 'Comment' },
  ];

  updateDocHeaders() {
    this.docHeaders = this.visibleDocCols.map(col => ({
      name: col.label,
      key: col.key as string,
      makeCell: (d: Document) => {
        const text = d[col.key as keyof Document] || '';
        if (col.key === 'gattung1' || col.key === 'gattung2') {
          return { kind: 'badge' as const, text: text.toString() };
        }
        return { kind: 'text' as const, text: text.toString() };
      }
    }));
  }

  onBatchDeleteDocuments(docs: Document[]): void {
    const ids = docs.map(d => d.id).filter((id): id is string => !!id);
    if (ids.length === 0 || !this.user) return;

    this.api.deleteDocuments(this.user.token, JSON.stringify(ids)).subscribe(res => {
      if (res.kind === 'UploadFinished') {
        this.statusLine.success(`${ids.length} document(s) successfully deleted.`);
        if (this.source?.id) {
          this.retrieveForId(this.source.id);
        }
      } else {
        this.statusLine.error('Error deleting documents.');
      }
    });
  }

  async onBatchEditDocuments(evt: { items: Document[]; key: string; value: string }): Promise<void> {
    if (!this.user || evt.items.length === 0) return;
    let count = 0;
    for (const doc of evt.items) {
      if (!doc.id) continue;
      (doc as any)[evt.key] = evt.value;
      try {
        const existingNotes = await NotesStore.get(doc.id);
        const notes: RootContainer = existingNotes || {
          kind: ContainerKind.RootContainer,
          uuid: doc.id,
          children: [],
          comments: [],
          documentType: 'Antiphon'
        };
        await firstValueFrom(this.api.updateDocument(this.user.token, { document: doc, notes }));
        count++;
      } catch (e) {
        console.warn('Failed to update document:', doc.id, e);
      }
    }
    this.statusLine.success(`Updated ${count} document(s).`);
    if (this.source?.id) {
      this.retrieveForId(this.source.id);
    }
  }

  goToDocument(d: Document) {
    this.router.navigate(['/document', d.quelle_id || this.source?.id, d.id]);
  }
}

