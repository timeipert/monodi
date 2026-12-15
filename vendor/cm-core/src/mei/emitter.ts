import {
  ContainerKind,
  LinePartKind,
  NoteType,
  baseNoteIndexes,
  allNotes
} from '../document/model';
import type {
  RootContainer,
  ZeileContainer,
  Syllable,
  Clef,
  Note,
  FormteilContainer,
  MiscContainer,
  Spaced
} from '../document/model';
import type { MonodiDocument, Source, PublicationSettings } from './meta';
import { generateCommentTreeDOM } from './comment-tree';
import { buildMeiHead } from './header';
import { flagDefsOf } from '../document/note-flags';
import { applyAnnotationAttrs, buildAnnotationIndex, emptyIndex, firstNoteOf, mergedAttrs } from './annotations';
import type { AnnotationIndex } from './annotations';
import { extractPattern } from '../document/pattern';
import {
  resolvePatternRule,
  syllableTypeRule,
  DEFAULT_STAFF
} from './mapping.model';
import type {
  MeiAttributeRule,
  MeiMappingProfileV2,
  MeiEntityKey
} from './mapping.model';
import { bodyStructureOf, effectiveGroupMode, effectiveNeumeMode, effectiveSyllableMode, neumeBodyStructure, MEI_NEUMES_SCHEMA_URL } from './structure';
import type { MeiBodyStructure, MeiLevelMode } from './structure';

export function resolveFormteilFields(formteil: FormteilContainer): Record<string, string> {
  const res: Record<string, string> = { uuid: formteil.uuid };
  if (formteil.data) {
    for (const d of formteil.data) {
      if (d.name === 'Signatur' && d.data) {
        res['signature'] = d.data;
      } else if (d.name === 'LemmatisiertesTextInitium' && d.data) {
        res['n'] = d.data;
        res['initium'] = d.data;
      } else if (d.name === 'Status' && d.data) {
        res['status'] = d.data;
      }
    }
  }
  return res;
}

/**
 * Staff line of a clef: the editor draws the bottom line at E of octave 4 and a line every third, so a clef sign
 * on a line has an even number of steps above it. A clef in a space (odd number) is given the line below it; one outside the
 * five lines the nearest line.
 */
export function clefLine(clef: Clef): number {
  const steps = clef.octave * 7 + (baseNoteIndexes[clef.base] ?? 0) - (4 * 7 + 2);
  return Math.min(5, Math.max(1, Math.floor(steps / 2) + 1));
}

export function resolveClefFields(clef: Clef): Record<string, string> {
  return {
    uuid: clef.uuid,
    shape: clef.shape ? clef.shape.toUpperCase() : 'C',
    line: String(clefLine(clef))
  };
}

export function resolveNoteFields(note: Note, isConnectionGap: boolean, connectionGapValue: string = 'g'): Record<string, string> {
  const res: Record<string, string> = {
    uuid: note.uuid,
    base: note.base ? note.base.toLowerCase() : '',
    octave: note.octave !== undefined ? note.octave.toString() : ''
  };
  if (isConnectionGap) {
    res['connectionGap'] = connectionGapValue;
  }
  if (note.flags && note.flags.length > 0) {
    res['flags'] = note.flags.join(' ');
  }
  return res;
}


function getOrCreateWrapper(parent: Element, wrapperTag: string, doc: Document): Element {
  let existing = parent.querySelector(`:scope > ${wrapperTag}`);
  if (!existing) {
    existing = doc.createElementNS('http://www.music-encoding.org/ns/mei', wrapperTag);
    if (wrapperTag === 'staff' || wrapperTag === 'layer') {
      existing.setAttribute('n', '1');
    }
    parent.appendChild(existing);
  }
  return existing;
}

/** Siglum of the manuscript being exported; read by the pattern-rule lookup. emitMei is synchronous, so a module variable is safe. */
let activeSiglum: string | undefined;

/**
 * Schema-conformant structure (profile.schemaConformant): the body follows the MEI 5.0 schema that ships with the app
 * (mei-all.rng). The default structure does not (see CM-hub/docs/MEI-BODY-MAPPING.md). Module variables, like activeSiglum:
 * emitMei is synchronous.
 */
let conformant = false;
/** Flat, sharp and natural are written as `<accid>` of the syllable (profile.accidentals, default on) and not as a note. */
let accidAsElement = true;
/** ids of page and line breaks written so far in this document: Monodi data can repeat the uuid of a FolioChange or LineChange. */
let pageBreakIds = new Set<string>();
/** The previous syllable of the line ends with a hyphen, so the word continues (for `@wordpos`). */
let wordOpen = false;
/** Prefix of generated xml:id values. Commentary copies of notes get their own prefix, so no id occurs twice. */
let idPrefix = 'm-';
/** Attributes from the profile's annotation rules for the document being exported. */
let annotations: AnnotationIndex = emptyIndex();
/** Profile of the export in progress (module variable like the ones above: emitMei is synchronous). */
let activeProfile: MeiMappingProfileV2 | undefined;
/** The line being written has adiastematic notation and the profile asks for contours instead of pitches. */
let contourLine = false;
/** Pitch (octave * 7 + step) of the previous note of the line, for `@intm` of a contour line. */
let previousPitch: number | null = null;
/** The `<neume>` element written for each unit of a syllable's melody (null for a unit that produced no neume), keyed by the syllable object that was walked. */
let neumesOfSyllable = new WeakMap<object, (Element | null)[]>();
/** Voice (0-based) that is being written: 0 for the first voice and for everything that is not a syllable of an additional voice. */
let currentVoice = 0;
/** Id prefix of voice 1 while the additional voices of a line are written (`idPrefix` then holds the prefix of the voice). */
let voiceBasePrefix = 'm-';
/** Structure of the body of the profile being exported (see structure.ts); module variable like the ones above. */
let structure: MeiBodyStructure = neumeBodyStructure();
/** Whether the syllable, neume and group levels are written (the structure with the switches of the entity rules applied). */
let syllableMode: 'always' | 'never' = 'always';
let neumeMode: MeiLevelMode = 'always';
let groupMode: MeiLevelMode = 'never';
/** Element names of a voice (`structure.voice`): one staff per voice, each with one layer. */
let staffTag = 'staff';
let layerTag = 'layer';
/**
 * Per syllable that was walked (keyed like `neumesOfSyllable`): the first element its music put into the element around it (a neume,
 * or without neume element a group or a note) and its first note, for the holder of the text (`structure.text.holder`).
 */
let musicOfSyllable = new WeakMap<object, { first: Element | null; firstNote: Element | null }>();
/** Number of staves the score declares: one per voice, i.e. the highest voice number that has notes in any line of the document (at least 1). */
let staffCount = 1;

/**
 * The token for pb/@n of a page break whose label is `text`: the folio or page number without its prefix ("f. 116" -> "116", "p. 304" -> "304",
 * "fol. 12v" -> "12v"), or the text itself if it is one token ("108"). Empty if there is no single token ("I, f. 21", "Hinteres Spiegelblatt").
 * The prefixes `f.` and `p.` are written into the folio changes by the data pipeline (cmhub.locus in timeipert/CM-hub) so that a reader of
 * the MEI file knows whether the manuscript is foliated or paginated.
 */
export function pageBreakNumber(text: string | undefined): string {
  const t = (text || '').trim();
  const m = /^(?:f{1,2}|fol|bl|pp?)\.\s*(\S+)$/i.exec(t);
  return m ? m[1] : /^\S+$/.test(t) ? t : '';
}

/** Optional data for the header levels above the baseline. */
export interface EmitMeiOptions {
  sourceMeta?: Source;
  publication?: PublicationSettings;
  /** Export time; injectable so tests are deterministic. */
  now?: Date;
  appVersion?: string;
}

export function emitMei(root: RootContainer, profile: MeiMappingProfileV2, documentMeta?: MonodiDocument, sourceSiglum?: string, options?: EmitMeiOptions): string {
  activeSiglum = sourceSiglum || undefined;
  activeProfile = profile;
  conformant = profile.schemaConformant !== false;
  structure = bodyStructureOf(profile);
  syllableMode = effectiveSyllableMode(profile, structure);
  neumeMode = effectiveNeumeMode(profile, structure);
  groupMode = effectiveGroupMode(structure);
  staffTag = structure.voice.staff.trim() || 'staff';
  layerTag = structure.voice.layer.trim() || 'layer';
  musicOfSyllable = new WeakMap<object, { first: Element | null; firstNote: Element | null }>();
  currentVoice = 0;
  voiceBasePrefix = 'm-';
  contourLine = false;
  previousPitch = null;
  staffCount = profile.voices !== false ? Math.max(1, countVoices(root)) : 1;
  accidAsElement = profile.accidentals !== 'note';
  pageBreakIds = new Set<string>();
  neumesOfSyllable = new WeakMap<object, (Element | null)[]>();
  wordOpen = false;
  idPrefix = 'm-';
  annotations = buildAnnotationIndex(root, profile.annotationRules, activeSiglum);
  const doc = document.implementation.createDocument('http://www.music-encoding.org/ns/mei', 'mei', null);
  const mei = doc.documentElement;
  mei.setAttribute('meiversion', '5.0');

  // 1. Emit Header. Level 1 is the baseline header; higher levels follow the shared mapping (see mei-header.ts).
  if (profile.emitHeader) {
    mei.appendChild(buildMeiHead(doc, {
      root, documentMeta, sourceSiglum,
      sourceMeta: options?.sourceMeta, publication: options?.publication,
      level: profile.headerLevel ?? 1, now: options?.now, appVersion: options?.appVersion
    }));
    if (conformant) appendGlobalComment(mei, doc, root);
  }

  // 2. Build Skeleton
  let skeletonEnd: Element = mei;
  let bodyElement: Element | null = null;
  for (const tag of profile.skeleton) {
    const el = doc.createElementNS('http://www.music-encoding.org/ns/mei', tag);
    if (tag === 'mdiv') {
      el.setAttribute('type', 'main');
    }
    skeletonEnd.appendChild(el);
    skeletonEnd = el;
    if (tag === 'body') {
      bodyElement = el;
    }
  }

  // Score level scoreDef (must append before content)
  skeletonEnd.appendChild(makeScoreDef(doc, profile));

  // 3. Emit Root Container Element (acting as top-level formteil)
  const rootRule = profile.entities.formteil;
  const rootEl = doc.createElementNS('http://www.music-encoding.org/ns/mei', rootRule.tag);
  rootEl.setAttribute('xml:id', 'm-' + root.uuid);
  skeletonEnd.appendChild(rootEl);

  // Walk Root Container. RootChildren = FormteilContainer | MiscContainer |
  // ZeileContainer | ParatextContainer — a document whose lines sit directly
  // under the root (no Formteil wrapper) must still emit its content.
  if (root.children) {
    for (const child of root.children) {
      if (child.kind === ContainerKind.FormteilContainer) {
        walkFormteil(child, rootEl, doc, profile);
      } else if (child.kind === ContainerKind.MiscContainer) {
        walkMisc(child, rootEl, doc, profile);
      } else if (child.kind === ContainerKind.ZeileContainer) {
        walkZeile(child as any, rootEl, doc, profile);
      } else if (child.kind === ContainerKind.ParatextContainer) {
        walkLinePart(child, rootEl, doc, profile);
      }
    }
  }

  // 4. Process structural comments into appendixed mdivs (Verbatim)
  if (bodyElement && root.comments && root.comments.length > 0) {
    for (let i = 0; i < root.comments.length; i++) {
        const comment = root.comments[i];
        let treeResult = { element: null as Element | null, zeilen: [] as { id: string, zeile: ZeileContainer }[] };
        if (comment.tree) {
            const noteCounter = { count: 0 };
            treeResult = generateCommentTreeDOM(comment.tree, doc, i, noteCounter);
        }
        
        // Tree is the source of truth when present; legacy `lines` are only
        // emitted for truly-legacy comments that were never migrated.
        const hasMusicalStructure = treeResult.zeilen.length > 0 || (!comment.tree && !!comment.lines && comment.lines.length > 0);

        if (hasMusicalStructure) {
            const commentMdiv = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'mdiv');
            commentMdiv.setAttribute('type', 'commentary');
            commentMdiv.setAttribute('xml:id', 'm-comment-' + i);

            const commentScore = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'score');
            commentScore.appendChild(makeScoreDef(doc, profile));

            if (!comment.tree && comment.lines && comment.lines.length > 0) {
                const commentSection = doc.createElementNS('http://www.music-encoding.org/ns/mei', profile.entities.formteil.tag);
                let currentStaff: Element | null = null;
                let currentLayer: Element | null = null;
                const hasWitnessLabels = comment.readingWitnesses && comment.readingWitnesses.some(w => !!w);
                let readingIndex = 0;
                for (const child of comment.lines) {
                    if (child.kind === ContainerKind.FormteilContainer) {
                        walkFormteil(child, commentSection, doc, profile);
                    } else if (child.kind === ContainerKind.ZeileContainer) {
                        if (hasWitnessLabels) {
                            currentStaff = doc.createElementNS('http://www.music-encoding.org/ns/mei', staffTag);
                            currentStaff.setAttribute('n', '1');
                            currentStaff.setAttribute('xml:id', `m-comment-${i}-reading-${readingIndex}`);
                            currentLayer = doc.createElementNS('http://www.music-encoding.org/ns/mei', layerTag);
                            currentLayer.setAttribute('n', '1');
                            currentStaff.appendChild(currentLayer);
                            commentSection.appendChild(currentStaff);
                            if (conformant) idPrefix = `m-comment-${i}-reading-${readingIndex}-`;
                            walkZeile(child, currentLayer!, doc, profile);
                            idPrefix = 'm-';
                        } else {
                            if (!currentStaff) {
                              currentStaff = doc.createElementNS('http://www.music-encoding.org/ns/mei', staffTag);
                              currentStaff.setAttribute('n', '1');
                              currentLayer = doc.createElementNS('http://www.music-encoding.org/ns/mei', layerTag);
                              currentLayer.setAttribute('n', '1');
                              currentStaff.appendChild(currentLayer);
                              commentSection.appendChild(currentStaff);
                            }
                            if (conformant) idPrefix = `m-comment-${i}-line-${readingIndex}-`;
                            walkZeile(child, currentLayer!, doc, profile);
                            idPrefix = 'm-';
                        }
                        readingIndex++;
                    }
                }
                commentScore.appendChild(commentSection);
            }
            
            if (treeResult.zeilen.length > 0) {
                for (const zItem of treeResult.zeilen) {
                    const ptrSection = doc.createElementNS('http://www.music-encoding.org/ns/mei', profile.entities.formteil.tag);
                    ptrSection.setAttribute('xml:id', zItem.id);
                    const currentStaff = doc.createElementNS('http://www.music-encoding.org/ns/mei', staffTag);
                    currentStaff.setAttribute('n', '1');
                    const currentLayer = doc.createElementNS('http://www.music-encoding.org/ns/mei', layerTag);
                    currentLayer.setAttribute('n', '1');
                    currentStaff.appendChild(currentLayer);
                    ptrSection.appendChild(currentStaff);
                    
                    if (conformant) idPrefix = `${zItem.id}-`;
                    walkZeile(zItem.zeile, currentLayer, doc, profile);
                    idPrefix = 'm-';
                    commentScore.appendChild(ptrSection);
                }
            }
            
            commentMdiv.appendChild(commentScore);
            bodyElement.appendChild(commentMdiv);
        }
    }
  }

  if (conformant) makeVerovioSafe(mei, doc);

  const serializer = new XMLSerializer();
  let xmlString = serializer.serializeToString(mei);
  
  // The schema of the structure (`structure.schemaUrl`, premensural: the MEI 5.0 Mensural customization). Without one: the conformant
  // structure names the released MEI 5.0 neumes customization, which accepts meiversion="5.0"; the earlier structure keeps the line of
  // earlier exports (the development schema URL answers 404, state 2026-10-26).
  const schemaUrl = structure.schemaUrl.trim() || (conformant ? MEI_NEUMES_SCHEMA_URL : 'https://music-encoding.org/schema/dev/mei-Neumes.rng');
  const header = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<?xml-model href="${schemaUrl}" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>\n` +
    `<?xml-model href="${schemaUrl}" type="application/xml" schematypens="http://purl.oclc.org/dsdl/schematron"?>\n`;
  
  return header + xmlString;
}

const MEI_NS = 'http://www.music-encoding.org/ns/mei';

/**
 * Conformant structure: the general comment of a chant (RootContainer.globalComment) as an annot in fileDesc/notesStmt.
 * Music examples inside it have no commentary mdiv to point at, so their ptr is left out; they stay in the notes file of the dataset.
 */
function appendGlobalComment(mei: Element, doc: Document, root: RootContainer) {
  if (!root.globalComment) return;
  const content = generateCommentTreeDOM(root.globalComment, doc, -1, { count: 0 }).element;
  if (!content) return;
  content.querySelectorAll('ptr').forEach(p => p.remove());
  if (!content.textContent?.trim()) return;
  const fileDesc = mei.getElementsByTagNameNS(MEI_NS, 'fileDesc')[0];
  if (!fileDesc) return;
  let notesStmt = Array.from(fileDesc.children).find(c => c.localName === 'notesStmt');
  if (!notesStmt) {
    notesStmt = doc.createElementNS(MEI_NS, 'notesStmt');
    fileDesc.insertBefore(notesStmt, Array.from(fileDesc.children).find(c => c.localName === 'sourceDesc') ?? null);
  }
  const annot = doc.createElementNS(MEI_NS, 'annot');
  annot.setAttribute('type', 'global-comment');
  annot.appendChild(content);
  notesStmt.appendChild(annot);
}

/**
 * Conformant structure: word position from the text. A trailing hyphen means the word continues in the next syllable. The Monodi flag
 * `endsWord` is not used: it disagrees with the hyphens in about half of the syllables of the edition (config/mei-body-mapping.yml in CM-hub).
 * Commentary copies are excerpts and get no word position; a text without letters (an ellipsis) or with spaces is not one syllable of a word.
 */
function applyWordPosition(syl: Element, text: string) {
  const t = text.trim();
  if (idPrefix !== 'm-' || !/\p{L}/u.test(t) || /\s/.test(t)) return;
  const continues = t.endsWith('-');
  syl.setAttribute('wordpos', wordOpen ? (continues ? 'm' : 't') : (continues ? 'i' : 's'));
  if (continues) syl.setAttribute('con', 'd');
  wordOpen = continues;
}

/**
 * The `scoreDef`. A Schematron rule of the MEI schema requires, for every `<staff n="1">`, a preceding `<staffDef n="1">` with
 * `@lines`; the conformant structure writes it with the lines and the G clef on the second line that the editor draws.
 */
function makeScoreDef(doc: Document, profile: MeiMappingProfileV2): Element {
  const scoreDef = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'scoreDef');
  if (conformant) {
    const staff = profile.staff ?? DEFAULT_STAFF;
    const staffGrp = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'staffGrp');
    // One staffDef per voice (staff n = voice number); every voice staff has the lines and clef of the score.
    for (let n = 1; n <= staffCount; n++) {
      const staffDef = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'staffDef');
      staffDef.setAttribute('n', String(n));
      // Without @notationtype="neume" Verovio (and MEI-Friend, which is built on it) reads the neumes as common music notation: it warns
      // "Parent note for <syl> was not found" for every syllable and draws the staff wrongly (checked 2026-11-03 with Verovio 6.4).
      if (structure.notationType.trim()) staffDef.setAttribute('notationtype', structure.notationType.trim());
      staffDef.setAttribute('lines', String(staff.lines));
      if (staff.clefShape) staffDef.setAttribute('clef.shape', staff.clefShape);
      if (staff.clefShape && staff.clefLine) staffDef.setAttribute('clef.line', String(staff.clefLine));
      const voiceLabel = profile.voiceLabels?.[n - 1]?.trim();
      if (voiceLabel) {
        const label = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'label');
        label.textContent = voiceLabel;
        staffDef.appendChild(label);
      }
      staffGrp.appendChild(staffDef);
    }
    if (profile.voiceBracket && staffCount > 1) staffGrp.setAttribute('symbol', 'bracket');
    scoreDef.appendChild(staffGrp);
  }
  return scoreDef;
}

/**
 * Two rules of the viewers that are built on Verovio (MEI-Friend, Verovio's own tools). Found on 2026-11-03 by loading the exported
 * chants of the edition into Verovio 6.4; both structures are valid MEI (checked against the MEI 5.0 neumes schema), the viewers
 * cannot show them:
 *
 * 1. Verovio lays out all `staff` children of ONE section as one system, on top of each other. A form part with several lines then
 *    shows its lines over each other (the texts overlap). A line after the first gets a section of its own, together with its `sb`.
 *    The staves of the further voices of a line (`n` 2 and above) stay in the section of the line: laid out on top of each other, they
 *    are the voices in score.
 * 2. An `annot` that is a direct child of a section (paratext, Verweis, initium) crashes Verovio 6.4. It moves to the start of the layer of
 *    the next line of the same `mdiv`, or to the end of the layer of the previous line; a chant without any line gets a staff for it.
 *    The comments of the header (`notesStmt`) are not touched.
 */
function makeVerovioSafe(mei: Element, doc: Document): void {
  const NS = 'http://www.music-encoding.org/ns/mei';
  for (const section of Array.from(mei.getElementsByTagNameNS(NS, 'section'))) {
    let seenStaff = false;
    // The section that receives the staves of the line being processed: the section itself for the first line, a holder for a later one.
    let current: Element = section;
    for (const child of Array.from(section.children)) {
      if (child.localName !== staffTag) continue;
      if (seenStaff && child.getAttribute('n') !== '1') {
        // Staff of a further voice: stays with the staff of voice 1 of its line, so the voices are laid out on top of each other.
        if (current !== section) current.appendChild(child);
        continue;
      }
      if (seenStaff) {
        const before = child.previousElementSibling;
        const anchor = before && before.localName === 'sb' ? before : child;
        const holder = doc.createElementNS(NS, 'section');
        const sbId = anchor !== child ? anchor.getAttribute('xml:id') : null;
        if (sbId) holder.setAttribute('xml:id', sbId + '-line');
        section.insertBefore(holder, anchor);
        holder.appendChild(anchor);
        if (anchor !== child) holder.appendChild(child);
        current = holder;
      }
      seenStaff = true;
    }
  }

  const annots = Array.from(mei.getElementsByTagNameNS(NS, 'annot')).filter(a => a.parentElement?.localName === 'section');
  const layersOf = (el: Element): Element[] => Array.from((el.closest('mdiv') ?? mei).getElementsByTagNameNS(NS, layerTag));
  for (const annot of annots.reverse()) {                       // reversed: inserting at the start keeps the order of annotations
    const layers = layersOf(annot);
    const next = layers.find(l => !!(annot.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (next) {
      next.insertBefore(annot, next.firstChild);
      continue;
    }
    const previous = [...layers].reverse().find(l => !!(annot.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_PRECEDING));
    if (previous) {
      previous.appendChild(annot);
      continue;
    }
    const staff = doc.createElementNS(NS, staffTag);
    staff.setAttribute('n', '1');
    const layer = doc.createElementNS(NS, layerTag);
    layer.setAttribute('n', '1');
    staff.appendChild(layer);
    annot.parentElement!.appendChild(staff);
    layer.appendChild(annot);
  }
}

/** Sets pattern-rule attributes; empty values are skipped, pitch is never overridden. */
function applyRuleAttributes(element: Element, attrs?: Record<string, string>) {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === '' || value == null || name === 'pname' || name === 'oct') continue;
    element.setAttribute(name, value);
  }
}

function applyAttributes(
  element: Element,
  rule: { attributes: MeiAttributeRule[] },
  resolvedFields: Record<string, string>,
  customHandler?: (ruleName: string) => string | null
) {
  for (const attrRule of rule.attributes) {
    let val = '';
    if (attrRule.source === 'field') {
      val = resolvedFields[attrRule.value] || '';
    } else {
      val = attrRule.value;
    }

    if (customHandler) {
      const handlerVal = customHandler(attrRule.name);
      if (handlerVal !== null) {
        val = handlerVal;
      }
    }

    if (val !== '' || !attrRule.omitIfEmpty) {
      element.setAttribute(attrRule.name, val);
    }
  }
}

function walkMisc(misc: MiscContainer, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  if (!misc.children) return;
  for (const child of misc.children) {
    if (child.kind === ContainerKind.ZeileContainer) {
      walkZeile(child, parentElement, doc, profile);
    } else if (child.kind === ContainerKind.ParatextContainer) {
      walkLinePart(child, parentElement, doc, profile);
    }
  }
}

function walkFormteil(formteil: FormteilContainer, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  const rule = profile.entities.formteil;
  if (!rule.enabled) {
    // Flatten children
    if (formteil.children) {
      for (const child of formteil.children) {
        if (child.kind === ContainerKind.FormteilContainer) {
          walkFormteil(child, parentElement, doc, profile);
        } else if (child.kind === ContainerKind.ZeileContainer) {
          walkZeile(child, parentElement, doc, profile);
        } else if (child.kind === ContainerKind.ParatextContainer) {
          walkLinePart(child, parentElement, doc, profile);
        }
      }
    }
    return;
  }

  const section = doc.createElementNS('http://www.music-encoding.org/ns/mei', rule.tag);
  section.setAttribute('xml:id', idPrefix + formteil.uuid);

  const fields = resolveFormteilFields(formteil);
  applyAttributes(section, rule, fields);

  // Verbatim Signatur annotations, Verweis, etc.
  if (formteil.data) {
    for (const d of formteil.data) {
      if ((d.name === 'Verweis' || d.name === 'LemmatisiertesTextInitium') && d.data) {
        const annot = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'annot');
        annot.setAttribute('type', d.name === 'Verweis' ? 'verweis' : 'initium');
        annot.textContent = d.data;
        section.appendChild(annot);
      }
    }
  }

  // Resolve wrappers outermost-first
  let targetParent = parentElement;
  for (const w of rule.wrappers) {
    targetParent = getOrCreateWrapper(targetParent, w, doc);
  }
  targetParent.appendChild(section);

  if (formteil.children) {
    for (const child of formteil.children) {
      if (child.kind === ContainerKind.FormteilContainer) {
        walkFormteil(child, section, doc, profile);
      } else if (child.kind === ContainerKind.ZeileContainer) {
        walkZeile(child, section, doc, profile);
      } else if (child.kind === ContainerKind.ParatextContainer) {
        walkLinePart(child, section, doc, profile);
      }
    }
  }
}

function walkZeile(zeile: ZeileContainer, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  const rule = profile.entities.zeile;
  if (!rule.enabled) {
    // Flatten children
    if (zeile.children) {
      for (const part of zeile.children) {
        walkLinePart(part, parentElement, doc, profile);
      }
    }
    return;
  }

  contourLine = zeile.notation === 'adiastematic' && profile.adiastematic !== 'pitch';
  previousPitch = null;

  if (conformant) {
    // Inside a layer (commentary lines) the caller has made staff and layer: no line break, no wrappers.
    // Elsewhere a line is a <staff><layer> of its own, announced by a line break in the section (an <sb> in a layer is invalid).
    let layer = parentElement;
    let firstStaff: Element | null = null;
    if (parentElement.localName !== layerTag) {
      // profile.firstLineBreak === false: the first staff of a section needs no line break before it.
      const firstOfSection = !Array.from(parentElement.children).some(c => c.localName === staffTag);
      if (!(firstOfSection && profile.firstLineBreak === false)) {
        const sbElement = doc.createElementNS('http://www.music-encoding.org/ns/mei', rule.tag);
        sbElement.setAttribute('xml:id', idPrefix + zeile.uuid);
        applyAttributes(sbElement, rule, { uuid: zeile.uuid });
        parentElement.appendChild(sbElement);
      }
      const staff = doc.createElementNS('http://www.music-encoding.org/ns/mei', staffTag);
      staff.setAttribute('n', '1');
      layer = doc.createElementNS('http://www.music-encoding.org/ns/mei', layerTag);
      layer.setAttribute('n', '1');
      staff.appendChild(layer);
      parentElement.appendChild(staff);
      if (contourLine) staff.setAttribute('type', 'adiastematic');
      firstStaff = staff;
    }
    for (const part of zeile.children ?? []) {
      walkLinePart(part, layer, doc, profile);
    }
    if (profile.voices !== false && firstStaff) {
      walkAdditionalVoices(zeile, firstStaff, doc, profile);
    }
    return;
  }

  // Resolve wrappers outermost-first
  let targetParent = parentElement;
  for (const w of rule.wrappers) {
    targetParent = getOrCreateWrapper(targetParent, w, doc);
  }

  const sb = doc.createElementNS('http://www.music-encoding.org/ns/mei', rule.tag);
  sb.setAttribute('xml:id', idPrefix + zeile.uuid);
  applyAttributes(sb, rule, { uuid: zeile.uuid });
  targetParent.appendChild(sb);

  if (zeile.children) {
    for (const part of zeile.children) {
      walkLinePart(part, targetParent, doc, profile);
    }
  }
}

/** Number of voices of a line: 1 plus the highest additional melody that has notes (0 if the line has no additional melody). */
function lineVoiceCount(zeile: ZeileContainer): number {
  let count = 0;
  for (const part of (zeile.children ?? []) as any[]) {
    if (part.kind !== LinePartKind.Syllable) continue;
    (part.additionalMelodies ?? []).forEach((melody: Spaced, i: number) => {
      if (melody && allNotes(melody).length > 0) count = Math.max(count, i + 1);
    });
  }
  return count + (count > 0 ? 1 : 0);
}

/** Highest number of voices of any line of the document (0 if no line has a second voice). */
function countVoices(container: any): number {
  let max = 0;
  for (const child of container?.children ?? []) {
    if (child.kind === ContainerKind.ZeileContainer) max = Math.max(max, lineVoiceCount(child));
    else if (child.children) max = Math.max(max, countVoices(child));
  }
  return max;
}

/**
 * The additional melodies of the syllables of a line (second voice and so on) are written as one `<staff>` per voice in the same
 * section: `<staff n="2"><layer n="1">` and so on, after the staff of voice 1. A staff has its own `staffDef` in the score definition.
 * A syllable of such a staff has no text (the syllable of voice 1 holds it), points to that syllable with `@corresp`, and has ids of its
 * own. Its neumes and neume components (`nc`) are written like those of voice 1. A neume of voice 2 and above that aligns to a neume of
 * voice 1 (the same unit of the same syllable) has `@synch` that points to it; the neume of voice 1 gets an `xml:id` as the target.
 */
function walkAdditionalVoices(zeile: ZeileContainer, firstStaff: Element, doc: Document, profile: MeiMappingProfileV2) {
  const section = firstStaff.parentElement;
  if (!section) return;
  const parts = (zeile.children ?? []) as any[];
  const voiceCount = Math.max(0, ...parts.map(p => (p.kind === LinePartKind.Syllable ? (p.additionalMelodies ?? []).length : 0)));
  const savedPrefix = idPrefix;
  const savedContour = contourLine;
  voiceBasePrefix = savedPrefix;
  let insertAfter: Element = firstStaff;
  // Neumes of the same unit (same position in the syllable's melody) of all voices, per syllable; voice 1 is first in each group.
  const aligned = new Map<any, Map<number, { element: Element; idBase: string }[]>>();
  const addAligned = (part: any, key: object, idBase: string) => {
    const units = neumesOfSyllable.get(key) ?? [];
    const byUnit = aligned.get(part) ?? new Map<number, { element: Element; idBase: string }[]>();
    units.forEach((element, i) => {
      if (!element) return;
      byUnit.set(i, [...(byUnit.get(i) ?? []), { element, idBase: `${idBase}-neume${i + 1}` }]);
    });
    aligned.set(part, byUnit);
  };
  for (const part of parts) if (part.kind === LinePartKind.Syllable) addAligned(part, part, savedPrefix + part.uuid);
  for (let v = 1; v <= voiceCount; v++) {
    const layer = doc.createElementNS('http://www.music-encoding.org/ns/mei', layerTag);
    layer.setAttribute('n', '1');
    idPrefix = `${savedPrefix}v${v + 1}-`;
    currentVoice = v;
    previousPitch = null;
    for (const part of parts) {
      const melody: Spaced | undefined = part.kind === LinePartKind.Syllable ? part.additionalMelodies?.[v - 1] : undefined;
      if (!melody || allNotes(melody).length === 0) continue;
      const before = layer.children.length;
      // The voice shares the syllable (text, uuid) with voice 1: its notes are the only difference. Where the text stands is decided in
      // walkLinePart from `additionalMelodies` of the original part, which the copy keeps.
      const voicePart = { ...part, notes: melody, syllableType: 'Normal', meiAttrs: undefined };
      walkLinePart(voicePart, layer, doc, profile);
      addAligned(part, voicePart, idPrefix + part.uuid);
    }
    if (layer.children.length === 0) continue;
    const staff = doc.createElementNS('http://www.music-encoding.org/ns/mei', staffTag);
    staff.setAttribute('n', String(v + 1));
    if (savedContour) staff.setAttribute('type', 'adiastematic');
    staff.appendChild(layer);
    section.insertBefore(staff, insertAfter.nextSibling);
    insertAfter = staff;
  }
  aligned.forEach(byUnit => byUnit.forEach(group => {
    if (group.length < 2) return;
    group[0].element.setAttribute('xml:id', group[0].idBase);
    for (const g of group.slice(1)) g.element.setAttribute('synch', '#' + group[0].idBase);
  }));
  idPrefix = savedPrefix;
  currentVoice = 0;
  voiceBasePrefix = 'm-';
  contourLine = savedContour;
}

/** The voices of a syllable that have notes: voice 0 always, a further voice only with notes. Without `voices` there is voice 0 only. */
function voicesOf(part: any, profile: MeiMappingProfileV2): number[] {
  const out = [0];
  if (!conformant || profile.voices === false) return out;
  (part.additionalMelodies ?? []).forEach((m: Spaced, i: number) => { if (m && allNotes(m).length > 0) out.push(i + 1); });
  return out;
}

/** Prefix of the ids of voice `voice` (0-based) while a line is written: voice 1 has the base prefix, a further voice `<base>v<n>-`. */
function voicePrefix(voice: number): string {
  const base = currentVoice === 0 ? idPrefix : voiceBasePrefix;
  return voice === 0 ? base : `${base}v${voice + 1}-`;
}

/** Where the text of a syllable stands and how the other voices refer to it (profile.voiceText, profile.voiceLink). */
function textPlan(part: any, profile: MeiMappingProfileV2): { multi: boolean; textVoice: number; textSylId: string; link: 'corresp' | 'sameas' } {
  const voices = voicesOf(part, profile);
  const multi = voices.length > 1;
  const textVoice = multi && profile.voiceText === 'last' ? voices[voices.length - 1] : 0;
  return { multi, textVoice, textSylId: voicePrefix(textVoice) + part.uuid + '-syl', link: profile.voiceLink === 'sameas' ? 'sameas' : 'corresp' };
}

/**
 * The `syl` of a syllable in the voice being written: the text in the text voice; in the other voices an empty `syl/@sameas` that points
 * to it (link `sameas`) or nothing (link `corresp`, then the syllable carries the pointer, see `textPlan`).
 */
function makeSyl(part: any, doc: Document, profile: MeiMappingProfileV2): Element | null {
  const textRule = profile.entities.syllableText;
  if (!textRule.enabled || !part.text) return null;
  const plan = textPlan(part, profile);
  const syl = doc.createElementNS('http://www.music-encoding.org/ns/mei', textRule.tag);
  if (currentVoice === plan.textVoice) {
    syl.textContent = part.text;
    applyAttributes(syl, textRule, { text: part.text, uuid: part.uuid });
    if (conformant && profile.wordPosition !== false) applyWordPosition(syl, part.text);
    if (plan.multi && plan.link === 'sameas') syl.setAttribute('xml:id', plan.textSylId);
    return syl;
  }
  if (plan.link === 'sameas') {
    syl.setAttribute('sameas', '#' + plan.textSylId);
    return syl;
  }
  return null;
}

/** `syllable/@corresp` of a voice that does not carry the text (link `corresp`): points to the syllable of the text voice. */
function applyCorresp(element: Element, part: any, profile: MeiMappingProfileV2) {
  const plan = textPlan(part, profile);
  if (plan.multi && plan.link === 'corresp' && currentVoice !== plan.textVoice) element.setAttribute('corresp', '#' + voicePrefix(plan.textVoice) + part.uuid);
}

function walkLinePart(part: any, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  if (part.kind === LinePartKind.Clef) {
    const rule = profile.entities.clef;
    if (!rule.enabled) return;

    // Resolve wrappers outermost-first
    let targetParent = parentElement;
    for (const w of rule.wrappers) {
      targetParent = getOrCreateWrapper(targetParent, w, doc);
    }

    const clef = doc.createElementNS('http://www.music-encoding.org/ns/mei', rule.tag);
    clef.setAttribute('xml:id', idPrefix + part.uuid);
    const fields = resolveClefFields(part);
    applyAttributes(clef, rule, fields);
    targetParent.appendChild(clef);

  } else if (part.kind === LinePartKind.Syllable) {
    const rule = profile.entities.syllable;
    // A rule can set the mode and the element name of one syllable (annotation actions `mode` and `element`).
    const thisSyllableMode = annotations.mode.syllable.get(part.uuid) ?? syllableMode;
    if (thisSyllableMode === 'never') {
      walkSyllableWithoutElement(part, parentElement, doc, profile);
      return;
    }

    // Resolve wrappers outermost-first
    let targetParent = parentElement;
    for (const w of rule.wrappers) {
      targetParent = getOrCreateWrapper(targetParent, w, doc);
    }

    const syllable = doc.createElementNS('http://www.music-encoding.org/ns/mei', annotations.elementName.syllable.get(part.uuid) ?? rule.tag);
    syllable.setAttribute('xml:id', idPrefix + part.uuid);
    applyAttributes(syllable, rule, { uuid: part.uuid });
    // The type of a syllable that is not a normal one (see MeiSyllableTypeRule).
    const typeRule = part.syllableType && part.syllableType !== 'Normal' ? syllableTypeRule(profile, part.syllableType) : undefined;
    let supplied: Element | null = null;
    if (typeRule && typeRule.form !== 'none') {
      if (typeRule.form === 'attribute') {
        if (typeRule.value) syllable.setAttribute('type', typeRule.value);
      } else if (typeRule.form === 'supplied') {
        supplied = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'supplied');
        if (typeRule.value) supplied.setAttribute('type', typeRule.value);
        if (typeRule.reason) supplied.setAttribute('reason', typeRule.reason);
      } else if (typeRule.form === 'gap') {
        const gap = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'gap');
        if (typeRule.value) gap.setAttribute('type', typeRule.value);
        if (typeRule.reason) gap.setAttribute('reason', typeRule.reason);
        syllable.appendChild(gap);
      }
    }
    applyAnnotationAttrs(syllable, mergedAttrs(annotations.syllable.get(part.uuid), part.meiAttrs));

    // The text: in the syllable before or after its music, or in its first neume or note (structure.text).
    const syl = makeSyl(part, doc, profile);
    const inSyllable = structure.text.holder === 'syllable';
    if (syl && inSyllable && structure.text.position === 'first') syllable.appendChild(wrapText(syl, doc));
    applyCorresp(syllable, part, profile);

    // Walk notes under the syllable element
    walkSyllableNotes(part, syllable, doc, profile);
    if (syl && inSyllable && structure.text.position === 'last') syllable.appendChild(wrapText(syl, doc));
    // A syllable without the neume or note that should hold its text keeps the text itself.
    if (syl && !inSyllable) placeText(textHolder(part) ?? syllable, wrapText(syl, doc));

    if (supplied) {
      supplied.appendChild(syllable);
      targetParent.appendChild(supplied);
    } else {
      targetParent.appendChild(syllable);
    }

  } else if (conformant && part.kind === LinePartKind.Box) {
    // A placeholder of the transcription (a place for notes that are not transcribed): an empty space, so comments on it have an anchor.
    const space = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'space');
    space.setAttribute('xml:id', idPrefix + part.uuid);
    parentElement.appendChild(space);

  } else if (conformant && part.kind === LinePartKind.LineChange) {
    // A change of the manuscript's line inside a Monodi line: a line break in the layer at its place.
    if (profile.lineBreaks === false) return;
    const sb = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'sb');
    // Like a page break, a line break can repeat its uuid in Monodi data.
    let sbId = idPrefix + part.uuid;
    for (let k = 2; pageBreakIds.has(sbId); k++) sbId = `${idPrefix}${part.uuid}-${k}`;
    pageBreakIds.add(sbId);
    sb.setAttribute('xml:id', sbId);
    sb.setAttribute('type', 'manuscriptLine');
    parentElement.appendChild(sb);

  } else if (conformant && part.kind === LinePartKind.FolioChange) {
    // A change of manuscript page inside a chant: a page break; the folio text of Monodi (FolioChange.text) is its @label.
    const pb = doc.createElementNS('http://www.music-encoding.org/ns/mei', 'pb');
    let pbId = idPrefix + part.uuid;
    for (let k = 2; pageBreakIds.has(pbId); k++) pbId = `${idPrefix}${part.uuid}-${k}`;
    pageBreakIds.add(pbId);
    pb.setAttribute('xml:id', pbId);
    // @n takes one token only (a folio like "f. 116" has a space), so the full text always goes to @label and @n holds the number without its prefix.
    if (part.text) pb.setAttribute('label', part.text);
    const pbNumber = pageBreakNumber(part.text);
    if (pbNumber) pb.setAttribute('n', pbNumber);
    parentElement.appendChild(pb);

  } else if (part.kind === ContainerKind.ParatextContainer || (part.text !== undefined && part.paratextType !== undefined)) {
    // ParatextContainer
    const rule = profile.entities.paratext;
    if (!rule.enabled || !part.text) return;

    // Resolve wrappers outermost-first
    let targetParent = parentElement;
    for (const w of rule.wrappers) {
      targetParent = getOrCreateWrapper(targetParent, w, doc);
    }

    const dir = doc.createElementNS('http://www.music-encoding.org/ns/mei', rule.tag);
    dir.setAttribute('xml:id', idPrefix + part.uuid);
    applyAttributes(dir, rule, { text: part.text || '', paratextType: part.paratextType || '', uuid: part.uuid });
    if (rule.textFrom === 'text') {
      dir.textContent = part.text || '';
    }
    targetParent.appendChild(dir);
  }
}

/**
 * A syllable without an element of its own (`structure.syllable` is `never`, or the syllable rule is switched off; premensural
 * notation): its neumes stand in the element around it (the layer), its text in the holder that `structure.text` names (premensural:
 * a `verse` in the first neume, which is a `ligature` or, for a neume of one note, that `note`), and the other voices point to that
 * holder with `@corresp`. Without a holder (text holder `syllable`, or a syllable without notes) the text is not written. The type of
 * the syllable (ellipses) and the attributes set on it are not written either: there is no element to carry them. `lig="conjunctura"`
 * and the other attributes of a ligature's notes are not derived: they are set by hand on the note and written like any hand-set attribute.
 */
function walkSyllableWithoutElement(part: any, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  walkSyllableNotes(part, parentElement, doc, profile);
  const holder = textHolder(part);
  if (!holder) return;
  const syl = makeSyl(part, doc, profile);
  if (syl) placeText(holder, wrapText(syl, doc));
  applyCorresp(holder, part, profile);
}

/** The element that holds the text of a syllable that was walked, if the music of the syllable wrote it (see MeiTextPlacement.holder). */
function textHolder(part: any): Element | null {
  const music = musicOfSyllable.get(part);
  if (structure.text.holder === 'neume') return music?.first ?? null;
  if (structure.text.holder === 'note') return music?.firstNote ?? null;
  return null;
}

/** The text element inside the wrappers of `structure.text` (made anew for every syllable), outermost first. */
function wrapText(syl: Element, doc: Document): Element {
  let outer = syl;
  for (const name of [...structure.text.wrappers].reverse()) {
    if (!name.trim()) continue;
    const w = doc.createElementNS('http://www.music-encoding.org/ns/mei', name.trim());
    w.appendChild(outer);
    outer = w;
  }
  return outer;
}

/** Puts the text into its holder: before its content (after a `gap` that marks the syllable type) or after it (`structure.text.position`). */
function placeText(holder: Element, text: Element) {
  if (structure.text.position === 'last') { holder.appendChild(text); return; }
  let before = holder.firstElementChild;
  while (before && before.localName === 'gap') before = before.nextElementSibling;
  holder.insertBefore(text, before);
}

/**
 * Break INSIDE a neume: consecutive non-empty `grouped` arrays are not
 * graphically ligated (`*u` as opposed to the ligature `[*u]`). As in MEI,
 * con="g" sits on the nc that follows the break and describes its connection
 * to the preceding nc.
 */
function isGroupBreakGap(groups: { grouped: Note[] }[], gIndex: number, nIndex: number): boolean {
  if (nIndex !== 0) return false;
  for (let g = gIndex - 1; g >= 0; g--) {
    if (groups[g]?.grouped?.length > 0) return true;
  }
  return false;
}

/** MEI `accid/@accid` value of the Monodi accidental note types (f flat, n natural, s sharp). */
const ACCIDENTAL_VALUE: { [noteType: string]: string } = { Flat: 'f', Natural: 'n', Sharp: 's' };
/** Conformant structure: the note heads with a stem, as drawn in Monodi-Zero (glyph-paths.ts); true for a stem up. Written as `structure.stem`. */
const STEM_UP: { [noteType: string]: boolean } = { Ascending: true, Descending: false };

function walkSyllableNotes(syllable: Syllable, parentElement: Element, doc: Document, profile: MeiMappingProfileV2) {
  if (!syllable.notes || !syllable.notes.spaced) return;

  const spacedArr = syllable.notes.spaced;
  const neumeElements: (Element | null)[] = [];
  neumesOfSyllable.set(syllable, neumeElements);
  const music: { first: Element | null; firstNote: Element | null } = { first: null, firstNote: null };
  musicOfSyllable.set(syllable, music);
  // Every spaced unit becomes its own <neume>, so a gap between units needs no
  // mark. con="g" only marks a gap INSIDE a neume, between non-ligated groups
  // (`*u`, see isGroupBreakGap); notes in one `grouped` array are a ligature.
  for (let sIndex = 0; sIndex < spacedArr.length; sIndex++) {
    const neumeData = spacedArr[sIndex];
    neumeElements[sIndex] = null;
    if (!neumeData.nonSpaced || neumeData.nonSpaced.length === 0) continue;

    const patternRule = resolvePatternRule(profile.patternRules, extractPattern(neumeData), activeSiglum);
    let flatIndex = 0;

    const neumeRule = profile.entities.neume;
    let targetParent = parentElement;
    let neumeEl: Element | null = null;
    // Accidentals are `accid` children of the syllable, in the sequence of its neumes (see config/mei-body-mapping.yml in CM-hub).
    const accidsBefore: Element[] = [];
    const accidsAfter: Element[] = [];
    /** Without a neume element: the first group (or note) of this unit, which is the unit's first element in the element around it. */
    let unitFirst: Element | null = null;
    let groupNumber = 0;

    // A rule can set the mode and the element name of one neume (held by its first note, like its attributes).
    const firstNoteOfUnit = firstNoteOf(neumeData);
    const unitNeumeMode = (firstNoteOfUnit && annotations.mode.neume.get(firstNoteOfUnit.uuid)) || neumeMode;
    if (unitNeumeMode !== 'never') {
      // Resolve wrappers outermost-first
      for (const w of neumeRule.wrappers) {
        targetParent = getOrCreateWrapper(targetParent, w, doc);
      }
      const neume = doc.createElementNS('http://www.music-encoding.org/ns/mei', (firstNoteOfUnit && annotations.elementName.neume.get(firstNoteOfUnit.uuid)) || neumeRule.tag);
      applyAttributes(neume, neumeRule, {});
      applyRuleAttributes(neume, patternRule?.neume);
      const firstNote = firstNoteOfUnit;
      if (firstNote) applyAnnotationAttrs(neume, mergedAttrs(annotations.neume.get(firstNote.uuid), firstNote.meiNeumeAttrs));
      targetParent.appendChild(neume);
      neumeEl = neume;
      targetParent = neume;
    }

    for (let gIndex = 0; gIndex < neumeData.nonSpaced.length; gIndex++) {
      const groupedData = neumeData.nonSpaced[gIndex];
      if (!groupedData.grouped || groupedData.grouped.length === 0) continue;
      // The group level (structure.group): one element per group of notes written together, made when its first note is written.
      groupNumber++;
      const group: { el: Element | null } = { el: null };
      const groupHost = (): Element => {
        if (!group.el) {
          group.el = doc.createElementNS('http://www.music-encoding.org/ns/mei', structure.group.element.trim());
          applyAttributes(group.el, structure.group, { index: String(groupNumber), uuid: groupedData.grouped[0]?.uuid ?? '' });
          targetParent.appendChild(group.el);
        }
        return group.el;
      };

      for (let nIndex = 0; nIndex < groupedData.grouped.length; nIndex++) {
        const note = groupedData.grouped[nIndex];

        if (accidAsElement && ACCIDENTAL_VALUE[note.noteType]) {
          // An accidental is not a note of the melody. Monodi does not say which note it affects, and neither does the `accid`:
          // it stands in the syllable where it stands in the sequence, with the pitch position it was written at (ploc/oloc).
          // Element and attributes: structure.accid.
          const accid = doc.createElementNS('http://www.music-encoding.org/ns/mei', structure.accid.element.trim() || 'accid');
          accid.setAttribute('xml:id', idPrefix + note.uuid);
          applyAttributes(accid, structure.accid, {
            uuid: note.uuid, accid: ACCIDENTAL_VALUE[note.noteType],
            base: note.base ? note.base.toLowerCase() : '', octave: note.octave !== undefined ? note.octave.toString() : ''
          });
          applyAnnotationAttrs(accid, mergedAttrs(annotations.nc.get(note.uuid), note.meiAttrs));
          (neumeEl && neumeEl.childNodes.length > 0 ? accidsAfter : accidsBefore).push(accid);
          continue;
        }

        let entityKey: MeiEntityKey = 'note';
        if (note.noteType === NoteType.Oriscus) {
          entityKey = 'oriscus';
        } else if (note.noteType === NoteType.Quilisma) {
          entityKey = 'quilisma';
        } else if (note.noteType === NoteType.Strophicus) {
          entityKey = 'strophicus';
        } else if (note.noteType === NoteType.Liquescent || note.liquescent) {
          entityKey = 'liquescent';
        }

        // Conformant: an ornament is an empty child of its <nc>, never a replacement for it.
        const ornaments: MeiEntityKey[] = [];
        if (conformant) {
          entityKey = 'note';
          if (note.noteType === NoteType.Oriscus) ornaments.push('oriscus');
          if (note.noteType === NoteType.Quilisma) ornaments.push('quilisma');
          if (note.noteType === NoteType.Strophicus) ornaments.push('strophicus');
          if (note.noteType === NoteType.Liquescent || note.liquescent) ornaments.push('liquescent');
        }

        const noteRule = profile.entities[entityKey];
        if (!noteRule.enabled) continue;
        // A rule can leave one note out, or write it under another element name (annotation actions `mode` and `element`).
        if (annotations.mode.nc.get(note.uuid) === 'never') continue;

        // Resolve wrappers outermost-first
        let noteTargetParent = groupMode !== 'never' ? groupHost() : targetParent;
        for (const w of noteRule.wrappers) {
          noteTargetParent = getOrCreateWrapper(noteTargetParent, w, doc);
        }

        // User-defined note flags: may rename the element and add fixed attributes.
        const flagDefs = flagDefsOf(note.flags);
        const flagTag = flagDefs.find(f => f.meiTag)?.meiTag;
        const nc = doc.createElementNS('http://www.music-encoding.org/ns/mei', annotations.elementName.nc.get(note.uuid) || flagTag || noteRule.tag);
        nc.setAttribute('xml:id', idPrefix + note.uuid);

        const isConnectionGap = isGroupBreakGap(neumeData.nonSpaced, gIndex, nIndex);

        // Find custom attribute name mappings for curve/con rules to perform proper conditional checks
        // Addressed by name (curve / con), not by position, so users can reorder rules.
        const liquescentRule = noteRule.attributes.find(a => a.name === 'curve') || noteRule.attributes[2];
        const connectionRule = noteRule.attributes.find(a => a.name === 'con') || noteRule.attributes[3];
        const liquescentAttrName = liquescentRule?.name || 'curve';
        const connectionAttrName = connectionRule?.name || 'con';
        const connectionGapValue = connectionRule?.value || 'g';

        const fields = resolveNoteFields(note, isConnectionGap, connectionGapValue);

        applyAttributes(nc, noteRule, fields, (ruleName) => {
          if (ruleName === liquescentAttrName && (conformant || !note.liquescent || nc.tagName === profile.entities.liquescent.tag)) {
            return ''; // Omit liquescent attribute if not liquescent or tag is liquescent
          }
          if (ruleName === connectionAttrName && !isConnectionGap) {
            return ''; // Omit connection attribute if not at connection gap
          }
          return null; // Keep resolved default
        });

        const pitch = note.octave * 7 + (baseNoteIndexes[note.base] ?? 0);
        if (contourLine) {
          // The notes of an adiastematic line were typed as a contour; the stored pitches are not read from the manuscript.
          nc.removeAttribute('pname');
          nc.removeAttribute('oct');
          if (previousPitch !== null) nc.setAttribute('intm', pitch > previousPitch ? 'u' : pitch < previousPitch ? 'd' : 's');
        }
        previousPitch = pitch;

        for (const fd of flagDefs) applyRuleAttributes(nc, fd.mei);
        if (conformant && STEM_UP[note.noteType] !== undefined) {
          // structure.stem. Neume notation: `nc/@tilt` n or s (direction of the pen stroke). Mensural notation has no tilt on a note;
          // a note head with a stroke up or down is a plica (MEI 5.0 `<plica dir>`, drawn by Verovio as stems at the sides of the note
          // head). See MEI-EXPORT-STRUCTURE.md, "Note heads with a stem".
          const stem = structure.stem;
          const value = (STEM_UP[note.noteType] ? stem.up : stem.down).trim();
          const attr = stem.attribute.trim();
          if (stem.form === 'element' && stem.element.trim()) {
            const el = doc.createElementNS('http://www.music-encoding.org/ns/mei', stem.element.trim());
            if (attr && value) el.setAttribute(attr, value);
            nc.appendChild(el);
          } else if (stem.form === 'attribute' && attr && value) {
            nc.setAttribute(attr, value);
          }
        }

        // Pattern rule: the rule's nc entry for this note position (never pname/oct).
        applyRuleAttributes(nc, patternRule?.nc[flatIndex]);
        applyAnnotationAttrs(nc, mergedAttrs(annotations.nc.get(note.uuid), note.meiAttrs));
        flatIndex++;

        for (const key of ornaments) {
          const ornamentRule = profile.entities[key];
          if (ornamentRule.enabled) nc.appendChild(doc.createElementNS('http://www.music-encoding.org/ns/mei', ornamentRule.tag));
        }

        noteTargetParent.appendChild(nc);
        if (!music.firstNote) music.firstNote = nc;
      }
      if (group.el) {
        // A group of one note, written only with several notes: the note stands in its place.
        const only = group.el.children.length === 1 ? group.el.children[0] : null;
        if (groupMode === 'several' && only) group.el.replaceWith(only);
        if (!unitFirst) unitFirst = groupMode === 'several' && only ? only : group.el;
      } else if (!unitFirst && !neumeEl) {
        unitFirst = music.firstNote && music.firstNote.parentElement ? topOf(music.firstNote, targetParent) : null;
      }
    }

    if (accidsBefore.length || accidsAfter.length) {
      const holder = neumeEl && neumeEl.parentNode ? neumeEl.parentNode : parentElement;
      for (const a of accidsBefore) holder.insertBefore(a, neumeEl && neumeEl.parentNode === holder ? neumeEl : null);
      const next = neumeEl && neumeEl.parentNode === holder ? neumeEl.nextSibling : null;
      for (const a of accidsAfter) holder.insertBefore(a, next);
    }
    // A unit that held only accidentals or no note at all is not a neume.
    let unitEl: Element | null = null;
    if (neumeEl && neumeEl.childNodes.length === 0 && neumeEl.parentNode) neumeEl.parentNode.removeChild(neumeEl);
    else {
      // A neume of one element, written only with several (premensural: a ligature of one note): the element stands in its place.
      if (neumeEl && unitNeumeMode === 'several' && neumeEl.children.length === 1) {
        const only = neumeEl.children[0];
        neumeEl.replaceWith(only);
        neumeEl = only;
      }
      neumeElements[sIndex] = neumeEl;
      unitEl = neumeEl;
    }
    if (!music.first) music.first = unitEl ?? unitFirst;
  }
}

/** The ancestor of `el` (or `el` itself) that is a child of `container`: a note inside its wrappers is represented by the outermost one. */
function topOf(el: Element, container: Element): Element {
  let e = el;
  while (e.parentElement && e.parentElement !== container) e = e.parentElement;
  return e;
}
