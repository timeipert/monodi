import { v4 as UUID } from 'uuid';
import {
  BaseNote, Comment, CommentTree, ContainerKind, LinePartKind, Note, NoteType, RootContainer, Spaced, Syllable, SyllableType,
  allNotes, getAllLineParts,
} from './types/model';

/**
 * Comments on syllables without notes.
 *
 * There are three kinds of syllable: normal with notes, normal without notes (staff lines, nothing
 * on them) and "without staff lines". Only the middle one is concerned here. Early Monodi could
 * only attach a comment to a note, never to a syllable that has none. The convention
 * was a placeholder note nobody sings alone, F3 or D6 (also liquescent), under the comment:
 * "there is nothing here, only the comment". Today a comment can sit on the syllable itself.
 *
 * - `placeholderCommentsToSyllables` (import): comment starts and ends on syllables with nothing but
 *   placeholder notes move to the syllables; the placeholders are removed.
 * - `syllableCommentsToPlaceholders` (export for old versions): the reverse; a syllable without
 *   notes that carries a comment gets one placeholder note, the comment moves onto it.
 * - `clearLonePlaceholderSyllables` (import): a syllable that holds nothing but placeholder notes loses them even
 *   when no comment sits on it. The OMMR4all-era data has such syllables (a lone D6 under a word that has no melody);
 *   in print they would show as a single high or low note on ledger lines.
 *
 * `applyPlaceholderImport` runs both, each as far as the settings allow.
 */

export interface PlaceholderPitch { base: BaseNote; octave: number; }

export interface PlaceholderConfig {
  /** Notes that stand for "no note" (any note type, liquescent or not). */
  pitches: PlaceholderPitch[];
  /** The note written for a syllable without notes when exporting for old versions. */
  exportPitch: PlaceholderPitch;
}

export const DEFAULT_PLACEHOLDER_PITCHES: PlaceholderPitch[] = [
  { base: BaseNote.F, octave: 3 },
  { base: BaseNote.D, octave: 6 },
];
export const DEFAULT_PLACEHOLDER_EXPORT_PITCH: PlaceholderPitch = { base: BaseNote.F, octave: 3 };

export const DEFAULT_PLACEHOLDER_CONFIG: PlaceholderConfig = {
  pitches: DEFAULT_PLACEHOLDER_PITCHES,
  exportPitch: DEFAULT_PLACEHOLDER_EXPORT_PITCH,
};

/** "F3", "f[3]", "D6" → pitch; null if it is none. */
export function parsePlaceholderPitch(s: string): PlaceholderPitch | null {
  const m = /^\s*([A-Ga-g])\s*\[?\s*([0-9])\s*\]?\s*$/.exec(s || '');
  return m ? { base: m[1].toUpperCase() as BaseNote, octave: Number(m[2]) } : null;
}

/** "F3, D6" (separated by comma, semicolon or space) → pitches; invalid entries are dropped. */
export function parsePlaceholderPitches(s: string): PlaceholderPitch[] {
  return (s || '').split(/[\s,;]+/).map(parsePlaceholderPitch).filter((p): p is PlaceholderPitch => !!p);
}

interface PlaceholderSettings {
  placeholderNotes?: string;
  placeholderExportNote?: string;
  importPlaceholderComments?: boolean;
  clearLonePlaceholders?: boolean;
}

export function placeholderConfigFromSettings(s?: PlaceholderSettings | null): PlaceholderConfig {
  const pitches = s?.placeholderNotes !== undefined ? parsePlaceholderPitches(s.placeholderNotes) : [];
  const exportPitch = parsePlaceholderPitch(s?.placeholderExportNote ?? '');
  return {
    pitches: pitches.length ? pitches : DEFAULT_PLACEHOLDER_PITCHES,
    exportPitch: exportPitch ?? DEFAULT_PLACEHOLDER_EXPORT_PITCH,
  };
}

/** Opt-out: on unless the project settings switch it off. */
export function importPlaceholderCommentsEnabled(s?: PlaceholderSettings | null): boolean {
  return s?.importPlaceholderComments !== false;
}

/** Opt-out: on unless the project settings switch it off. */
export function clearLonePlaceholdersEnabled(s?: PlaceholderSettings | null): boolean {
  return s?.clearLonePlaceholders !== false;
}

/** Whether an import has anything to do with placeholder notes at all. */
export function placeholderImportEnabled(s?: PlaceholderSettings | null): boolean {
  return importPlaceholderCommentsEnabled(s) || clearLonePlaceholdersEnabled(s);
}

export function isPlaceholderNote(n: Pick<Note, 'base' | 'octave'>, cfg: PlaceholderConfig): boolean {
  return cfg.pitches.some((p) => p.base === n.base && p.octave === n.octave);
}

const emptySpaced = (): Spaced => ({ spaced: [{ nonSpaced: [{ grouped: [] }] }] });

/** All notes of a syllable, every voice. */
function syllableNotes(s: Syllable): Note[] {
  return [s.notes, ...(s.additionalMelodies || [])].flatMap((sp) => (sp ? allNotes(sp) : []));
}

/**
 * Import: a comment end (or start) on a syllable that holds nothing but placeholder notes moves
 * onto the syllable, and the syllable is cleared of its notes but keeps its type (a normal syllable stays normal,
 * staff lines and all): an empty place that the comment can end on. This covers a comment over placeholders
 * only as well as one that runs over real notes and ends (or starts) on a placeholder. A syllable
 * that mixes a placeholder with real notes is left alone, and so is a placeholder without a
 * comment. Run after `normalizeDocumentComments`. Mutates; returns the number of comments changed.
 */
export function placeholderCommentsToSyllables(root: RootContainer, cfg: PlaceholderConfig = DEFAULT_PLACEHOLDER_CONFIG): number {
  if (!root || !Array.isArray(root.comments) || !root.comments.length) return 0;
  const parts = getAllLineParts(root);
  const owner = new Map<string, Syllable>();      // note uuid -> its syllable, if that holds placeholders only
  for (const lp of parts) {
    if (lp.kind !== LinePartKind.Syllable) continue;
    const notes = syllableNotes(lp);
    if (notes.length && notes.every((n) => isPlaceholderNote(n, cfg))) notes.forEach((n) => owner.set(n.uuid, lp));
  }
  const clear = new Set<Syllable>();
  const changed = new Set<Comment>();
  for (const c of root.comments) {
    for (const key of ['startUUID', 'endUUID'] as const) {
      const s = owner.get(c[key]);
      if (!s) continue;
      c[key] = s.uuid;
      clear.add(s);
      changed.add(c);
    }
  }
  for (const s of clear) {
    // the syllable keeps its type: a normal syllable stays normal (staff lines, no notes)
    s.notes = emptySpaced();
    if (s.additionalMelodies) s.additionalMelodies = s.additionalMelodies.map(emptySpaced);
  }
  return changed.size;
}

/**
 * Import: a syllable that holds nothing but placeholder notes (in every voice) is emptied: it keeps its type and text,
 * the notes go. A syllable that mixes a placeholder pitch with real notes is a real melody (F3 and D6 are the ends of the
 * range and do occur) and is left alone. A comment that sits on a cleared note moves onto the syllable, so nothing
 * dangles. Mutates; returns the number of syllables emptied. Run after `placeholderCommentsToSyllables`.
 */
export function clearLonePlaceholderSyllables(root: RootContainer, cfg: PlaceholderConfig = DEFAULT_PLACEHOLDER_CONFIG): number {
  if (!root) return 0;
  const owner = new Map<string, Syllable>();
  const lone: Syllable[] = [];
  for (const lp of getAllLineParts(root)) {
    if (lp.kind !== LinePartKind.Syllable) continue;
    const notes = syllableNotes(lp);
    if (!notes.length || !notes.every((n) => isPlaceholderNote(n, cfg))) continue;
    lone.push(lp);
    notes.forEach((n) => owner.set(n.uuid, lp));
  }
  if (!lone.length) return 0;
  for (const c of root.comments ?? []) {
    for (const key of ['startUUID', 'endUUID'] as const) {
      const s = owner.get(c[key]);
      if (s) c[key] = s.uuid;
    }
  }
  for (const s of lone) {
    s.notes = emptySpaced();
    if (s.additionalMelodies) s.additionalMelodies = s.additionalMelodies.map(emptySpaced);
  }
  return lone.length;
}

/** What an import does with placeholder notes, each part as far as the settings allow. Run after `normalizeDocumentComments`. */
export function applyPlaceholderImport(root: RootContainer, settings?: PlaceholderSettings | null): { comments: number; cleared: number } {
  const cfg = placeholderConfigFromSettings(settings);
  const comments = importPlaceholderCommentsEnabled(settings) ? placeholderCommentsToSyllables(root, cfg) : 0;
  const cleared = clearLonePlaceholdersEnabled(settings) ? clearLonePlaceholderSyllables(root, cfg) : 0;
  return { comments, cleared };
}

/**
 * Export for versions that cannot comment on a syllable without notes: every normal syllable
 * without notes that carries a comment gets one placeholder note, and the comments move onto it.
 * Syllables "without staff lines" and ellipses are left as they are. Returns a copy; the document is not changed.
 */
export function syllableCommentsToPlaceholders(root: RootContainer, cfg: PlaceholderConfig = DEFAULT_PLACEHOLDER_CONFIG): RootContainer {
  if (!root || !Array.isArray(root.comments) || !root.comments.length) return root;
  const out: RootContainer = JSON.parse(JSON.stringify(root));
  const bySyllable = new Map<string, Syllable>();
  for (const lp of getAllLineParts(out)) {
    // only a normal syllable (with staff lines) needs a note to carry a comment; "without notes" and ellipses do not
    if (lp.kind === LinePartKind.Syllable && lp.syllableType === SyllableType.Normal && !syllableNotes(lp).length) bySyllable.set(lp.uuid, lp);
  }
  const placed = new Map<string, string>();     // syllable uuid -> uuid of its placeholder note
  const placeholderOf = (s: Syllable): string => {
    let id = placed.get(s.uuid);
    if (id) return id;
    id = UUID();
    const note: Note = { uuid: id, noteType: NoteType.Normal, base: cfg.exportPitch.base, octave: cfg.exportPitch.octave, liquescent: false, focus: false };
    s.notes = { spaced: [{ nonSpaced: [{ grouped: [note] }] }] };
    placed.set(s.uuid, id);
    return id;
  };
  for (const c of out.comments) {
    const a = bySyllable.get(c.startUUID);
    if (a) c.startUUID = placeholderOf(a);
    const b = bySyllable.get(c.endUUID);
    if (b) c.endUUID = placeholderOf(b);
  }
  return out;
}

/**
 * A lone liquescent note far from its neighbour.
 *
 * A syllable whose only note is a liquescent one, more than an octave above or below the last note before it, is
 * almost always an anchor of a comment (the note was the only thing a comment could be attached to), not a note that is
 * sung. The print hides it, like a placeholder note; the notes hidden are listed so that they can be checked.
 */
export interface HiddenLeapNote {
  /** UUID of the syllable that held the note. */
  syllableUuid: string;
  /** Text of the syllable (the lyric under the note). */
  syllable: string;
  /** The hidden note, as pitch and octave ("A5"). */
  note: string;
  /** The last note before it ("C3"). */
  previous: string;
  /** Distance in scale steps (an octave is 7). */
  steps: number;
}

const STEP_OF: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const stepNumber = (n: Pick<Note, 'base' | 'octave'>): number => n.octave * 7 + STEP_OF[n.base];
const pitchName = (n: Pick<Note, 'base' | 'octave'>): string => `${n.base}${n.octave}`;

/** Largest distance (scale steps) a lone liquescent note may have from the note before it: an octave. */
export const LEAP_LIQUESCENT_MAX_STEPS = 7;

/**
 * Hides the lone liquescent notes that lie more than `maxSteps` scale steps from the last note before them (see
 * `HiddenLeapNote`): the syllable keeps its type and text and loses the note; a comment that sat on the note moves onto the
 * syllable. Mutates; returns the hidden notes in document order. Run after `normalizeDocumentComments`.
 */
export function hideLeapLiquescents(root: RootContainer, maxSteps = LEAP_LIQUESCENT_MAX_STEPS): HiddenLeapNote[] {
  if (!root) return [];
  const hidden: HiddenLeapNote[] = [];
  let previous: Note | undefined;
  const owner = new Map<string, Syllable>();
  for (const lp of getAllLineParts(root)) {
    if (lp.kind !== LinePartKind.Syllable) continue;
    const notes = syllableNotes(lp);
    if (!notes.length) continue;
    if (notes.length === 1 && notes[0].liquescent && previous && Math.abs(stepNumber(notes[0]) - stepNumber(previous)) > maxSteps) {
      hidden.push({ syllableUuid: lp.uuid, syllable: String(lp.text ?? ''), note: pitchName(notes[0]), previous: pitchName(previous), steps: Math.abs(stepNumber(notes[0]) - stepNumber(previous)) });
      owner.set(notes[0].uuid, lp);
      continue;     // the hidden note is not "the note before" for the next syllable
    }
    const main = lp.notes ? allNotes(lp.notes) : [];     // the first voice: the line the ear follows
    previous = main.length ? main[main.length - 1] : previous;
  }
  if (!hidden.length) return hidden;
  for (const c of root.comments ?? []) {
    for (const key of ['startUUID', 'endUUID'] as const) {
      const s = owner.get(c[key]);
      if (s) c[key] = s.uuid;
    }
  }
  const gone = new Set(hidden.map((h) => h.syllableUuid));
  for (const lp of getAllLineParts(root)) {
    if (lp.kind === LinePartKind.Syllable && gone.has(lp.uuid)) {
      lp.notes = emptySpaced();
      if (lp.additionalMelodies) lp.additionalMelodies = lp.additionalMelodies.map(emptySpaced);
    }
  }
  return hidden;
}

/**
 * A text-only stretch without staff lines.
 *
 * In a stretch of text that has no notation ("<Quem queritis in sepulcro>", the syllables "without staff lines") the two
 * ends often carry a comment through a lone note: those syllables are "normal", so once their note is gone they would show
 * a stub of staff lines next to the bare syllables. A normal syllable without notes that stands next to a syllable
 * "without staff lines" becomes one itself, run by run (the neighbour of a changed syllable counts too), so the stretch has
 * no staff at all. A normal syllable without notes between syllables with notes keeps its staff. Mutates; returns the
 * number of syllables changed. Run after the placeholder and leap steps.
 */
export function joinBareRuns(root: RootContainer): number {
  if (!root) return 0;
  const parts = getAllLineParts(root).filter((lp): lp is Syllable => lp.kind === LinePartKind.Syllable);
  const emptyNormal = (s: Syllable) => s.syllableType === SyllableType.Normal && syllableNotes(s).length === 0;
  let changed = 0;
  for (let again = true; again;) {
    again = false;
    parts.forEach((s, i) => {
      if (!emptyNormal(s)) return;
      if (parts[i - 1]?.syllableType === SyllableType.WithoutNotes || parts[i + 1]?.syllableType === SyllableType.WithoutNotes) {
        s.syllableType = SyllableType.WithoutNotes;
        changed++;
        again = true;
      }
    });
  }
  return changed;
}

/**
 * The notation cells of the comment trees of a document ("reading ] variant" with notes on both sides), each wrapped as a
 * small root so that the rules for a whole document apply to it as they are. The wrappers share their syllables with the
 * tree: what a rule changes is changed in the tree.
 */
export function commentTreeNotation(root: RootContainer): RootContainer[] {
  const out: RootContainer[] = [];
  const visit = (tree: CommentTree | undefined): void => {
    if (!tree) return;
    if (tree.kind === 'CommentTreeGrid') { for (const row of tree.items ?? []) for (const cell of row) visit(cell); return; }
    if (tree.kind !== 'CommentTreeLeaf' || tree.content.kind !== 'Notes') return;
    out.push({ kind: ContainerKind.RootContainer, uuid: tree.id, children: [tree.content.content as any], comments: [], documentType: root.documentType } as RootContainer);
  };
  for (const c of root?.comments ?? []) visit(c.tree);
  visit(root?.globalComment);
  return out;
}

/** What `HiddenLeapNote` plus the place it was found: `comment` for a note inside a comment tree, else `edition`. */
export type HiddenLeapNoteIn = HiddenLeapNote & { place: 'edition' | 'comment' };

/**
 * The same rules as for the edition, applied to the notation inside the comment trees: a syllable that holds nothing but
 * placeholder notes loses them (when `placeholderNotes` is set), a lone liquescent note far from its neighbour is hidden
 * (`hideLeaps`), and the ends of a text-only stretch join it. A tree repeats the notes of its document: where the edition
 * shows no note, the tree should show none either. Mutates; returns the notes hidden by the leap rule.
 */
export function cleanCommentTreeNotation(root: RootContainer, settings: PlaceholderSettings | null | undefined, hideLeaps: boolean): HiddenLeapNoteIn[] {
  const hidden: HiddenLeapNoteIn[] = [];
  const cfg = placeholderConfigFromSettings(settings);
  const clear = !!settings?.placeholderNotes && clearLonePlaceholdersEnabled(settings);
  for (const part of commentTreeNotation(root)) {
    if (clear) clearLonePlaceholderSyllables(part, cfg);
    if (hideLeaps) hidden.push(...hideLeapLiquescents(part).map((h) => ({ ...h, place: 'comment' as const })));
    if (clear || hideLeaps) joinBareRuns(part);
  }
  return hidden;
}
