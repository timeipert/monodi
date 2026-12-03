import { Component, EventEmitter, OnDestroy, Output } from '@angular/core';
import * as localforage from 'localforage';
import type { Document, Source } from '../api.service';
import { APIService } from '../api.service';
import { StatusLineService } from '../status-line.service';
import { FileSystemService } from '../file-system.service';
import { NotesStore } from '../notes-store';
import { AnalysisStore } from '../analysis/analysis-store';
import { WORKSPACE_SCHEMA_VERSION } from '../schema';
import { buildWorkspaceExport, parseWorkspaceImport } from '../workspace-io';
import { restoreWorkspace } from '../workspace-restore';
import { renderChantSvg } from '../print/chant-svg';
import {
  DocChoice, DocGroup, DocVariant, MERGE_FROM_FIELD, MergeInput, MergePlan, MergeResult, MergeSummary, SourceGroup,
  applyMerge, groupTitle, planMerge, summarize,
} from './workspace-merge';

/** Label of the input that is read from the browser storage instead of a file. */
export const BROWSER_INPUT_LABEL = 'Workspace in this browser';

/** Rows of a list shown at once; "Show more" adds as many again. */
const PAGE = 100;

type Step = 'files' | 'review' | 'done';
type Filter = 'conflicts' | 'changed' | 'all';

interface Preview { state: 'loading' | 'ready' | 'error'; url?: string; message?: string }

/**
 * Dialog "Merge workspace backups" of the Import / Export page: several workspace backups (for example one per
 * participant of a seminar) become one workspace. Step 1 collects the files and names the original, step 2 shows what
 * changed where and lets a person choose for each conflict (with the notation of every version side by side), step 3
 * writes the merged workspace as a file or opens it in this browser. The comparison itself is `workspace-merge.ts`;
 * the explanation is `documentation/MERGE-WORKSPACES.md`.
 */
@Component({
  selector: 'app-workspace-merge',
  templateUrl: './workspace-merge.component.html',
  styleUrls: ['./workspace-merge.component.css'],
  standalone: false,
})
export class WorkspaceMergeComponent implements OnDestroy {
  @Output() closed = new EventEmitter<void>();

  step: Step = 'files';
  inputs: MergeInput[] = [];
  /** Index of the original (the workspace handed out before the work), or null. */
  baseIndex: number | null = null;
  loading = false;
  error = '';

  plan: MergePlan | null = null;
  summary: MergeSummary | null = null;
  filter: Filter = 'conflicts';
  shown: DocGroup[] = [];
  shownLimit = PAGE;
  sourceConflicts: SourceGroup[] = [];

  /** Groups whose notation is shown; previews by `<group key>|<variant index>`. */
  openPreviews = new Set<string>();
  private previews = new Map<string, Preview>();

  result: MergeResult | null = null;
  openedInBrowser = false;
  saving = false;
  fileName = `merged_workspace_${new Date().toISOString().split('T')[0]}.monodijson`;

  constructor(
    private api: APIService,
    private statusLine: StatusLineService,
    private fsService: FileSystemService,
  ) {}

  ngOnDestroy(): void {
    for (const p of this.previews.values()) if (p.url) URL.revokeObjectURL(p.url);
  }

  close(): void { this.closed.emit(); }

  // ── step 1: inputs ──────────────────────────────────────────────────────────

  async addFiles(event: Event): Promise<void> {
    const el = event.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    this.error = '';
    this.loading = true;
    try {
      for (const file of files) {
        try {
          const data = parseWorkspaceImport(JSON.parse(await file.text()));
          if (data.schemaVersion > WORKSPACE_SCHEMA_VERSION) {
            throw new Error(`schema version ${data.schemaVersion} is newer than this app reads (${WORKSPACE_SCHEMA_VERSION})`);
          }
          this.addInput({
            label: file.name.replace(/\.(monodijson|json)$/i, ''),
            sources: Array.isArray(data.sources) ? data.sources : [],
            documents: Array.isArray(data.documents) ? data.documents : [],
            notes: data.notesDict && typeof data.notesDict === 'object' ? data.notesDict : {},
            settings: data.settings ?? null,
            analyses: data.analyses,
          });
        } catch (e: any) {
          this.error += `${file.name}: ${e?.message || e}. `;
        }
      }
    } finally {
      this.loading = false;
    }
  }

  get hasBrowserInput(): boolean { return this.inputs.some((i) => i.label === BROWSER_INPUT_LABEL); }

  /** Adds the workspace stored in this browser as one more input (for example the original a teacher handed out). */
  async addBrowserWorkspace(): Promise<void> {
    if (this.hasBrowserInput) return;
    this.loading = true;
    try {
      this.addInput({
        label: BROWSER_INPUT_LABEL,
        sources: ((await localforage.getItem('monodi_sources')) as Source[]) ?? [],
        documents: ((await localforage.getItem('monodi_documents')) as Document[]) ?? [],
        notes: await NotesStore.getAll(),
        settings: await localforage.getItem('monodi_settings'),
        analyses: await AnalysisStore.exportAll(),
      });
    } catch (e: any) {
      this.error = 'The workspace in this browser could not be read: ' + (e?.message || e);
    } finally {
      this.loading = false;
    }
  }

  private addInput(input: MergeInput): void {
    // Two files with one name would be indistinguishable in the lists.
    const base = input.label || 'workspace';
    let label = base;
    for (let n = 2; this.inputs.some((i) => i.label === label); n++) label = `${base} (${n})`;
    this.inputs.push({ ...input, label });
  }

  removeInput(i: number): void {
    this.inputs.splice(i, 1);
    if (this.baseIndex === i) this.baseIndex = null;
    else if (this.baseIndex !== null && this.baseIndex > i) this.baseIndex--;
  }

  countDocs(i: MergeInput): number { return i.documents.length; }

  compare(): void {
    if (this.inputs.length < 2) return;
    this.plan = planMerge(this.inputs, this.baseIndex);
    this.summary = summarize(this.plan);
    this.sourceConflicts = this.plan.sources.filter((g) => g.status === 'conflict');
    this.filter = this.summary.conflicts > 0 ? 'conflicts' : this.summary.changed > 0 ? 'changed' : 'all';
    this.applyFilter();
    this.step = 'review';
  }

  // ── step 2: review ──────────────────────────────────────────────────────────

  setFilter(f: Filter): void { this.filter = f; this.applyFilter(); }

  private applyFilter(): void {
    const all = this.plan?.documents ?? [];
    this.shownLimit = PAGE;
    this.shown = this.filter === 'conflicts' ? all.filter((g) => g.status === 'conflict')
      : this.filter === 'changed' ? all.filter((g) => g.status === 'changed' || g.status === 'conflict')
      : all;
  }

  showMore(): void { this.shownLimit += PAGE; }

  title(g: DocGroup): string { return groupTitle(g); }

  siglumOf(g: DocGroup): string {
    return this.plan?.sources.find((s) => s.id === g.sourceId)?.siglum ?? '';
  }

  holders(v: { holders: number[] }): string {
    return v.holders.map((h) => this.inputs[h]?.label ?? '?').join(', ');
  }

  isBaseHolder(v: { holders: number[] }): boolean {
    return this.baseIndex !== null && v.holders.includes(this.baseIndex);
  }

  /** The variant that the merged workspace takes for a group without a conflict. */
  taken(g: DocGroup): DocVariant {
    return g.variants[typeof g.choice === 'number' ? g.choice : 0];
  }

  choose(g: DocGroup, c: DocChoice): void { g.choice = c; }

  /** Sets every conflict to its proposal, or to "keep all versions". */
  chooseAll(c: 'suggested' | 'all'): void {
    for (const g of this.plan?.documents ?? []) if (g.status === 'conflict') g.choice = c === 'all' ? 'all' : g.suggested;
  }

  get keepAllCount(): number {
    return (this.plan?.documents ?? []).filter((g) => g.status === 'conflict' && g.choice === 'all').length;
  }

  fieldList(v: DocVariant | { differingFields: string[] }): string {
    return v.differingFields.join(', ');
  }

  // notation previews

  togglePreview(g: DocGroup): void {
    if (this.openPreviews.has(g.key)) { this.openPreviews.delete(g.key); return; }
    this.openPreviews.add(g.key);
    g.variants.forEach((v, i) => this.renderPreview(g, v, i));
  }

  preview(g: DocGroup, i: number): Preview | undefined { return this.previews.get(g.key + '|' + i); }

  private async renderPreview(g: DocGroup, v: DocVariant, i: number): Promise<void> {
    const key = g.key + '|' + i;
    if (this.previews.has(key)) return;
    if (!v.notes) { this.previews.set(key, { state: 'error', message: 'No transcription.' }); return; }
    this.previews.set(key, { state: 'loading' });
    try {
      const plan = this.plan!;
      const sg = plan.sources.find((s) => s.id === g.sourceId);
      const source = sg ? sg.variants[sg.choice]?.source ?? null : null;
      const { svg } = await renderChantSvg(
        { document: v.document, cont: v.notes, source, sigle: sg?.siglum ?? '' },
        { settings: this.inputs[plan.settingsFrom]?.settings ?? null, apparatus: false },
      );
      // shown in an <img>: a picture cannot run scripts, whatever the files contain
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      this.previews.set(key, { state: 'ready', url });
    } catch (e: any) {
      this.previews.set(key, { state: 'error', message: 'The notation could not be drawn: ' + (e?.message || e) });
    }
  }

  // ── step 3: output ──────────────────────────────────────────────────────────

  private build(): MergeResult {
    this.result = applyMerge(this.plan!, this.inputs);
    return this.result;
  }

  private exportObject(r: MergeResult): any {
    return buildWorkspaceExport(r.sources, r.documents, r.notes, r.settings, 'none', false, r.analyses);
  }

  async download(): Promise<void> {
    if (!this.plan) return;
    this.saving = true;
    try {
      const r = this.build();
      const res = await this.fsService.saveFile(JSON.stringify(this.exportObject(r), null, 2), {
        suggestedName: this.fileName || 'merged_workspace.monodijson',
        types: [{ description: 'Monodi Workspace Export', accept: { 'application/json': ['.monodijson', '.json'] } }],
        fallbackMimeType: 'application/json;charset=utf-8',
      });
      if (res.saved) {
        this.statusLine.success(`Merged workspace saved: ${r.sources.length} sources, ${r.documents.length} documents.`);
        this.step = 'done';
      }
    } catch (e: any) {
      this.statusLine.error('Saving the merged workspace failed: ' + (e?.message || e));
    } finally {
      this.saving = false;
    }
  }

  async openHere(): Promise<void> {
    if (!this.plan) return;
    const ok = window.confirm(
      'The merged workspace replaces the workspace in this browser. Anything in this browser that is not part of the merge is lost.\n\n'
      + 'Save a backup of the browser workspace first (Import / Export → Workspace backup) if it may still be needed.\n\nReplace it now?');
    if (!ok) return;
    this.saving = true;
    try {
      const r = this.build();
      await restoreWorkspace(parseWorkspaceImport(this.exportObject(r)));
      this.api.invalidateCache();
      this.openedInBrowser = true;
      this.statusLine.success(`Merged workspace opened: ${r.sources.length} sources, ${r.documents.length} documents.`);
      this.step = 'done';
    } catch (e: any) {
      this.statusLine.error('Opening the merged workspace failed: ' + (e?.message || e));
    } finally {
      this.saving = false;
    }
  }

  readonly mergeFromField = MERGE_FROM_FIELD;

  synopsisParams(ids: string[]): { [k: string]: string } {
    return { compare: ids.join(','), synopsis: 'true' };
  }
}
