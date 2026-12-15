/**
 * Rules made from the dialog "MEI attributes" with a scope: "set these attributes on every note like this one in this
 * syllable, this line or this document". The dialog builds an ordinary annotation rule (`MeiAnnotationRule`) whose
 * conditions name the place (`syllable.uuid` or `line.uuid`) and the kind of element ("like this": same pitch, same
 * note type, same neume pattern, same syllable text). The rule is stored in the document (`RootContainer.meiRules`),
 * so it travels with the document and the export applies it after the rules of the profile (see `rulesOfDocument`
 * in `annotations.ts`).
 *
 * No DOM and no framework, so it can be tested in Node.
 */
import type { AnnotationTarget, MeiAnnotationRule } from './mapping.model';
import type { FieldCondition } from './rule-fields';
import { collectSites } from './rule-fields';
import { extractPattern } from '../document/pattern';
import type * as VM from '../document/model';

/** Where a rule made in the dialog applies. "This note only" is not a rule: it sets the attributes by hand. */
export type DocumentRuleScope = 'syllable' | 'line' | 'document';

/** What "like this one" means: any element of the kind, or one that shares a property with the element in the dialog. */
export type RuleLike = 'any' | 'pitch' | 'type' | 'pattern' | 'text';

export const SCOPE_LABELS: Record<DocumentRuleScope, string> = {
  syllable: 'this syllable',
  line: 'this line',
  document: 'this document'
};

/** The facts about the element in the dialog that "like this one" compares. */
export interface ScopeSubject {
  syllableUuid: string;
  /** Id of the line that holds the syllable; undefined when the syllable is not in the document. */
  lineUuid?: string;
  syllableText: string;
  /** Pitch of the note, for example `G4` (a note only). */
  pitch?: string;
  /** Note type of the note, for example `Normal` (a note only). */
  noteType?: string;
  /** Pattern code of the neume, for example `[*ud]` (a note or a neume). */
  pattern?: string;
}

/** The subject of the dialog for a note and its neume in a syllable of `root`. */
export function scopeSubject(root: VM.RootContainer | undefined, syllable: VM.Syllable, note?: VM.Note, neume?: VM.NonSpaced): ScopeSubject {
  let lineUuid: string | undefined;
  if (root) {
    for (const site of collectSites(root)) {
      if (site.syllable.uuid === syllable.uuid) { lineUuid = site.scope.line?.uuid; break; }
    }
  }
  return {
    syllableUuid: syllable.uuid,
    lineUuid,
    syllableText: syllable.text ?? '',
    pitch: note ? `${note.base}${note.octave}` : undefined,
    noteType: note?.noteType,
    pattern: neume ? extractPattern(neume) : undefined
  };
}

/** The scopes the dialog offers for an element: a syllable has no smaller place than itself, so its choices start at the line. */
export function scopesOf(target: AnnotationTarget, subject: ScopeSubject): DocumentRuleScope[] {
  const all: DocumentRuleScope[] = target === 'syllable' ? ['line', 'document'] : ['syllable', 'line', 'document'];
  return all.filter(s => s !== 'line' || subject.lineUuid !== undefined);
}

const KIND: Record<AnnotationTarget, string> = { nc: 'note', neume: 'neume', syllable: 'syllable' };

/** The "like this one" choices for an element, each with the wording the dialog shows. */
export function likeOptions(target: AnnotationTarget, subject: ScopeSubject): { key: RuleLike; label: string }[] {
  const kind = KIND[target];
  const out: { key: RuleLike; label: string }[] = [{ key: 'any', label: `any ${kind}` }];
  if (target === 'nc') {
    if (subject.pitch) out.push({ key: 'pitch', label: `a note with pitch ${subject.pitch}` });
    if (subject.noteType) out.push({ key: 'type', label: `a note of type ${subject.noteType}` });
  } else if (target === 'neume') {
    if (subject.pattern) out.push({ key: 'pattern', label: `a neume with the pattern ${subject.pattern}` });
  } else if (subject.syllableText) {
    out.push({ key: 'text', label: `a syllable with the text "${subject.syllableText}"` });
  }
  return out;
}

function likeCondition(like: RuleLike, subject: ScopeSubject): FieldCondition | undefined {
  switch (like) {
    case 'pitch': return subject.pitch ? { field: 'note.pitch', op: 'is', value: subject.pitch } : undefined;
    case 'type': return subject.noteType ? { field: 'note.type', op: 'is', value: subject.noteType } : undefined;
    case 'pattern': return subject.pattern ? { field: 'neume.pattern', op: 'is', value: subject.pattern } : undefined;
    case 'text': return { field: 'syllable.text', op: 'is', value: subject.syllableText };
    default: return undefined;
  }
}

export interface ScopedRuleRequest {
  /** Id of the new rule (the caller makes a unique one). */
  id: string;
  target: AnnotationTarget;
  scope: DocumentRuleScope;
  like: RuleLike;
  /** The attributes to set (values may hold placeholders such as `{pname}`). */
  attrs: Record<string, string>;
  subject: ScopeSubject;
  /** Name of the rule; a name that says what the rule does is made when empty. */
  name?: string;
}

/** A name that says what the rule does, for example `Set @tilt on a note with pitch G4 in this line`. */
export function scopedRuleName(req: Omit<ScopedRuleRequest, 'id' | 'name'>): string {
  const names = Object.keys(req.attrs).map(n => '@' + n);
  const what = names.length > 3 ? `${names.slice(0, 3).join(', ')} …` : names.join(', ');
  const like = likeOptions(req.target, req.subject).find(o => o.key === req.like)?.label ?? `any ${KIND[req.target]}`;
  return `Set ${what || 'attributes'} on ${like} in ${SCOPE_LABELS[req.scope]}`;
}

/** The annotation rule for a request: an ordinary rule, enabled, ready to be stored in `RootContainer.meiRules`. */
export function scopedRule(req: ScopedRuleRequest): MeiAnnotationRule {
  const conditions: FieldCondition[] = [];
  if (req.scope === 'syllable') conditions.push({ field: 'syllable.uuid', op: 'is', value: req.subject.syllableUuid });
  else if (req.scope === 'line' && req.subject.lineUuid) conditions.push({ field: 'line.uuid', op: 'is', value: req.subject.lineUuid });
  const like = likeCondition(req.like, req.subject);
  if (like) conditions.push(like);
  const name = req.name?.trim() || scopedRuleName(req);
  return { id: req.id, name, enabled: true, target: req.target, match: {}, conditions, set: { ...req.attrs } };
}
