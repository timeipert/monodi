import { v4 as uuidv4 } from 'uuid';
import type { Document, Source } from '../api.service';

/**
 * Merging several workspace backups (`.monodijson`) into one workspace.
 *
 * The case it is made for: in a seminar, every participant transcribes some chants of the same manuscript in a
 * workspace of their own, exports it as a backup, and the backups are combined into one workspace afterwards.
 * Explanation for users and maintainers: `documentation/MERGE-WORKSPACES.md`.
 *
 * Terms:
 * - **input**: one workspace backup (or the workspace open in the browser) that takes part in the merge;
 * - **original** (optional): the input that was handed out before the work started. With an original, a version that
 *   equals the original counts as unchanged, so only the edits of the participants are compared (three-way merge);
 * - **group**: the versions of one chant (document) or one manuscript (source) across the inputs;
 * - **variant**: one distinct content of a group; inputs whose versions are identical share a variant;
 * - **conflict**: a group with two or more changed variants; a person chooses which one the merged workspace keeps.
 *
 * Nothing here touches the browser storage: `planMerge` compares, `applyMerge` builds the merged workspace data.
 */

/** One workspace backup as read by `parseWorkspaceImport`. */
export interface MergeInput {
  /** Shown to the person: the file name, or "Workspace in this browser". */
  label: string;
  sources: Source[];
  documents: Document[];
  notes: { [docId: string]: any };
  settings: any;
  analyses?: unknown[];
}

/** Notes, syllables and the first words of a chant, to tell variants apart at a glance. */
export interface VariantStats {
  syllables: number;
  notes: number;
  /** The syllable texts joined to words, cut to 80 characters. */
  text: string;
}

export interface DocVariant {
  /** Inputs (indexes into `MergeInput[]`) that hold exactly this version. */
  holders: number[];
  document: Document;
  notes: any;
  /** Differs from the original's version (always true without an original, or when the original lacks the chant). */
  changed: boolean;
  stats: VariantStats;
  /** Metadata fields whose value differs from the first variant of the group. */
  differingFields: string[];
}

/** How the versions of a chant compare. */
export type DocGroupStatus =
  /** All inputs hold the same version. */
  | 'identical'
  /** Only the original's version exists (nobody changed it). */
  | 'unchanged'
  /** Exactly one changed variant: it is taken. */
  | 'changed'
  /** Two or more changed variants: a person chooses. */
  | 'conflict';

/** `index` of a variant, or every changed variant kept as a document of its own (to compare in the synopsis). */
export type DocChoice = number | 'all';

export interface DocGroup {
  /** Stable key of the group (the document id of its first member). */
  key: string;
  /** `same-id`: the chant has the same id in every input. `same-number`: different ids, but the same source and document number. */
  match: 'same-id' | 'same-number';
  /** Id of the merged source the chant belongs to. */
  sourceId: string;
  variants: DocVariant[];
  /** The original's version, if the original holds the chant. */
  base: DocVariant | null;
  status: DocGroupStatus;
  /** Proposed choice for a conflict, with the reason shown to the person. */
  suggested: DocChoice;
  reason: string;
  /** Choice that `applyMerge` uses; starts as `suggested`. */
  choice: DocChoice;
}

export interface SourceVariant {
  holders: number[];
  source: Source;
  changed: boolean;
  differingFields: string[];
}

export interface SourceGroup {
  /** Id of the source in the merged workspace. */
  id: string;
  siglum: string;
  variants: SourceVariant[];
  base: SourceVariant | null;
  status: DocGroupStatus;
  suggested: number;
  reason: string;
  choice: number;
}

export interface MergePlan {
  inputs: { label: string; sources: number; documents: number }[];
  /** Index of the original, or null. */
  baseIndex: number | null;
  sources: SourceGroup[];
  documents: DocGroup[];
  /** Inputs whose settings differ from those of `settingsFrom`. */
  settingsDiffer: number[];
  /** Input whose settings the merged workspace takes (the original, else the first input). */
  settingsFrom: number;
  /** `sourceIdMap[input][old source id]` = id of the merged source. */
  sourceIdMap: { [oldId: string]: string }[];
}

export interface MergeSummary {
  sources: number;
  documents: number;
  identical: number;
  unchanged: number;
  changed: number;
  conflicts: number;
  sourceConflicts: number;
}

/** The merged workspace in the shape of a backup (`buildWorkspaceExport` arguments). */
export interface MergeResult {
  sources: Source[];
  documents: Document[];
  notes: { [docId: string]: any };
  settings: any;
  analyses: unknown[];
  /** Groups kept with all their variants: the ids of the documents, for a link to the synopsis. */
  keptSideBySide: { title: string; ids: string[] }[];
}

/** Custom fields written on a chant that was kept with all its variants. */
export const MERGE_FROM_FIELD = 'merge_from';
export const MERGE_GROUP_FIELD = 'merge_group';

// ── helpers ───────────────────────────────────────────────────────────────────

/** JSON with sorted keys, so that two objects with the same content give the same text whatever the key order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sorted: { [k: string]: unknown } = {};
      for (const k of Object.keys(v).sort()) sorted[k] = v[k];
      return sorted;
    }
    return v;
  });
}

function norm(s: unknown): string {
  return typeof s === 'string' ? s.trim().toLowerCase() : '';
}

function clone<T>(v: T): T {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

/** Counts syllables and notes of a transcription (`RootContainer`) and collects its text. */
export function variantStats(notes: any): VariantStats {
  let syllables = 0;
  let noteCount = 0;
  const words: string[] = [];
  const walk = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.kind === 'Syllable') {
      syllables++;
      const t = typeof node.text === 'string' ? node.text : '';
      if (t) words.push(t);
      for (const sp of node.notes?.spaced ?? []) {
        for (const ns of sp?.nonSpaced ?? []) noteCount += (ns?.grouped ?? []).length;
      }
      return;
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(notes);
  // A syllable that continues a word ends with "-" in Monodi; join those to whole words.
  const text = words.map((w) => (w.endsWith('-') ? w.slice(0, -1) : w + ' ')).join('').trim();
  return { syllables, notes: noteCount, text: text.length > 80 ? text.slice(0, 80) + '…' : text };
}

const DOC_FIELDS: (keyof Document)[] = [
  'dokumenten_id', 'gattung1', 'gattung2', 'festtag', 'feier', 'textinitium', 'bibliographischerverweis',
  'druckausgabe', 'zeilenstart', 'foliostart', 'kommentar', 'editionsstatus',
];

/** Metadata fields (and `custom.<key>`, `notation`) in which `b` differs from `a`. */
function documentDiff(a: DocVariant, b: DocVariant): string[] {
  const out: string[] = [];
  for (const f of DOC_FIELDS) if ((a.document[f] ?? '') !== (b.document[f] ?? '')) out.push(f);
  const ca = a.document.custom ?? {};
  const cb = b.document.custom ?? {};
  for (const k of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    if ((ca[k] ?? '') !== (cb[k] ?? '')) out.push('custom.' + k);
  }
  if (canonicalJson(a.notes ?? null) !== canonicalJson(b.notes ?? null)) out.push('notation');
  return out;
}

function sourceDiff(a: Source, b: Source): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'id') continue;
    if (canonicalJson((a as any)[k] ?? null) !== canonicalJson((b as any)[k] ?? null)) out.push(k);
  }
  return out;
}

/** Index of the variant with the most content: notes, then syllables, then the length of its data. */
function richest(variants: DocVariant[], among: number[]): number {
  let best = among[0];
  const size = (v: DocVariant) => canonicalJson(v.document).length + canonicalJson(v.notes ?? null).length;
  for (const i of among.slice(1)) {
    const a = variants[i].stats;
    const b = variants[best].stats;
    if (a.notes !== b.notes ? a.notes > b.notes : a.syllables !== b.syllables ? a.syllables > b.syllables : size(variants[i]) > size(variants[best])) best = i;
  }
  return best;
}

function holderNames(plan: { inputs: { label: string }[] }, holders: number[]): string {
  return holders.map((h) => plan.inputs[h].label).join(', ');
}

// ── planning ─────────────────────────────────────────────────────────────────

interface SourceMember { input: number; source: Source }
interface DocMember { input: number; doc: Document }

/**
 * Compares the inputs and proposes a merged workspace. `baseIndex` names the original (or null).
 *
 * Sources are the same manuscript when they have the same id, or the same siglum (`quellensigle`, ignoring case and
 * surrounding spaces) in different inputs. Chants are the same when they have the same id, or the same source and
 * document number (`dokumenten_id`) in different inputs.
 */
export function planMerge(inputs: MergeInput[], baseIndex: number | null = null): MergePlan {
  const order = inputs.map((_, i) => i);
  if (baseIndex !== null) { order.splice(order.indexOf(baseIndex), 1); order.unshift(baseIndex); }

  // 1. Sources: one group per manuscript.
  const sourceGroups: { id: string; members: SourceMember[] }[] = [];
  const byId = new Map<string, number>();
  const bySiglum = new Map<string, number>();
  const sourceIdMap: { [oldId: string]: string }[] = inputs.map(() => ({}));
  for (const i of order) {
    for (const s of inputs[i].sources ?? []) {
      const sig = norm(s.quellensigle);
      let g = s.id !== undefined ? byId.get(s.id) : undefined;
      if (g === undefined && sig) {
        const cand = bySiglum.get(sig);
        // two sources with one siglum inside the same input stay apart
        if (cand !== undefined && !sourceGroups[cand].members.some((m) => m.input === i)) g = cand;
      }
      if (g === undefined) {
        g = sourceGroups.length;
        sourceGroups.push({ id: s.id || uuidv4(), members: [] });
      }
      sourceGroups[g].members.push({ input: i, source: s });
      if (s.id !== undefined && !byId.has(s.id)) byId.set(s.id, g);
      if (sig && !bySiglum.has(sig)) bySiglum.set(sig, g);
      if (s.id !== undefined) sourceIdMap[i][s.id] = sourceGroups[g].id;
    }
  }

  const planInputs = inputs.map((inp) => ({ label: inp.label, sources: (inp.sources ?? []).length, documents: (inp.documents ?? []).length }));

  const sources: SourceGroup[] = sourceGroups.map((g) => {
    const variants: SourceVariant[] = [];
    const keys: string[] = [];
    for (const m of g.members) {
      const { id: _id, ...rest } = m.source as any;
      const key = canonicalJson(rest);
      const at = keys.indexOf(key);
      if (at >= 0) variants[at].holders.push(m.input);
      else { keys.push(key); variants.push({ holders: [m.input], source: m.source, changed: true, differingFields: [] }); }
    }
    const baseAt = baseIndex === null ? -1 : variants.findIndex((v) => v.holders.includes(baseIndex));
    variants.forEach((v, i) => {
      v.changed = i !== baseAt;
      v.differingFields = i === 0 ? [] : sourceDiff(variants[0].source, v.source);
    });
    const changed = variants.map((_, i) => i).filter((i) => variants[i].changed);
    let status: DocGroupStatus;
    let suggested = 0;
    let reason = '';
    if (variants.length === 1 && baseIndex !== null && baseAt < 0) { status = 'changed'; reason = `added in ${holderNames({ inputs: planInputs }, variants[0].holders)}`; }
    else if (variants.length === 1) status = baseAt === 0 && g.members.length === 1 ? 'unchanged' : 'identical';
    else if (changed.length === 0) { status = 'unchanged'; suggested = baseAt; }
    else if (changed.length === 1) { status = 'changed'; suggested = changed[0]; reason = `changed only in ${holderNames({ inputs: planInputs }, variants[changed[0]].holders)}`; }
    else {
      status = 'conflict';
      suggested = changed.reduce((best, i) => (canonicalJson(variants[i].source).length > canonicalJson(variants[best].source).length ? i : best), changed[0]);
      reason = 'it has the most content';
    }
    return {
      id: g.id, siglum: g.members[0].source.quellensigle || g.id, variants,
      base: baseAt >= 0 ? variants[baseAt] : null, status, suggested, reason, choice: suggested,
    };
  });

  // 2. Documents: first by id, then groups with the same source and number from different inputs are joined.
  const docGroupsById = new Map<string, DocMember[]>();
  for (const i of order) {
    for (const d of inputs[i].documents ?? []) {
      if (!d || !d.id) continue;
      const list = docGroupsById.get(d.id) ?? [];
      list.push({ input: i, doc: d });
      docGroupsById.set(d.id, list);
    }
  }
  const mergedSourceOf = (m: DocMember) => sourceIdMap[m.input][m.doc.quelle_id] ?? m.doc.quelle_id;
  const joined: { members: DocMember[]; match: 'same-id' | 'same-number' }[] = [];
  const byNumber = new Map<string, number>();
  for (const members of docGroupsById.values()) {
    const num = norm(members[0].doc.dokumenten_id);
    const numberKey = num ? mergedSourceOf(members[0]) + '\u0000' + num : '';
    const at = numberKey ? byNumber.get(numberKey) : undefined;
    if (at !== undefined) {
      const inputsThere = new Set(joined[at].members.map((m) => m.input));
      if (!members.some((m) => inputsThere.has(m.input))) {
        joined[at].members.push(...members);
        joined[at].match = 'same-number';
        continue;
      }
    }
    if (numberKey && at === undefined) byNumber.set(numberKey, joined.length);
    joined.push({ members: [...members], match: 'same-id' });
  }

  const documents: DocGroup[] = joined.map((g) => {
    const variants: DocVariant[] = [];
    const keys: string[] = [];
    for (const m of g.members) {
      const { id: _id, quelle_id: _q, ...meta } = m.doc as any;
      const notes = inputs[m.input].notes?.[m.doc.id];
      const key = canonicalJson({ meta, notes: notes ?? null });
      const at = keys.indexOf(key);
      if (at >= 0) variants[at].holders.push(m.input);
      else {
        keys.push(key);
        variants.push({ holders: [m.input], document: m.doc, notes, changed: true, stats: variantStats(notes), differingFields: [] });
      }
    }
    const baseAt = baseIndex === null ? -1 : variants.findIndex((v) => v.holders.includes(baseIndex));
    variants.forEach((v, i) => {
      v.changed = i !== baseAt;
      v.differingFields = i === 0 ? [] : documentDiff(variants[0], v);
    });
    const changed = variants.map((_, i) => i).filter((i) => variants[i].changed);
    let status: DocGroupStatus;
    let suggested: DocChoice = 0;
    let reason = '';
    if (variants.length === 1 && baseIndex !== null && baseAt < 0) {
      // a chant the original does not have: added by the inputs that hold it
      status = 'changed';
      reason = `added in ${holderNames({ inputs: planInputs }, variants[0].holders)}`;
    } else if (variants.length === 1) {
      status = baseAt === 0 && g.members.length === 1 ? 'unchanged' : 'identical';
    } else if (changed.length === 0) {
      status = 'unchanged'; suggested = baseAt;
    } else if (changed.length === 1) {
      status = 'changed'; suggested = changed[0];
      reason = `changed only in ${holderNames({ inputs: planInputs }, variants[changed[0]].holders)}`;
    } else {
      status = 'conflict';
      const holderCount = changed.reduce((n, i) => n + variants[i].holders.length, 0);
      const lone = changed.filter((i) => variants[i].holders.length === 1);
      // Without an original: if all inputs but one agree, the one that differs is most likely the edited one.
      if (baseIndex === null && changed.length === 2 && lone.length === 1 && holderCount >= 3) {
        suggested = lone[0];
        reason = `only ${holderNames({ inputs: planInputs }, variants[lone[0]].holders)} differs from the other inputs, so it is probably the edited version`;
      } else {
        suggested = richest(variants, changed);
        const best = variants[suggested].stats;
        const tie = changed.some((i) => i !== suggested && variants[i].stats.notes === best.notes && variants[i].stats.syllables === best.syllables);
        reason = tie ? 'the versions have the same number of notes and syllables; check the notation before choosing'
          : variants[suggested].stats.notes > Math.min(...changed.map((i) => variants[i].stats.notes)) ? 'it has the most notes' : 'it has the most syllables';
      }
    }
    return {
      key: g.members[0].doc.id, match: g.match, sourceId: mergedSourceOf(g.members[0]), variants,
      base: baseAt >= 0 ? variants[baseAt] : null, status, suggested, reason, choice: suggested,
    };
  });

  // 3. Settings: those of the original, else of the first input; other inputs with other settings are listed.
  const settingsFrom = baseIndex ?? 0;
  const ref = canonicalJson(inputs[settingsFrom]?.settings ?? null);
  const settingsDiffer = inputs.map((_, i) => i).filter((i) => inputs[i].settings && canonicalJson(inputs[i].settings) !== ref);

  return { inputs: planInputs, baseIndex, sources, documents, settingsDiffer, settingsFrom, sourceIdMap };
}

export function summarize(plan: MergePlan): MergeSummary {
  const count = (s: DocGroupStatus) => plan.documents.filter((g) => g.status === s).length;
  return {
    sources: plan.sources.length,
    documents: plan.documents.length,
    identical: count('identical'),
    unchanged: count('unchanged'),
    changed: count('changed'),
    conflicts: count('conflict'),
    sourceConflicts: plan.sources.filter((g) => g.status === 'conflict').length,
  };
}

/** Short title of a chant group: document number and text incipit. */
export function groupTitle(g: DocGroup): string {
  const d = g.variants[0].document;
  return [d.dokumenten_id, d.textinitium].filter((s) => s && s.trim()).join(' · ') || g.key;
}

// ── applying ─────────────────────────────────────────────────────────────────

/** Builds the merged workspace with the choices in `plan`. The inputs are not changed. */
export function applyMerge(plan: MergePlan, inputs: MergeInput[]): MergeResult {
  const sources: Source[] = plan.sources.map((g) => {
    const v = g.variants[g.choice] ?? g.variants[0];
    return { ...clone(v.source), id: g.id };
  });

  const documents: Document[] = [];
  const notes: { [docId: string]: any } = {};
  const usedIds = new Set<string>();
  const keptSideBySide: { title: string; ids: string[] }[] = [];

  const emit = (v: DocVariant, g: DocGroup, id: string, extra?: { [k: string]: string }, numberSuffix = '') => {
    const doc: Document = { ...clone(v.document), id, quelle_id: g.sourceId };
    if (numberSuffix) doc.dokumenten_id = (doc.dokumenten_id || '') + numberSuffix;
    if (extra) doc.custom = { ...(doc.custom ?? {}), ...extra };
    documents.push(doc);
    if (v.notes !== undefined) notes[id] = clone(v.notes);
    usedIds.add(id);
  };
  const freeId = (wanted: string) => (wanted && !usedIds.has(wanted) ? wanted : uuidv4());

  for (const g of plan.documents) {
    if (g.choice === 'all' && g.status === 'conflict') {
      const changed = g.variants.map((_, i) => i).filter((i) => g.variants[i].changed);
      const first = typeof g.suggested === 'number' && changed.includes(g.suggested) ? g.suggested : changed[0];
      const ordered = [first, ...changed.filter((i) => i !== first)];
      const ids: string[] = [];
      ordered.forEach((vi, n) => {
        const v = g.variants[vi];
        const from = holderNames(plan, v.holders);
        const id = freeId(v.document.id);
        // The first variant keeps the plain document number; the others get the name of the input appended.
        emit(v, g, id, { [MERGE_FROM_FIELD]: from, [MERGE_GROUP_FIELD]: g.key }, n === 0 ? '' : ` [${from}]`);
        ids.push(id);
      });
      keptSideBySide.push({ title: groupTitle(g), ids });
    } else {
      const vi = typeof g.choice === 'number' ? g.choice : (typeof g.suggested === 'number' ? g.suggested : 0);
      const v = g.variants[vi] ?? g.variants[0];
      emit(v, g, freeId(v.document.id));
    }
  }

  // Saved analyses: one copy of each (same id or same content).
  const analyses: unknown[] = [];
  const seen = new Set<string>();
  for (const inp of inputs) {
    for (const a of inp.analyses ?? []) {
      const id = a && typeof a === 'object' && typeof (a as any).id === 'string' ? 'id:' + (a as any).id : 'json:' + canonicalJson(a);
      if (seen.has(id)) continue;
      seen.add(id);
      analyses.push(clone(a));
    }
  }

  return { sources, documents, notes, settings: clone(inputs[plan.settingsFrom]?.settings ?? null), analyses, keptSideBySide };
}
