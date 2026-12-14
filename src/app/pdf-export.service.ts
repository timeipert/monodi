import { getSpreadVoices } from './notes/voice-spread-prefs';
import { Injectable, NgZone } from '@angular/core';
import { jsPDF } from 'jspdf';
import * as VM from './types/model';
import { Document, ProjectSettings, Source } from './api.service';
import { embeddedFamily, registerEmbeddedFont } from './pdf-font';
import { PRINT_PDF_DEFAULTS, pdfPageFormat } from './pdf-defaults';
import { layoutPdfLine } from './pdf-layout';
import { sanitizeNotationColor } from './notation-color';
import { ClefDisplayMode, sanitizeClefDisplayMode, shouldShowClef } from './clef-policy';
import { commentSignature, joinSignatures, commentLemma, commentStartIndex, commentType, apparatusComments, isMiSignComment, miSignNoteUuids, printableComments, treeRepeatsLemma, treeStartsWithBracket, treeStartsWithTextedNotes } from './comment-lemma';
import { paratextSpacing } from './print/paratext-spacing';
import { resolvePrintOptions } from './print/print-options';
import { layoutSignature } from './print/signature';
import { chapterQrAddress, qrAddress, qrRuns } from './print/qr-code';
import { shiftVersoPages } from './print/facing-pages';
import { LeadItem, PageBox, atPageTop, needsBreak, systemsToKeep } from './print/keep';
import { UNIT_CHAPTER, SeeNote, arrangeChapter, chapterKeyFn } from './print/arrange';
import { chapterize } from './print/chapters';
import { relationFields } from './relations/relations';
import { formatFolioLabel, sanitizeFolioPrefixMode, usesFolioPrefix } from './folio-label';
import { genreOf, headlineText as buildHeadline, inlineMetadataItems, metadataFieldValue } from './document-metadata';
import { getCategoryDetails } from './comment/comment-categories';
import { documentBlocks, printedParts } from './print/document-blocks';
import { HeadingPart, headingParts } from './print/doc-heading';
import { CapsMode, TextStyle, capsModeFor, isAllCaps, smallCapsRuns, styledLyric } from './print/text-style';
import { typo } from './print/typography';
import { SyllableGeometry, isEmptySyllable, syllableGeometry } from './print/notation-geometry';
import { drawGClef, drawStaff, drawSyllableNotation, RGB } from './print/notation-draw';
import { Box, TreeKit, layoutCommentTree } from './print/comment-tree-layout';
import { FontStyle, TextKit, breakLines, drawLines, linesWidth, linkReferences } from './print/rich-text';
import { MdBlock, MdInline, parseMarkdown, safeHref } from './print/markdown';
import { withCaretSuperscript } from './print/caret-superscript';
import { withDrawnGlyphs } from './print/drawn-glyphs';
import { ligatureWordSet, withLigatures } from './print/ligatures';
import { START_LINK, documentStarts, expandPageReferences } from './print/page-references';
import { MarginAnchor, extractMarginAnchors, hasMarginAnchors } from './print/margin-labels';
import { GLYPH_EXPANSION, MdLine, SPACE_SHRINK, SPACE_STRETCH, SUP_RISE, SUP_SIZE, layoutInlines, lineWidth } from './print/markdown-layout';
import { hyphenateWord, loadHyphenation } from './print/hyphenate';
import { printLabels } from './print/labels';
import { LoadedImage, loadImage } from './print/image-loader';
import { sourceDescription } from './source-description';
import { buildNotationDoc, NotationDoc, notationNotes } from './notation-doc';
import { readSetup } from './notation-set';
import { drawEquivalents, drawNeumeTree, drawNotes, drawStrips, drawSubheading, NotationHost } from './print/notation-doc-draw';
import { hasSpecialSign, parseTreeCode } from '@monodi/core';
import { loadStripPictures } from './print/notation-doc-images';
import { loadStripImages } from './notation-strip-images';
import { TitleTemplate } from './print/title-page';
import { drawCover } from './print/cover-draw';
import { FieldJob, makeLookup } from './print/fields';

/** Internal-unit width of an injected clef (same as NotesComponent.CLEF_WIDTH). */
/** Grey level of the brackets in the apparatus. */
const PDF_APPARATUS_BRACKET = 50;
/** A signature set before the staff keeps at least this far from the page edge (pt). */
const PDF_SIGNATURE_PAGE_EDGE = 28;
const PDF_CLEF_WIDTH = 32;
/** Distance between the two strokes of a folio-change marker (pt). */
const PDF_MARKER_TICK_GAP = 2;
/** Gap below the last paratext baseline before the system starts (descender room). */
const PDF_PARATEXT_BELOW = 5;
/** Minimum room above the top staff line inside a system (raw SVG units). */
const PDF_MIN_HEADROOM_UNITS = 10;
/** Small-capital size relative to the text size. */
const SMALL_CAPS = 0.8;
/** Letter-spacing of a rubric set in capitals, in sizes (em): about 6 %, what a typesetter gives capitals. */
const RUBRIC_CAPS_TRACKING = 0.06;
/** Comment corner marks: grey, thin, small. */
const PDF_CORNER_GREY = 140;
/** Light grey of keys / labels in front matter and tables. */
const PDF_KEY_GREY = 150;
/** Title page: size of the title. */
const PDF_TITLE_PAGE_SIZE = 22;
const PDF_CORNER_WIDTH = 0.5;
const PDF_CORNER_LEG = 3;
const PDF_CORNER_FOOT = 3;
/** Text edge relative to the staff start (print edition: 89.1 - 83.7 pt). */
const PDF_TEXT_INSET = 5.4;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface PdfMeasuredPart {
  /** The model part this entry prints. */
  lp: VM.LinePart;
  /** Notation of a syllable (null for markers). */
  geom: SyllableGeometry | null;
  /** Raw height of one voice's staff block (further voices are stacked). */
  voiceStep: number;
  isMarker: boolean;
  txt: string;
  secHeight: number;
  /** Height without the lyric zone under the staff (systems that carry no text). */
  secHeightBare?: number;
  finalSecWidth: number;
  width: number;
  hasClef: boolean;
  /** Folio change only: its label and the label's width in pt (not part of `width`). */
  folioLabel?: string;
  labelWidth?: number;
  /** Extra space (pt) the syllable text must move down to clear ledger lines below the staff. */
  belowExtra?: number;
  /** SVG width in pt (the lyric width may widen the part beyond it). */
  svgWidth: number;
  /** Raw SVG units of the 30 above the top staff line that this part does not need. */
  trimUnits?: number;
  /** Raw SVG y that sits at the top edge of the SVG (20 - top padding; 10 in the standard layout). */
  rawTop?: number;
  /** Left edge of the lyric relative to the part (pt): it starts at the first note head, not at the staff start / clef. */
  lyricShift: number;
  /** Width of the lyric in pt (0 without lyric). */
  lyricWidth: number;
  /** Lyric set in small capitals (all-caps syllables as in the printed edition, or by the status style). */
  smallCaps?: CapsMode;
}

/** One document to print: its metadata, transcription and (for the running head) its source. */
export interface PdfDocJob {
  document: Document;
  cont: VM.RootContainer;
  source: Source | null;
  sigle: string;
}

/** Framed number before each document of a multi-document print: the running number within
 *  its manuscript (chapter), or nothing. */
export type PdfBoxLabel = 'number' | 'none';

export interface PdfExportOptions {
  settings: ProjectSettings | null;
  /** A title page (always present for several documents). */
  titlePage: boolean;
  /** Metadata: a table on the title page (one document) / a line under each document's title. */
  includeMetadata: boolean;
  /** The collected critical apparatus. */
  apparatus: boolean;
  /** The sources' Markdown descriptions, appended after the editions and the apparatus. */
  sourceDescriptions?: boolean;
  /** The notation documentation of each manuscript (neume table with its signs, strips of the lines they stand in), after the source descriptions. */
  notationDocumentation?: boolean;
  /** The neume tree of each manuscript in the notation documentation (needs `notationDocumentation`). */
  neumeTree?: boolean;
  /**
   * Cross-references are links (a PDF for the screen, not for print): the bracket of a comment leads to its entry in the critical
   * apparatus and back, the signature of an entry to its section, the framed number of a document to the document, a row of the
   * contents and the page references of a manuscript to their page. They look like the text around them: no underline, no colour.
   * Default: no.
   */
  internalLinks?: boolean;
  /** Several documents: the contents table on the title page (needs a title page). Default: yes. */
  contents?: boolean;
  /** Several documents: every document starts on a new page. Default: no — they run on in one flow. */
  newPagePerDocument?: boolean;
  /** The framed running number in the left margin (default: shown). */
  boxLabel?: PdfBoxLabel;
  /** Documents that belong together stand together: a unit as one block, a related document (the primary chant of a trope) behind its trope, numbered 1P. Default: yes. */
  arrangeRelated?: boolean;
  /** Where a related document stands: 'block' (default) in a section behind the others, as the printed volume sets it, or 'behind' directly behind its trope. */
  relatedAt?: 'block' | 'behind';
  /** Override of the configured page format ('a4', 'cm' = 21 x 27 cm, ...). */
  pageFormat?: string;
  /** Title of a multi-document print (title page). */
  title?: string;
  /** A cover before everything else, set from a template with placeholders. `group`: what the volume is called when a print is split. */
  cover?: { template: TitleTemplate; group?: string; groupField?: string; groupParts?: string[] };
  /** Further pages behind the cover, each set from a template like it: a series page, the title page of a printed volume, the imprint (publisher, copyright, funding). */
  coverPages?: { template: TitleTemplate; group?: string }[];
  /**
   * Parts of running text set from Markdown, as a printed volume has them: `front` stand behind the contents and before the
   * edition (notes on using the volume, introduction), `back` behind all other parts (list of literature, indexes). Each is a
   * part of its own: its title as heading (a part page in the volume style), in the contents and in the running head.
   */
  textParts?: { front?: PdfTextPart[]; report?: PdfTextPart[]; back?: PdfTextPart[] };
  /** The cover and the title page / contents count as pages: the edition begins at page 3, as in a printed volume. Default: the edition is numbered from 1. */
  countFrontPages?: boolean;
  /** 'save' (default) starts the download; 'blob' hands the PDF back in the stats (volumes that are zipped, the cover preview); 'none' only draws (the SVG renderer reads the drawing calls and needs no file). */
  output?: 'save' | 'blob' | 'none';
  /** The document's own heading (title, metadata line) at its start. Default: yes. The SVG renderer leaves it out: a page that shows the picture has the title already. */
  heading?: boolean;
  /** The running head (source line and rule) on every page. Default: yes. The SVG renderer leaves it out. */
  runningHead?: boolean;
  /**
   * An identification line in the foot margin of every page of the edition (small, grey; see `print/export-presets.ts`,
   * `footerText`), with "page n / m" at the right edge if `pageNumbers`. It comes after the setting `pdfDraftStamp`, which stays
   * in the same line if set. Default: none.
   */
  footer?: { text: string; pageNumbers?: boolean };
  /** One page of exactly this size in pt instead of the configured format (the SVG renderer asks for a tall page so that a chant stays in one piece). */
  pageSizePt?: [number, number];
  /** Lets the caller wrap the jsPDF document, for example to record its drawing calls (see print/svg-recorder.ts). */
  wrapDocument?: (doc: jsPDF) => jsPDF;
  fileName?: string;
  onProgress?: (message: string, done: number, total: number) => void;
}

/** A part of running text in a print (see `PdfExportOptions.textParts`). */
export interface PdfTextPart {
  title: string;
  markdown: string;
  /**
   * A register (index) set in 2 or 3 columns: the paragraphs at its head stay across the page, everything from the first other
   * block (heading, list, table) runs in that many columns in smaller type; list entries are ragged with hanging lines.
   * 1: the same type, but one column across the whole page, for tables of many columns (a concordance of manuscripts).
   */
  columns?: 1 | 2 | 3;
  /**
   * With the setting `pdfRectoStarts`: false lets this part follow the one before it on the next page, even when that is a
   * left-hand page (default: every text part starts on a right-hand page).
   */
  recto?: boolean;
}

/** The parts behind the edition and their order (setting `pdfPartOrder`); the default is the order of the dialog's options. */
export type PdfPartKey = 'apparatus' | 'descriptions' | 'notation';
export const DEFAULT_PART_ORDER: PdfPartKey[] = ['apparatus', 'descriptions', 'notation'];

/** The order of the parts behind the edition: the setting's keys first (unknown ones dropped), the missing ones after them. */
export function partOrder(raw: unknown): PdfPartKey[] {
  const own = Array.isArray(raw) ? raw.filter((k): k is PdfPartKey => (DEFAULT_PART_ORDER as string[]).includes(k)) : [];
  return [...new Set([...own, ...DEFAULT_PART_ORDER])];
}

/** A field of a source as the print reads it: a standard field, else a custom one (`custom` after an import). */
export function sourceFieldText(src: any, key: string): string {
  if (!src || !key) return '';
  const v = src[key] ?? src.custom?.[key];
  return v === undefined || v === null ? '' : String(v).trim();
}

export interface PdfExportStats {
  clefs: number;
  systems: number;
  pages: number;
  /** Documents in print order with the page (edition numbering) they start on. */
  documents: { id: string; page: number }[];
  /** Page of the critical apparatus, 0 if there is none. */
  apparatusPage: number;
  /** Page of the source descriptions, 0 if there are none. */
  descriptionPage: number;
  /** Page of the notation documentation, 0 if there is none. */
  notationPage?: number;
  /** What could not be shown in it (strips without an image, …). */
  notationProblems?: string[];
  /** Lines of the contents table: "ID | incipit | genre", page. */
  outline: { label: string; page: number; depth: number }[];
  /** Pages in front of the edition: the cover and the title page / contents (the contents may take several). */
  frontPages?: number;
  /** With `internalLinks`: how many links inside the PDF were made (cross-references, contents rows, page references). */
  links?: number;
  /** With `pdfDocumentQr`: how many QR codes were drawn (one per document of the edition that has what the address template needs). */
  qrCodes?: number;
  /** With `pdfDocumentQr`: how many documents of the edition got no code because they lack a value the address template names (`{uuid}`, `{field:<name>}`). */
  qrSkipped?: number;
  /** The documents counted in `qrSkipped`, by document ID (the id in the workspace if the document has none), in print order. */
  qrSkippedDocuments?: string[];
  /** With `pdfChapterQr`: how many chapter headings got a code (one per chapter whose documents give the address template a value). */
  chapterQrCodes?: number;
  /** With `pdfChapterQr`: how many chapters got no code because none of their documents has a value the address template names. */
  chapterQrSkipped?: number;
  /** The chapters counted in `chapterQrSkipped`, by the siglum of their first manuscript (the chapter title if it has none), in print order. */
  chapterQrSkippedChapters?: string[];
  /** Page references `{{page:<document>}}` of the text parts: how many got a page, and the documents that could not be found (see print/page-references.ts). */
  pageReferences?: { resolved: number; missing: string[] };
  /**
   * How well the justified text came out (running text in columns). `lines`: the justified lines (not the last of a paragraph).
   * Each line has a stretch ratio r: the room it had to take up (or give back), as a multiple of what its spaces and letters
   * may give by the rules of the line breaker (a space grows by half and shrinks by a third of its width, the letters of a word
   * are drawn up to 2 % wider or narrower for r = 1; see `print/markdown-layout.ts`). `loose`: lines with r above 1, `ragged`:
   * lines with r above 2.5, left unjustified because closing them up would have looked worse, `shrunk`: lines set tighter than
   * natural, `hyphenated`: lines that end in a hyphen, `meanSquare`: the mean of r squared with r kept between -1 and 3
   * (0 = every line fits at its natural width; smaller is better).
   */
  justification?: { lines: number; loose: number; ragged: number; shrunk: number; hyphenated: number; meanSquare: number };
  /** The PDF itself when `output` was 'blob'. */
  blob?: Blob;
  /** Where the time went (ms): render, measure, svg (drawing the notes), apparatus, save, total. */
  timings: { [phase: string]: number };
  /** Where things landed (physical page numbers) — the tests check the page-break rules with it. */
  placement: {
    /** Per document: page of its first heading item and page of its first system. */
    documents: { job: number; head: number; firstSystem: number }[];
    /** Per line of notes (Zeile): the page of each of its systems. */
    lines: { job: number; pages: number[]; /** page of the rubrics/headings queued in front of it (0 if none) */ leadPage: number }[];
    /** Per document in the apparatus: page of its heading items and of its first entry. */
    apparatus: { job: number; head: number; entry: number }[];
  };
}

@Injectable({ providedIn: 'root' })
export class PdfExportService {
  lastStats: PdfExportStats = { clefs: 0, systems: 0, pages: 0, documents: [], apparatusPage: 0, descriptionPage: 0, outline: [], timings: {}, placement: { documents: [], lines: [], apparatus: [] } };

  constructor(private zone: NgZone) {}


  /**
   * Measures the printed parts of a line straight from the model (no DOM): syllable geometry
   * from the drawables, lyric widths in the PDF font, marker widths. The vertical numbers keep
   * the conventions of the edition view (raw top 10, 65 + 10 + bottom padding per voice).
   */
  private measureLineParts(zeile: VM.ZeileContainer, c: {
    doc: jsPDF; fontFamily: string; pdfFontSize: number; SCALE: number; extraSyllableSpacing: number;
    textOffset: number; clefMode: ClefDisplayMode; firstSyllableUuid: string | null;
    /** Case style of the section's status (upper/lower case are applied here; small capitals in the layout loop). */
    textStyle?: TextStyle;
    /** Leave out syllables with neither text nor notes (they would only leave gaps). */
    skipEmpty?: boolean;
    /** Syllables a comment starts or ends on: never left out, even when empty (the comment would lose its bracket). */
    keepUuids?: Set<string>;
    /** Turns the typed folio label into the printed one. */
    formatFolio: (label: string) => string;
  }): PdfMeasuredPart[] {
    const { doc, fontFamily, pdfFontSize, SCALE } = c;
    const adiastematic = zeile.notation === 'adiastematic';
    const children = zeile.children || [];
    const out: PdfMeasuredPart[] = [];
    // a line made only of empty syllables keeps them (nothing else would be left to draw)
    const skipEmpty = !!c.skipEmpty && children.some((p) => p.kind === 'Syllable' && !isEmptySyllable(p));
    children.forEach((lp, idx) => {
      if (lp.kind === 'LineChange' || lp.kind === 'FolioChange') {
        // gap, [second tick], gap + 2 — the folio label is placed by the layout loop
        let width = 3 + 3 + 2;
        let folioLabel: string | undefined;
        let labelWidth = 0;
        if (lp.kind === 'FolioChange') {
          width += PDF_MARKER_TICK_GAP;
          folioLabel = c.formatFolio((lp.text || '').trim()) || undefined;
          if (folioLabel) {
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(pdfFontSize * 0.85);
            labelWidth = doc.getTextWidth(folioLabel);
            doc.setFontSize(pdfFontSize);
          }
        }
        out.push({ lp, geom: null, voiceStep: 0, isMarker: true, txt: '', secHeight: 0, finalSecWidth: width, width, svgWidth: 0, hasClef: false, folioLabel, labelWidth, lyricShift: 0, lyricWidth: 0 });
        return;
      }
      if (lp.kind !== 'Syllable') return;
      if (skipEmpty && isEmptySyllable(lp) && lp.uuid !== c.firstSyllableUuid && !c.keepUuids?.has(lp.uuid)) return;
      const showClef = !adiastematic && (lp.uuid === c.firstSyllableUuid || shouldShowClef(c.clefMode, {
        firstInDocument: false, firstInZeile: idx === 0, afterLineChange: idx > 0 && children[idx - 1].kind === 'LineChange', wrapStart: false,
      }));
      const geom = syllableGeometry(lp, { showClef, adiastematic, spreadVoices: getSpreadVoices() });
      const voiceHeights = geom.voices.map((_, v) => 65 + 10 + Math.max(16, Math.ceil((geom.lowest[v] || 0) + 2 - 85)));
      const secHeight = voiceHeights.reduce((a, b) => a + b, 0) * SCALE;
      // the same without the lyric zone under the staff: for systems that carry no text at all
      const secHeightBare = geom.voices.reduce((acc, _, v) => acc + 65 + 10 + Math.max(4, Math.ceil((geom.lowest[v] || 0) + 2 - 85)), 0) * SCALE;
      const svgWidth = geom.widthUnits * SCALE;

      let txt = (lp.text || '').trim();
      let textWidth = 0;
      if (txt && txt !== 'X' && txt !== '...' && txt !== '<...>') {
        txt = styledLyric(txt.replace(/-$/, '\u2013'), c.textStyle);   // the printed edition marks a syllable break with an en dash
        doc.setFontSize(pdfFontSize);
        doc.setFont(fontFamily, 'normal');
        textWidth = doc.getTextWidth(txt);
      } else {
        txt = '';
      }
      // the lyric starts at the first note head (right of the clef)
      let lyricShift = geom.shiftUnits >= 0 ? Math.max(0, geom.shiftUnits - 0.5) * SCALE : 0;
      // a syllable without text keeps the gap a lyric would give it, so that text-less chants set like texted ones
      const finalSecWidth = Math.max(svgWidth + (skipEmpty && !txt ? c.extraSyllableSpacing : 0), lyricShift + textWidth + c.extraSyllableSpacing - 12 * SCALE);
      // an ellipsis between two stretches of staff ("PO– SU– ISTI … AL– LE–") stands in the middle of its gap, level with the
      // ends of the staves, not at the left of it
      if (txt && /^[\u2026.]+$/.test(txt) && lp.syllableType === 'WithoutNotes') lyricShift = Math.max(0, (finalSecWidth - textWidth) / 2);

      // room above the top staff line that is actually needed (negative trim = very high notes)
      let trimUnits = 0;
      if (geom.voices.length === 1) {
        const headroom = Math.max(PDF_MIN_HEADROOM_UNITS, 40 - geom.minTop + 3);
        trimUnits = 30 - headroom;
      }
      // ledger lines below the staff must not run into the lyric
      let belowExtra = 0;
      if (geom.lowestLedger > 80) {
        const clearTop = SCALE * (geom.lowestLedger - 10 + 5);
        const textTop = secHeight + c.textOffset - pdfFontSize * 0.7;
        belowExtra = Math.max(0, clearTop - textTop);
      }
      out.push({
        lp, geom, voiceStep: voiceHeights[0] || 91, isMarker: false, txt, secHeight, secHeightBare, finalSecWidth, width: finalSecWidth, svgWidth,
        hasClef: geom.showClef, belowExtra, trimUnits, rawTop: 10, lyricShift, lyricWidth: textWidth,
      });
    });
    return out;
  }

  /** Width of a lyric in pt; all-caps syllables are measured as small capitals. */
  private lyricWidth(doc: jsPDF, fontFamily: string, txt: string, fs: number, caps?: CapsMode): number {
    doc.setFont(fontFamily, 'normal');
    if (!caps) { doc.setFontSize(fs); return doc.getTextWidth(txt); }
    let w = 0;
    for (const r of smallCapsRuns(txt, caps)) { doc.setFontSize(r.big ? fs : fs * SMALL_CAPS); w += doc.getTextWidth(r.text); }
    doc.setFontSize(fs);
    return w;
  }

  private drawLyric(doc: jsPDF, fontFamily: string, txt: string, x: number, y: number, fs: number, caps?: CapsMode): void {
    doc.setFont(fontFamily, 'normal');
    if (!caps) { doc.setFontSize(fs); doc.text(txt, x, y); return; }
    let cx = x;
    for (const r of smallCapsRuns(txt, caps)) {
      doc.setFontSize(r.big ? fs : fs * SMALL_CAPS);
      doc.text(r.text, cx, y);
      cx += doc.getTextWidth(r.text);
    }
    doc.setFontSize(fs);
  }

  /**
   * Typesets one or several documents into one PDF like the printed edition. One document:
   * optional title page with metadata, then the edition and its apparatus. Several documents:
   * title page with a contents table (ID, incipit, genre), each document starting on a new
   * page, and one collected apparatus that is divided by document.
   */
  async exportDocuments(jobs: PdfDocJob[], opts: PdfExportOptions): Promise<PdfExportStats> {
    // Outside Angular's zone: every promise and timer that finishes inside it would trigger a
    // change detection of the whole page behind the dialog — thousands of them while drawing.
    // Progress is reported back into the zone so the dialog still updates.
    const inZoneOpts: PdfExportOptions = { ...opts, onProgress: opts.onProgress ? (m, d, t) => this.zone.run(() => opts.onProgress!(m, d, t)) : undefined };
    return this.zone.runOutsideAngular(() => this.exportInner(jobs, inZoneOpts));
  }

  /** The jsPDF document in the page format and font of the settings. */
  private async newDocument(opts: Pick<PdfExportOptions, 'settings' | 'pageFormat' | 'pageSizePt' | 'wrapDocument'>): Promise<{ doc: jsPDF; s: any; fontFamily: string }> {
    const s: any = { ...(opts.settings || {}), ...(opts.pageFormat ? { pdfFormat: opts.pageFormat, pdfOrientation: 'portrait' } : {}) };
    const real = new jsPDF({ unit: 'pt', format: opts.pageSizePt ?? pdfPageFormat(s.pdfFormat), orientation: (s.pdfOrientation || 'portrait'), compress: true });
    // ff fi fl ffi ffl as ligatures (the "setter"), fb fh fj fk only in the words of the setting `pdfLigatureWords` and of the built-in list, Th at the
    // start of a word; not for the figures (SVG), whose fonts are those of the viewer
    // `59^CM`: CM raised; ⟨ ⟩ ⌞ ⌟ ◌, which the text fonts lack, drawn as strokes
    const doc = withCaretSuperscript(withDrawnGlyphs(opts.wrapDocument ? opts.wrapDocument(real) : withLigatures(real, ligatureWordSet(s.pdfLigatureWords))));
    const fontSetting: string = s.pdfFontFamily || PRINT_PDF_DEFAULTS.pdfFontFamily;
    const fontFamily = embeddedFamily(fontSetting) || fontSetting;
    if (embeddedFamily(fontFamily)) await registerEmbeddedFont(doc, fontFamily);
    return { doc, s, fontFamily };
  }

  /** The cover alone as a one-page PDF: what the cover editor shows. Reports what does not fit and which placeholders are unknown. */
  async renderCover(jobs: FieldJob[], opts: Pick<PdfExportOptions, 'settings' | 'pageFormat' | 'title' | 'cover'>): Promise<{ blob: Blob; overflow: boolean; unknown: string[] }> {
    if (!opts.cover) throw new Error('No cover');
    return this.zone.runOutsideAngular(async () => {
      const { doc, fontFamily } = await this.newDocument(opts);
      const lookup = makeLookup(jobs, opts.settings, opts.cover!.template.variables, { titel: opts.title, gruppe: opts.cover!.group, gruppenfeld: opts.cover!.groupField, gruppenteile: opts.cover!.groupParts });
      const layout = drawCover(doc, opts.cover!.template, lookup, fontFamily);
      return { blob: doc.output('blob'), overflow: layout.overflow, unknown: layout.unknown };
    });
  }

  private async exportInner(jobsIn: PdfDocJob[], opts: PdfExportOptions): Promise<PdfExportStats> {
    if (!jobsIn.length && !opts.textParts?.front?.length) throw new Error('Nothing to print');   // without documents the front text parts are the print
    // Documents of one manuscript belong together: each manuscript is a chapter (stable by first appearance).
    const sourceKeyOf = (j: PdfDocJob): string => (j.source as any)?.id ?? (j.sigle || (j.source as any)?.quellensigle || '');
    // Several manuscripts can form one chapter (the printed volume II-2 sets "11. Bamberg | Ba 12 | Ba 45"): the setting
    // `pdfChapterGroupField` names a source field, manuscripts with the same value in it share a chapter.
    const groupField = String((opts.settings as any)?.pdfChapterGroupField || '').trim();
    const chapterKeyOf = (j: PdfDocJob): string => (groupField && sourceFieldText(j.source, groupField)) || sourceKeyOf(j);
    // A unit (a play) is a chapter of its own, as a manuscript is; the descriptions, notation and folio labels below still go by manuscript.
    const arranging = opts.arrangeRelated !== false;
    const { items: jobs, chapterNo, chapterFirst, labels, sections, units, see, keys: chapterKeys, count: chapterCount } = chapterize(
      jobsIn,
      arranging ? chapterKeyFn(jobsIn, (j) => j.document, chapterKeyOf, opts.settings) : chapterKeyOf,
      arranging ? (items) => arrangeChapter(items, (j) => j.document, opts.settings, opts.relatedAt ?? 'block') : undefined,
    );
    const stats: PdfExportStats = { clefs: 0, systems: 0, pages: 0, documents: [], apparatusPage: 0, descriptionPage: 0, outline: [], timings: {}, placement: { documents: [], lines: [], apparatus: [] } };
    const t0 = performance.now();
    /** Adds the time `fn` takes to the phase `name`. */
    const timedSync = <T>(name: string, fn: () => T): T => {
      const a = performance.now();
      try { return fn(); } finally { stats.timings[name] = (stats.timings[name] || 0) + (performance.now() - a); }
    };
    this.lastStats = stats;
    const multi = jobs.length > 1;

    try {
        const { doc, s, fontFamily } = await this.newDocument(opts);
        const {
          pdfMarginLeft, pdfMarginRight, pdfMarginTop, pdfMarginBottom, mirrorMargins, SCALE, pdfStaffSpacing, pdfBracketGap, pdfSyllableTextOffset,
          extraSyllableSpacing, pdfContinuationIndent, pdfFontSize, pdfSignaturSpace, pdfVerticalSpace, widowSlack, hideBareStaff,
          compactTextless, skipEmptySyllables, sectionReferences, statusTextStyles, titleFontSize, pdfTitleVerticalSpace, headerSource, metaFontSize, pdfMetadataVerticalSpace,
          pdfParatextFontSize, pdfParatextSpacing, pdfCommentStaffScale, pdfCommentFontSize, pdfCommentBlockGap, lemmaColumnMax,
          chapterHeadings, chapterNewPage, partStyle, contentsEdition, contentsApparatus, pdfShowPageNumbers, pdfPageNumberFontSize, pdfHeadlineFontSize,
          pdfHeadlineMetadataFields, bookmarks, docHeadingFields, docHeadingSeparator, boldAsSmallCaps, hyphenate,
        } = resolvePrintOptions(s);
        // Titles, metadata and paratexts share one left edge, set just inside the staff
        // start (print edition: staff at 83.7 pt, text at 89.1 pt).
        const textX = pdfMarginLeft + pdfSignaturSpace + PDF_TEXT_INSET;
        const notationColor = hexToRgb(sanitizeNotationColor(s.notationColor));

        const L = printLabels(s);
        let cursorY = pdfMarginTop;
        const pageHeight = doc.internal.pageSize.getHeight();
        const pageWidth = doc.internal.pageSize.getWidth();
        const printWidth = pageWidth - pdfMarginLeft - pdfMarginRight;
        const maxContentY = pageHeight - pdfMarginBottom;

        // Two-column text (the source descriptions, as in the printed volume): a full column goes on in the next one, then on a new page.
        // `count` columns (two as a rule, three for a register of short entries, `PdfTextPart.columns`); `col` is the one being filled.
        let mdCols: { w: number; gap: number; shift: number; col: number; count: number; top: number; firstEnd: number; limit?: number; last?: { after: number; h: number } } | null = null;
        let mdPageBreaks = 0;   // pages added by checkPageOverflow: a dry run of balanced columns must not need any
        const checkPageOverflow = (neededHeight: number) => {
          if (cursorY + neededHeight > (mdCols?.limit ?? maxContentY)) {
            if (mdCols && mdCols.col < mdCols.count - 1) {
              mdCols.firstEnd = Math.max(mdCols.firstEnd, cursorY);   // the longest of the finished columns
              mdCols.col++;
              mdCols.shift = mdCols.col * (mdCols.w + mdCols.gap);
              cursorY = mdCols.top;
              return;
            }
            mdPageBreaks++;
            doc.addPage();
            cursorY = pdfMarginTop;
            if (mdCols) {
              mdCols.col = 0; mdCols.shift = 0; mdCols.top = pdfMarginTop;
              mdCols.firstEnd = 0;   // the columns of the page before do not count for where the text on this one ends
              // the last page of a text whose columns are balanced (see `balancedTail` in drawMdVolume) ends higher
              mdCols.limit = mdCols.last && mdPageBreaks === mdCols.last.after ? pdfMarginTop + mdCols.last.h : undefined;
            }
          }
        };


        const clefMode: ClefDisplayMode = sanitizeClefDisplayMode(s.clefDisplayMode);
        const useTitlePage = opts.titlePage;
        // The cover (if any) is page 1, the title page / contents follow it; the edition starts behind them.
        const extraCovers = opts.coverPages ?? [];
        const coverPages = (opts.cover ? 1 : 0) + extraCovers.length;
        let titlePageCount = coverPages + (useTitlePage ? 1 : 0);
        for (let i = 0; i < titlePageCount; i++) doc.addPage();
        // `pdfRectoStarts` (facing pages): the first part behind the front pages starts on a right-hand (odd) page. If the front pages
        // end on a right-hand one, a blank page is kept behind them (`trailingBlank`); the contents table, which grows into further front
        // pages, puts its pages before it and takes it away again when the count comes out odd (see "Facing pages" below).
        const rectoStarts = !!s.pdfRectoStarts && !!mirrorMargins;
        let trailingBlank = 0;
        if (rectoStarts && titlePageCount % 2 === 1) { doc.addPage(); titlePageCount++; trailingBlank = 1; }
        cursorY = pdfMarginTop;
        // Page numbers shown: the edition from 1, or — counting the front pages — behind them (fixed from the start; a
        // contents table that grows into further pages cannot move what is already recorded).
        const numberOffset = opts.countFrontPages ? titlePageCount : 0;
        const editionPage = () => doc.getNumberOfPages() - titlePageCount + numberOffset;
        // The contents table may grow into further title pages at the end; they push every recorded page number on.
        const initialTitlePages = titlePageCount;
        const pageShift = () => titlePageCount - initialTitlePages;
        const docEntries: { job: number; page: number }[] = [];
        const docStart: number[] = [];   // physical page on which each document starts
        const apparatusSpans: { job: number; from: number }[] = [];
        const apparatusOutline: { label: string; depth: number; job: number; page: number }[] = [];
        let apparatusStarted = false;
        let apparatusPage = 0;
        const titleOf = (j: PdfDocJob) => metadataFieldValue(j.document, headerSource) || j.document.textinitium || 'New Document';
        const sourceLineOf = (j: PdfDocJob): string => {
          const src: any = j.source || {};
          return [src.bibliotheksort || src.herkunftsort, src.bibliothek, src.bibliothekssignatur]
            .map((v: any) => (v || '').toString().trim()).filter(Boolean).join(', ');
        };
        // Chapters: every manuscript has its own chapter (heading, running head, contents entry);
        // inside it the documents are numbered 1, 2, 3 … in the frame before each document.
        const boxTexts = labels;
        // Folio labels: a manuscript whose labels say "f." somewhere is foliated — all of its labels get it
        const folioMode = sanitizeFolioPrefixMode(s.pdfFolioPrefix);
        const foliated = new Map<string, boolean>();
        for (const j of jobs) {
          const labels = VM.getAllLineParts(j.cont).filter((p) => p.kind === 'FolioChange').map((p) => String((p as any).text || ''));
          const key = sourceKeyOf(j);
          foliated.set(key, (foliated.get(key) ?? false) || usesFolioPrefix(labels));
        }
        // a single document has no running number; the frame is for printed series only
        const showBox = jobs.length > 1 && s.pdfShowEditionBox !== false && (opts.boxLabel || 'number') !== 'none';
        const boxTextOf = (ji: number) => (showBox ? boxTexts[ji] : '');
        /** Draws the frame and its text inside the left margin: the text shrinks, then is cut off,
         *  before it could reach the heading. */
        const drawBoxAt = (label: string, x: number, baseline: number, fs: number, maxW = Infinity): number => {
          if (!label) return 0;
          let size = fs;
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(size);
          while (doc.getTextWidth(label) + 7 > maxW && size > 5.5) { size -= 0.5; doc.setFontSize(size); }
          let text = label;
          while (text.length > 1 && doc.getTextWidth(text) + 7 > maxW) text = text.slice(0, -1);
          if (text !== label) text = text.slice(0, -1) + '\u2026';
          const w = doc.getTextWidth(text) + 7;
          doc.setLineWidth(0.5);
          doc.setDrawColor(0, 0, 0);
          doc.setTextColor(0, 0, 0);
          doc.rect(x, baseline - fs * 0.82 - 2, w, fs + 4);
          doc.text(text, x + 3.5, baseline);
          linkPlace('doc:' + label, baseline - fs - 6);
          return w;
        };
        const drawBox = (label: string, baseline: number, fs: number): number => drawBoxAt(label, pdfMarginLeft, baseline, fs, textX - pdfMarginLeft - 5);
        /** Makes the frame just drawn at the left margin (`drawBox` with the same baseline and size) a link to `to`. */
        const linkBoxTo = (label: string, baseline: number, fs: number, to: string): void => {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(fs);
          if (label) linkArea(pdfMarginLeft, baseline - fs * 0.82 - 2, Math.min(doc.getTextWidth(label) + 7, textX - pdfMarginLeft - 5), fs + 4, to);
        };
        /** "2P siehe 1P": a related document that another one already shows, as the printed volume points to it — two frames and one word. */
        const drawSeeLine = (note: SeeNote): void => {
          const fs = pdfFontSize + 1;
          cursorY += pdfVerticalSpace + 6;
          const baseline = cursorY + fs;
          let x = pdfMarginLeft + drawBoxAt(note.label, pdfMarginLeft, baseline, fs) + 4;
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(fs);
          doc.setTextColor(0, 0, 0);
          doc.text('siehe', x, baseline);
          x += doc.getTextWidth('siehe') + 4;
          drawBoxAt(note.to, x, baseline, fs);
          doc.setFont(fontFamily, 'normal');
          doc.setTextColor(0, 0, 0);
          cursorY = baseline + fs * 0.5 + 6;
        };
        /** The title of the section of related documents ("Primary chants"): plain text at the text edge, no rule — the next heading follows without one. */
        /** Where the section of related documents ("Primary chants") starts in each chapter, for the references under the manuscript's heading. */
        const sectionPages = new Map<string, { title: string; page: number }>();
        const drawSectionTitle = (title: string): void => {
          const fs = pdfFontSize + 3;
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(fs);
          doc.setTextColor(0, 0, 0);
          cursorY += fs;
          doc.text(title, textX, cursorY);
          cursorY += fs * 1.6;
          suppressDocRule = true;
        };
        /**
         * A unit (a play) inside the manuscript's chapter (setting `pdfUnitsInChapter`): its title, then what the settings list about it
         * (`pdfUnitFields`, each the first value any document of the unit has), as the manuscript's data stand at the start of its chapter.
         */
        const unitFieldKey = relationFields(opts.settings as any).unitId;
        const unitDocsOf = (ji: number): Document[] => {
          const id = metadataFieldValue(jobs[ji].document, unitFieldKey).trim();
          return jobs.filter((j, k) => chapterKeys[k] === chapterKeys[ji] && metadataFieldValue(j.document, unitFieldKey).trim() === id).map((j) => j.document);
        };
        const firstValue = (docs: Document[], key: string): string => {
          for (const d of docs) { const v = metadataFieldValue(d, key).trim(); if (v) return v; }
          return '';
        };
        const unitTitleOf = (ji: number): string => {
          const titleKey = String((s as any).pdfUnitTitleField || '').trim();
          return (titleKey && firstValue(unitDocsOf(ji), titleKey)) || metadataFieldValue(jobs[ji].document, unitFieldKey).trim();
        };
        /** The first listed datum the unit has (the feast of a play): grey behind its title in the contents, where two plays of one manuscript have the same title. */
        const unitFirstValue = (ji: number): string => {
          const fields: { key: string }[] = Array.isArray((s as any).pdfUnitFields) ? (s as any).pdfUnitFields : [];
          for (const f of fields) { const v = firstValue(unitDocsOf(ji), f.key); if (v) return v; }
          return '';
        };
        const drawUnitBlock = (ji: number): void => {
          const docs = unitDocsOf(ji);
          const fields: { key: string; label?: string }[] = Array.isArray((s as any).pdfUnitFields) ? (s as any).pdfUnitFields : [];
          const rows = fields.map((f) => ({ label: String(f.label ?? ''), value: typo(firstValue(docs, f.key)) })).filter((r) => r.value);
          cursorY += 6;
          drawBoldLines(unitTitleOf(ji), textX, 12, textColumnW);
          cursorY += 6;
          if (rows.length) {
            const fsU = 9;
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(fsU);
            const labelW = Math.min(110, Math.max(...rows.map((r) => doc.getTextWidth(r.label))) + 10) * (rows.some((r) => r.label) ? 1 : 0);   // no label column when no datum has a label
            for (const r of rows) {
              const lines: string[] = doc.splitTextToSize(r.value, Math.max(60, textColumnW - labelW));
              if (r.label) {
                doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
                doc.text(r.label, textX, cursorY + fsU);
              }
              doc.setTextColor(0, 0, 0);
              lines.forEach((l, k) => doc.text(l, textX + labelW, cursorY + fsU + k * fsU * 1.3));
              cursorY += fsU * 1.3 * lines.length + 1.5;
            }
            cursorY += 3;
          }
          cursorY += 14;
          suppressDocRule = true;
        };
        /** Document ID -> label of its frame, for the references in the comments ("wie [4P]"). */
        const docRefs = new Map<string, string>();
        jobs.forEach((j, ji) => { const id = (j.document.dokumenten_id || '').trim(); if (id && boxTextOf(ji)) docRefs.set(id, boxTextOf(ji)); });
        const headOf = (ji: number): string => {
          const j = jobs[ji];
          const src: any = j.source || {};
          const siglum = (j.sigle || src.quellensigle || '').toString().trim();
          return [sourceLineOf(j), siglum].filter(Boolean).join(' | ')
            || buildHeadline(j.document, pdfHeadlineMetadataFields, opts.settings) || (j.document.dokumenten_id || '');
        };
        // The chapter's name: the setting `pdfChapterTitleField` names a source field (the place of origin, or a title of its
        // own); without it, or where that field is empty, the library's town as before.
        const chapterTitleField = String((s as any).pdfChapterTitleField || '').trim();
        const placeOf = (ji: number): string => {
          if (chapterKeys[ji].startsWith(UNIT_CHAPTER)) return chapterKeys[ji].slice(UNIT_CHAPTER.length);   // the chapter of a play is named by the play
          const src: any = jobs[ji].source || {};
          return (chapterTitleField && sourceFieldText(src, chapterTitleField)) || (src.bibliotheksort || src.herkunftsort || '').toString().trim();
        };
        const ownSiglumOf = (ji: number): string => ((jobs[ji].sigle || (jobs[ji].source as any)?.quellensigle || '') as string).toString().trim();
        // the manuscripts of each chapter, in order of appearance (one, unless `pdfChapterGroupField` joins several)
        const chapterMembers = new Map<string, number[]>();
        jobs.forEach((j, ji) => {
          const list = chapterMembers.get(chapterKeys[ji]) ?? chapterMembers.set(chapterKeys[ji], []).get(chapterKeys[ji])!;
          if (!list.some((k) => sourceKeyOf(jobs[k]) === sourceKeyOf(j))) list.push(ji);
        });
        const membersOf = (ji: number): number[] => (chapterKeys[ji].startsWith(UNIT_CHAPTER) ? [ji] : chapterMembers.get(chapterKeys[ji]) ?? [ji]);
        const siglumOf = (ji: number): string => membersOf(ji).map(ownSiglumOf).filter(Boolean).join(' | ');
        /** "1. Utrecht": the manuscript's number and place (the library's town). */
        /** Manuscripts get their own rows (contents, bookmarks): with several manuscripts, or — when the contents list only manuscripts — also with one. */
        const chapterRows = chapterCount > 1 || contentsEdition !== 'documents';
        const chapterTitleOf = (ji: number): string => (chapterCount > 1 ? chapterNo[ji] + '. ' : '') + (placeOf(ji) || siglumOf(ji) || headOf(ji));
        /** Contents / bookmark entry of a manuscript: "1. Utrecht | Ut 417". */
        /** One manuscript of a chapter (the parts that describe each manuscript on its own): "11. Bamberg | Ba 45". */
        const sourceLabelOf = (ji: number): string => (chapterCount > 1 ? chapterNo[ji] + '. ' : '') + ([placeOf(ji), ownSiglumOf(ji)].filter(Boolean).join(' | ') || headOf(ji));
        const chapterLabelOf = (ji: number): string => (chapterCount > 1 ? chapterNo[ji] + '. ' : '') + ([placeOf(ji), siglumOf(ji)].filter(Boolean).join(' | ') || headOf(ji));
        // Cross references ("Edition: p. 15 | …") are written at the end, when the pages are known.
        const crossRefs: { page: number; y: number; ji: number }[] = [];
        let multiPart = false;
        let suppressDocRule = false;
        /** True while `dryRun` measures: code with side effects beyond drawing (cross references, outline entries) skips them. */
        let dry = false;
        // ── Links inside the PDF (option `internalLinks`) ─────────────────────────────────────
        // While the pages are laid out, the clickable areas and the places they lead to are only noted, each with the page it is on;
        // the links are made at the end, when the title pages are all there and the page numbers are final. A link whose place
        // was not drawn is left out.
        const links = opts.internalLinks === true;
        type LinkPlace = { page: number; front: boolean; y: number };
        const linkAreas: { page: number; front: boolean; x: number; y: number; w: number; h: number; to: string | { shown: number } }[] = [];
        const linkPlaces = new Map<string, LinkPlace>();
        /** Where each document of the edition starts (page and y of its heading), for the QR code in the margin (`pdfDocumentQr`). */
        const qrSpots: Array<{ job: number; page: number; y: number }> = [];
        /** Where each chapter heading of the edition starts (page and y of its first line), for the QR code of the chapter (`pdfChapterQr`). `url` is the address it holds. */
        const chapterQrSpots: Array<{ job: number; page: number; y: number; url: string }> = [];
        const chapterQrConf = s.pdfChapterQr?.url ? s.pdfChapterQr : null;
        const chapterQrSideOf = (): number => ((chapterQrConf?.sizeMm ?? s.pdfDocumentQr?.sizeMm ?? 8) * 72) / 25.4;
        /** The address of the QR code at the heading of the chapter of job `ji`, or `null` (no setting, a chapter that is a play, no document gives the template a value). */
        const chapterQrCache = new Map<string, string | null>();
        const chapterQrNoted = new Set<string>();
        const chapterQrUrlOf = (ji: number): string | null => {
          if (!chapterQrConf || chapterKeys[ji].startsWith(UNIT_CHAPTER)) return null;
          if (!chapterQrCache.has(chapterKeys[ji])) {
            chapterQrCache.set(chapterKeys[ji], chapterQrAddress(chapterQrConf.url, jobs.filter((_, k) => chapterKeys[k] === chapterKeys[ji]).map((j) => j.document)));
          }
          return chapterQrCache.get(chapterKeys[ji])!;
        };
        const currentPage = (): number => (doc as any).internal.getCurrentPageInfo().pageNumber;
        const linkArea = (x: number, y: number, w: number, h: number, to: string | { shown: number }): void => {
          if (!links || dry || !(w > 0)) return;
          const page = currentPage();
          linkAreas.push({ page, front: page <= titlePageCount, x, y, w, h, to });
        };
        /** The place `key` stands for: its first drawing wins (the edition comes before the apparatus). */
        const linkPlace = (key: string, y: number): void => {
          if (!links || dry || linkPlaces.has(key)) return;
          const page = currentPage();
          linkPlaces.set(key, { page, front: page <= titlePageCount, y });
        };
        const drawBoldLines = (text: string, x: number, size: number, width: number, color = 0): void => {
          doc.setFont(fontFamily, 'bold');
          doc.setFontSize(size);
          doc.setTextColor(color, color, color);
          const lines: string[] = doc.splitTextToSize(text, width);
          lines.forEach((l, li) => doc.text(l, x, cursorY + size + li * size * 1.2));
          cursorY += size + (lines.length - 1) * size * 1.2;
        };
        /**
         * Start of a manuscript as in the printed volume — no rules: the number and place in large
         * bold, the shelfmark and sigle in bold below; the edition adds the type, the origin and
         * the references to the other parts in small type. The apparatus and the descriptions
         * (`full` = false) take the first two lines.
         */
        const drawChapterBlock = (ji: number, x: number, width: number, full: boolean, ownOnly = false): void => {
          const src: any = jobs[ji].source || {};
          // The QR code of the chapter (`pdfChapterQr`) stands flush with the right edge of the text block, level with the first line of the block, as the code of a
          // document stands level with its heading line. The lines of the block that begin beside it are set narrower by the side of the code and a gap, so that no text runs under it.
          const chapterUrl = full ? chapterQrUrlOf(ji) : null;
          const codeSide = chapterUrl ? chapterQrSideOf() : 0;
          const blockTop = cursorY;
          const widthAt = (): number => (codeSide && cursorY - blockTop < codeSide + 2 ? width - codeSide - 8 : width);
          if (full && chapterQrConf && !dry && !chapterQrNoted.has(chapterKeys[ji])) {
            chapterQrNoted.add(chapterKeys[ji]);                              // once per chapter, whether it got a code or not
            if (chapterUrl) {
              chapterQrSpots.push({ job: ji, page: editionPage(), y: blockTop, url: chapterUrl });
            } else if (!chapterKeys[ji].startsWith(UNIT_CHAPTER)) {
              stats.chapterQrSkipped = (stats.chapterQrSkipped || 0) + 1;
              (stats.chapterQrSkippedChapters ||= []).push(ownSiglumOf(ji) || chapterTitleOf(ji));
            }
          }
          drawBoldLines(chapterTitleOf(ji), x, full ? 14 : 11.5, widthAt());
          cursorY += 9;
          // every manuscript of the chapter on a line of its own ("Bamberg, Staatsbibliothek, Msc. lit. 12 | Ba 12")
          (ownOnly ? [ji] : membersOf(ji)).forEach((mi, k) => {
            if (k > 0) cursorY += full ? 4 : 3;
            drawBoldLines(headOf(mi), x, full ? 10.5 : 8.5, widthAt());
          });
          cursorY += full ? 14 : 10;
          if (full) {
            const origin = [[src.herkunftsort, src.herkunftsinstitution].filter(Boolean).join(', '), src.datierung].filter(Boolean).join(' | ');
            for (const line of [(src.quellentyp || '').toString().trim(), origin]) {
              if (!line) continue;
              drawBoldLines(line, x, 8.5, width);
              cursorY += 4;
            }
            if (multiPart) {
              cursorY += 4;
              if (!dry) crossRefs.push({ page: doc.getNumberOfPages(), y: cursorY + 7.5, ji });
              cursorY += 7.5 + 24;
            } else cursorY += 14;
            suppressDocRule = true;
          } else cursorY += 4;
          doc.setTextColor(0, 0, 0);
        };
        // Part pages (print volume): a page with the part's name in grey and a hairline rule running
        // off the right edge — no running head, no page number (the page still counts).
        const partPages = new Set<number>();
        /** `pdfRectoStarts`: a main part starts on a right-hand page; on a left-hand one the page stays blank (no running head, no number, but it counts). */
        const startOnRecto = (): void => {
          if (!rectoStarts || doc.getNumberOfPages() % 2 === 1) return;
          partPages.add(doc.getNumberOfPages());
          doc.addPage();
          cursorY = pdfMarginTop;
        };
        // where each part of the volume begins (physical page, before the front pages grew): the running head names it
        const partStarts: { page: number; name: string }[] = [];
        const markPart = (name: string): void => { partStarts.push({ page: doc.getNumberOfPages(), name }); };
        let volumeParts = false;
        const drawPartPage = (title: string): void => {
          partPages.add(doc.getNumberOfPages());
          const x = pageWidth * 0.4;
          const y = pageHeight * 0.288;
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(24);
          doc.setTextColor(120, 120, 120);
          doc.text(title, x, y);
          doc.setDrawColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
          doc.setLineWidth(0.5);
          doc.line(x, y + 10, pageWidth, y + 10);
          doc.setTextColor(0, 0, 0);
          doc.addPage();
          cursorY = pdfMarginTop;
        };
        /**
         * The title of a part behind the edition (sources, notations, apparatus). With `pdfTextPartTitle: 'top'` (the printed
         * volume II-2) it is set bold and black at the top of the page and the first manuscript follows on the same page; else
         * a page of its own (volume style) or a heading.
         */
        const drawReportPartTitle = (title: string): void => {
          if (volumeParts && (s as any).pdfTextPartTitle === 'top') {
            // positions of volume II-2: title baseline 11.3 pt below the top margin, the text 29.9 pt below the baseline
            const ty = pdfMarginTop + 11.3;
            doc.setFont(fontFamily, 'bold');
            doc.setFontSize(16);
            doc.setTextColor(0, 0, 0);
            doc.text(title, pdfMarginLeft, ty);
            doc.setFont(fontFamily, 'normal');
            cursorY = ty + 29.9;
          } else if (volumeParts) drawPartPage(title);
          else cursorY = drawHeading(title, textX, cursorY + 3, textColumnW, 10) + 2;
        };
        const ownerOf = (finalPage: number): number => {
          const page = finalPage - pageShift();
          if (apparatusSpans.length && page >= apparatusSpans[0].from) {
            let owner = apparatusSpans[0].job;
            for (const sp of apparatusSpans) if (sp.from <= page) owner = sp.job;
            return owner;
          }
          let owner = 0;
          docStart.forEach((p, i) => { if (p <= page) owner = i; });
          return owner;
        };

        // Headings share one style: small uppercase, letter-spaced, with a hairline rule.
        /** Section heading: letter-spaced capitals over a fine grey rule, then a clear gap. */
        const drawHeading = (text: string, x: number, y: number, width: number, size = 9.5): number => {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(size);
          doc.setTextColor(30, 30, 30);
          doc.text(text.toUpperCase(), x, y, { charSpace: 1.3 });
          doc.setDrawColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
          doc.setLineWidth(0.35);
          doc.line(x, y + 5.5, x + width, y + 5.5);
          doc.setTextColor(0, 0, 0);
          return y + 5.5 + size * 1.25;
        };
        const textColumnW = pageWidth - pdfMarginRight - textX;


        /** Draws heading parts from `textX` on, word-wrapped; leaves cursorY on the last line's baseline. */
        const flowHeading = (parts: HeadingPart[], fs: number): void => {
          const rightEdge = pageWidth - pdfMarginRight;
          const lineH = fs * 1.25;
          let curX = textX;
          const word = (w: string, style: 'bold' | 'normal' | 'grey', isSpace: boolean) => {
            doc.setFont(fontFamily, style === 'bold' ? 'bold' : 'normal');
            doc.setFontSize(fs);
            const ww = doc.getTextWidth(w);
            if (!isSpace && curX + ww > rightEdge && curX > textX) {
              curX = textX;
              cursorY += lineH;
              if (cursorY > maxContentY) { doc.addPage(); cursorY = pdfMarginTop; }
            }
            if (isSpace && curX === textX) return;
            if (style === 'grey') doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY); else doc.setTextColor(0, 0, 0);
            doc.text(w, curX, cursorY);
            curX += ww;
          };
          const run = (text: string, style: 'bold' | 'normal' | 'grey') => {
            for (const w of text.match(/\s+|\S+/g) || []) word(w, style, /^\s+$/.test(w));
          };
          parts.forEach((p, i) => {
            if (i > 0) run(docHeadingSeparator, 'normal');
            if (p.label) run(p.label + ': ', 'grey');
            // The document ID is one unit: it moves to the next line as a whole instead of breaking inside ("Aa" / "13-115-5").
            if (p.key === 'dokumenten_id') {
              doc.setFont(fontFamily, p.style === 'bold' ? 'bold' : 'normal');
              doc.setFontSize(fs);
              if (curX > textX && curX + doc.getTextWidth(p.text) > rightEdge) {
                curX = textX;
                cursorY += lineH;
                if (cursorY > maxContentY) { doc.addPage(); cursorY = pdfMarginTop; }
              }
              if (p.style === 'grey') doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY); else doc.setTextColor(0, 0, 0);
              doc.text(p.text, curX, cursorY);
              curX += doc.getTextWidth(p.text);
              return;
            }
            run(p.text, p.style);
          });
          doc.setTextColor(0, 0, 0);
        };

        // ── Keeping things together on a page ─────────────────────────────────────────────────
        // Whatever stands in front of a system (gap, manuscript and document headings, metadata, rubrics)
        // is not drawn at once but queued: only when the system that follows is known can it be decided
        // whether everything fits on the page together — otherwise the page breaks before the heading,
        // and a heading is never left alone at the bottom of a page.
        const pageBox: PageBox = { top: pdfMarginTop, bottom: maxContentY };
        const DRY_NOOPS = ['text', 'line', 'rect', 'roundedRect', 'lines', 'path', 'circle', 'ellipse', 'triangle', 'fill', 'stroke', 'fillEvenOdd', 'addImage', 'link', 'textWithLink'];
        /** The height `draw` takes, measured by running it with the drawing calls switched off: nothing is drawn and the cursor stays. */
        const dryRun = (draw: () => void): number => {
          const d = doc as any;
          const saved: Record<string, any> = {};
          for (const m of [...DRY_NOOPS, 'addPage']) saved[m] = d[m];
          const y0 = cursorY, rule0 = suppressDocRule;
          let overflowed = false;
          dry = true;
          for (const m of DRY_NOOPS) d[m] = () => doc;
          d.addPage = () => { overflowed = true; return doc; };
          try {
            draw();
            return overflowed ? pageBox.bottom - pageBox.top : cursorY - y0;
          } finally {
            for (const m of Object.keys(saved)) { if (saved[m] === undefined) delete d[m]; else d[m] = saved[m]; }
            dry = false; cursorY = y0; suppressDocRule = rule0;
          }
        };
        const lead: LeadItem[] = [];
        const defer = (h: number, draw: () => void, dropAtTop = false): void => { lead.push({ h, draw, dropAtTop }); };
        /** Draws the queued items — after a page break if they do not fit together with `need` (what must follow them). */
        const flushLead = (need: number, onStart?: () => void): void => {
          const total = lead.reduce((a, it) => a + it.h, 0) + need;
          if (needsBreak(cursorY, total, pageBox)) { doc.addPage(); cursorY = pdfMarginTop; }
          onStart?.();
          for (const it of lead) if (!(it.dropAtTop && atPageTop(cursorY, pageBox))) it.draw();
          lead.length = 0;
        };

        // ── Layout of one document (rendered in the host) ───────────────────────────────────
        const layoutDocument = async (job: PdfDocJob, ji: number, gapBefore: number) => {
          const headerText = titleOf(job);
          const titleLineH = titleFontSize * 1.15;
          // Where the document starts is known only after the keep-together decision (it may begin on a new page).
          let started = false;
          let headPage = 0;
          let firstLineRecorded = false;
          const onStart = () => { if (started) return; started = true; headPage = doc.getNumberOfPages(); docEntries.push({ job: ji, page: editionPage() }); docStart.push(headPage); linkPlace(`start:${ji}`, cursorY - 6); };
          const flush = (need: number) => flushLead(need, onStart);
          if (gapBefore > 0) defer(gapBefore, () => { cursorY += gapBefore; }, true);
          if (multi && chapterFirst[ji] && chapterHeadings) {
            const drawChapter = () => drawChapterBlock(ji, textX, textColumnW, true);
            defer(dryRun(drawChapter), drawChapter);
          }
          if (multi && units[ji]) {
            const drawUnit = () => drawUnitBlock(ji);
            defer(dryRun(drawUnit), drawUnit);
          }
          if (multi && showBox && sections[ji]) {
            const title = sections[ji]!;
            const drawSection = () => { if (!dry && !sectionPages.has(chapterKeyOf(jobs[ji]))) sectionPages.set(chapterKeyOf(jobs[ji]), { title, page: editionPage() }); drawSectionTitle(title); };
            defer(dryRun(drawSection), drawSection);
          }
          // One document with a title page: the title stands there. Otherwise every document
          // gets its own heading (title, framed edition number, metadata line).
          const drawHead = () => {
            doc.setFontSize(titleFontSize);
            doc.setFont(fontFamily, "normal");
            if (multi) {
              // Several documents run on in one flow. A document begins with a hairline and one
              // heading line — framed edition number, then the fields set under Settings (default ID, reference, genre) — instead
              // of a page of its own.
              const fsH = pdfFontSize + 1;
              const lineHM = fsH * 1.25;
              // `pdfDocRule: false` (the printed volume): no hairline above the heading, and the music follows closer
              const docRule = (s as any).pdfDocRule !== false;
              if (cursorY > pdfMarginTop + 1 && !suppressDocRule && docRule) {
                doc.setDrawColor(PDF_KEY_GREY + 40, PDF_KEY_GREY + 40, PDF_KEY_GREY + 40);
                doc.setLineWidth(0.4);
                doc.line(textX, cursorY - fsH - 3, pageWidth - pdfMarginRight, cursorY - fsH - 3);
              }
              suppressDocRule = false;
              if (!dry) qrSpots.push({ job: ji, page: editionPage(), y: cursorY - fsH });       // the top of the heading line: the QR code stands level with it
              drawBox(boxTextOf(ji), cursorY, fsH);
              linkBoxTo(boxTextOf(ji), cursorY, fsH, `aphead:${ji}`);
              // the heading is whatever the settings list: fields, labels, styles
              flowHeading(headingParts(job.document, docHeadingFields, opts.settings, jobs.map((j) => j.document)), fsH);
              doc.setFont(fontFamily, 'normal');
              doc.setTextColor(0, 0, 0);
              cursorY += lineHM + (docRule ? 7 : 2);
            } else {
            // The framed number (see boxMode) stands in the left margin, level
            // with the first title line, as the chant numbers do in the printed edition.
            drawBox(boxTextOf(ji), cursorY, pdfFontSize);
            linkBoxTo(boxTextOf(ji), cursorY, pdfFontSize, `aphead:${ji}`);
            doc.setFontSize(titleFontSize);
            for (const line of doc.splitTextToSize(headerText, Math.max(60, pageWidth - pdfMarginRight - textX))) {
              checkPageOverflow(titleLineH);
              doc.text(line, textX, cursorY);
              cursorY += titleLineH;
            }
            cursorY += Math.max(0, pdfTitleVerticalSpace - titleLineH);
            checkPageOverflow(0);
            }

            // Metadata inline, styled & dense
            if (opts.includeMetadata && !multi) {
              doc.setFontSize(metaFontSize);
          
              // several documents: ID, incipit, genre and edition number are in the heading already
              const items = headingParts(job.document, docHeadingFields, opts.settings, jobs.map((j) => j.document))
                .map((p) => ({ label: p.label, val: p.text }));
              let curX = textX;
              let curY = cursorY;
              const rightEdge = pageWidth - pdfMarginRight;
              const lineH = metaFontSize * 1.4;

              // Draw text word by word, wrapping at the right margin (and across pages)
              // so long values like the Comment break automatically.
              // Tokenise into whitespace, Latin words, and individual CJK characters
              // (CJK has no spaces, so it must be able to wrap mid-run).
              const CJK = '\\u3000-\\u9fff\\u3400-\\u4dbf\\uf900-\\ufaff\\uff00-\\uffef';
              const tokenRe = new RegExp(`[${CJK}]|\\s+|[^\\s${CJK}]+`, 'g');
              const drawWords = (text: string, style: 'bold' | 'normal', key = false) => {
                doc.setFont(fontFamily, style);
                // Keys ("ID:", "Initium:") stay in the background: light grey, regular weight.
                if (key) doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY); else doc.setTextColor(0, 0, 0);
                for (const w of (text.match(tokenRe) || [])) {
                  if (!w) continue;
                  const isSpace = /^\s+$/.test(w);
                  const ww = doc.getTextWidth(w);
                  if (!isSpace && curX + ww > rightEdge && curX > textX) {
                    curX = textX;
                    curY += lineH;
                    if (curY > maxContentY) { doc.addPage(); curY = pdfMarginTop; }
                  }
                  if (isSpace && curX === textX) continue; // no leading space on a wrapped line
                  doc.text(w, curX, curY);
                  curX += ww;
                }
              };

              for (let k = 0; k < items.length; k++) {
                if (items[k].label) drawWords(items[k].label + ": ", 'normal', true);
                drawWords(items[k].val, 'normal');
                if (k < items.length - 1) drawWords("   •   ", 'normal');
              }

              cursorY = curY + (multi ? 9 : pdfMetadataVerticalSpace);
              checkPageOverflow(0);
            }

          };
          if (!(useTitlePage && !multi) && opts.heading !== false) defer(dryRun(drawHead), drawHead);
            // DOM Traversal for Structural Layout
            doc.setFontSize(12);
        
            // Comment spans are marked like in the printed edition: only the corners of a
            // horizontal bracket, in grey, around the lyric they refer to (the apparatus
            // cites that text instead of a number).
            // Brackets sit as close under the staff as they do under a lyric: 3 pt below the lowest
            // ink (the lyric's baseline, or the staff / lowest note of a system without text, which
            // ends 4 pt below its ink). The "bracket gap" setting adds to that distance.
            const bracketDrop = (hasLyrics: boolean) => hasLyrics ? pdfSyllableTextOffset + 3 : (compactTextless ? pdfBracketGap - 4 : pdfBracketGap);
            // Brackets of one system that overlap (an inner comment inside an outer one) would run into each other and hide where
            // the outer comment ends: each further level stands a little lower, the first one drawn (the inner) on top.
            const BRACKET_LEVEL_STEP = 3;
            let drawnBrackets: { from: number; to: number; level: number }[] = [];
            let bracketLevelsUsed = 0;
            /** Extra room under the system for the lower levels; call once the system's brackets are drawn. */
            const closeBracketLevels = (): number => { const extra = bracketLevelsUsed * BRACKET_LEVEL_STEP; drawnBrackets = []; bracketLevelsUsed = 0; return extra; };
            const drawActiveBracket = (startX: number, endX: number, bY0: number, idx: number) => {
               let level = 0;
               while (drawnBrackets.some((d) => d.level === level && startX < d.to + 1 && endX > d.from - 1)) level++;
               drawnBrackets.push({ from: startX, to: endX, level });
               bracketLevelsUsed = Math.max(bracketLevelsUsed, level);
               const bY = bY0 + level * BRACKET_LEVEL_STEP;
               const foot = Math.min(PDF_CORNER_FOOT, Math.max(1, (endX - startX) / 3));
               doc.setLineWidth(PDF_CORNER_WIDTH);
               doc.setDrawColor(PDF_CORNER_GREY, PDF_CORNER_GREY, PDF_CORNER_GREY);
               // the bracket and the lyric above it lead to the entry of the comment in the apparatus
               linkArea(startX, bY - PDF_CORNER_LEG - 9, endX - startX, PDF_CORNER_LEG + 10.5, `ap:${ji}:${idx}`);
               doc.line(startX, bY - PDF_CORNER_LEG, startX, bY);
               doc.line(startX, bY, startX + foot, bY);
               doc.line(endX, bY - PDF_CORNER_LEG, endX, bY);
               doc.line(endX - foot, bY, endX, bY);
            };
        
            // The document in print order, straight from the model
            const blocks = documentBlocks(job.cont);
            // the clef stands at the first syllable that has a staff: a document may begin with a text-only stretch ("without staff lines")
            const docSyllables = VM.getSyllables(job.cont);
            const firstSyllableUuid = (docSyllables.find((sy) => sy.syllableType !== VM.SyllableType.WithoutNotes) ?? docSyllables[0])?.uuid ?? null;
        
            // Track active comments for drawing brackets
            const activeBrackets: { [key: string]: { startX: number, startLineY: number, idx: number, endUUID: string } } = {};
            const documentComments = printableComments(job.cont);
            // two comments on the same notes (a variant and a mi sign) are two brackets, so the key names the comment
            const bracketKey = (c: any): string => `${c.startUUID}_${c.endUUID}_${documentComments.indexOf(c)}`;
            const commentAnchors = new Set<string>(documentComments.flatMap((c: any) => [c.startUUID, c.endUUID]));
            // A mi sign marks one note (or special sign), not the syllable: that note is drawn as a dashed outline and the
            // comment gets no bracket (a bracket under the lyric would mark the whole syllable; the apparatus has no entry for it).
            const miSignComments = new Set<any>(documentComments.filter((c: any) => isMiSignComment(c)));
            const miSignNotes = miSignNoteUuids(documentComments, VM.getSyllables(job.cont).map((sy) => ({ uuid: sy.uuid, notes: VM.allNotes(sy.notes).map((n) => n.uuid) })));
        
            // Build a map of Syllable/LinePart UUID to all its nested commentable UUIDs (including notes)
            const uuidMap: { [key: string]: string[] } = {};
            if (job.cont) {
                const allLineParts = VM.getAllLineParts(job.cont);
                for (const lp of allLineParts) {
                    uuidMap[lp.uuid] = VM.getCommentableUUIDsOfLinePart(lp);
                }
            }
        
            // Track the current Signatures to print before the next Zeile
            let currentSignatures: string[] = [];
            const sigStack: string[] = [];   // the signatures of the sections around the current block, by depth
            let wasLastElementParatext = false;
            let lastParatextBaselineY = 0;
            let paratextPending = false; // no staff drawn since the last paratext (structure rows in between don't count)
            let lastParatextPage = 0;
            let lastParatextBelow = PDF_PARATEXT_BELOW;   // gap below the baseline of the last paratext before a system starts
            let prevParatextAfter = 0;                    // what the paratext just queued adds below itself (pt), for collapsing with the next one
            let prevBlockKind = '';

            for (let i = 0; i < blocks.length; i++) {
              const block = blocks[i];
              const kindBefore = prevBlockKind;
              prevBlockKind = block.kind;
              if (block.kind === 'formteil') {
                // a section: its signature goes in front of its first line; space before it
                // nested sections are one signature: the halves `a` and `b` of the versicle `3` are `3a` and `3b`
                sigStack.length = Math.min(sigStack.length, block.depth);
                while (sigStack.length < block.depth) sigStack.push('');
                const outer = [...sigStack].reverse().find(Boolean) ?? '';
                sigStack.push(block.signature);
                if (block.signature) {
                  const whole = joinSignatures([outer, block.signature].filter(Boolean));
                  if (whole !== `${outer} ${block.signature}`.trim() && currentSignatures[currentSignatures.length - 1] === outer) currentSignatures[currentSignatures.length - 1] = whole;
                  else currentSignatures.push(whole === `${outer} ${block.signature}`.trim() ? block.signature : whole);
                }
                if (!wasLastElementParatext) defer(pdfVerticalSpace, () => { cursorY += pdfVerticalSpace; }, true);
                wasLastElementParatext = false;
                // The references of the section ("Verweis"), in italics above its first line; queued like a rubric, so they
                // stay on the page of that line. An entry that repeats the reference of the document (its heading) is left out.
                const docReference = String((job.document as any)?.bibliographischerverweis ?? '').trim();
                const refs = sectionReferences ? block.references.filter((r) => r !== docReference) : [];
                if (refs.length) {
                  doc.setFontSize(pdfParatextFontSize - 1);
                  doc.setFont(fontFamily, 'italic');
                  const refLines: string[] = doc.splitTextToSize(typo(refs.join('\n')), Math.max(60, pageWidth - pdfMarginRight - textX));
                  const refNeed = refLines.length * (pdfParatextFontSize - 1) * 1.4 + pdfParatextSpacing;
                  defer(refNeed, () => {
                    doc.setFontSize(pdfParatextFontSize - 1);
                    doc.setFont(fontFamily, 'italic');
                    doc.setTextColor(90, 90, 90);
                    doc.text(refLines, textX, cursorY);
                    doc.setTextColor(0, 0, 0);
                    doc.setFont(fontFamily, 'normal');
                    lastParatextBaselineY = cursorY + (refLines.length - 1) * (pdfParatextFontSize - 1) * doc.getLineHeightFactor();
                    lastParatextPage = doc.getNumberOfPages();
                    lastParatextBelow = PDF_PARATEXT_BELOW;
                    paratextPending = true;
                    cursorY += refNeed;
                  });
                  wasLastElementParatext = true;
                }
                continue;
              }
              const zeile = block.kind === 'zeile' ? block.zeile : null;
              const parts = zeile ? printedParts(zeile) : [];
          
              if (zeile && parts.length > 0) {
                wasLastElementParatext = false;
                // Horizontal layout for notes and breaks
            
                const musicStartX = pdfMarginLeft + pdfSignaturSpace;
            
                let lineStartY = cursorY;
                let cursorX = musicStartX;
                let lineMaxHeight = 0;
                let lastContentEndX = musicStartX;
                let lineHasLyrics = false;
                let lineHasBrackets = Object.keys(activeBrackets).length > 0;
            
                // Pass 1: measure every part, then let the pure layout decide systems,
                // indents and clefs (see pdf-layout.ts).
                const measured = timedSync('measure', () => this.measureLineParts(zeile, {
                  doc, fontFamily, pdfFontSize, SCALE, extraSyllableSpacing, textOffset: pdfSyllableTextOffset, clefMode, firstSyllableUuid, textStyle: statusTextStyles[block.kind === 'zeile' ? block.status : ''], skipEmpty: skipEmptySyllables, keepUuids: commentAnchors,
                  formatFolio: (l) => formatFolioLabel(l, folioMode, foliated.get(sourceKeyOf(job)) ?? false),
                }));
                // All-caps syllables ("SA– LUS") are set in small capitals; the first letter of a
                // word stays full size, the continuation of a hyphenated word is all small. A status
                // style of "small capitals" does the same for lower-case text.
                let prevLyric = '';
                const lyricStyle = statusTextStyles[block.kind === 'zeile' ? block.status : ''];
                for (const m of measured) {
                  if (m.isMarker) continue;
                  const caps = m.txt ? capsModeFor(m.txt, lyricStyle, prevLyric) : undefined;
                  if (caps) {
                    m.smallCaps = caps;
                    m.lyricWidth = this.lyricWidth(doc, fontFamily, m.txt, pdfFontSize, m.smallCaps);
                    m.finalSecWidth = m.width = Math.max(m.svgWidth, m.lyricShift + m.lyricWidth + extraSyllableSpacing - 12 * SCALE);
                  }
                  if (m.txt) prevLyric = m.txt;
                }
                const layoutOpts = {
                  startX: musicStartX,
                  maxX: pageWidth - pdfMarginRight,
                  continuationIndent: pdfContinuationIndent,
                  clefWidth: PDF_CLEF_WIDTH * SCALE,
                  // a lone last syllable stays on its row rather than getting a system of its own
                  widowSlack,
                  // adiastematic lines have no staff, hence no clef either
                  clefMode: zeile.notation === 'adiastematic' ? 'document-start' as const : clefMode,
                };
                // Folio labels always stand at the right edge of the text block; they take no room in
                // the layout (see where they are drawn).
                const layout = layoutPdfLine(
                  measured.map((m, k) => ({
                    kind: m.isMarker ? 'marker' as const : 'syllable' as const,
                    width: m.width,
                    hasClef: m.hasClef,
                    breakAfterPreferred: !m.isMarker && measured[k + 1]?.isMarker === true,
                  })),
                  layoutOpts);
                const labelLeft = new Map<number, number>();   // per system: left end of the labels already set
                // Per system: tallest syllable plus the room needed for ledger lines below.
                const sysTrims = layout.systems.map((sys) => {
                  let t = Infinity;
                  for (let k = sys.first; k <= sys.last; k++) if (!measured[k].isMarker) t = Math.min(t, (measured[k].trimUnits || 0) * SCALE);
                  return Number.isFinite(t) ? t : 0;
                });
                const sysRawTops = layout.systems.map((sys) => {
                  for (let k = sys.first; k <= sys.last; k++) if (!measured[k].isMarker) return measured[k].rawTop ?? 10;
                  return 10;
                });
                const sysHeights = layout.systems.map((sys, si) => {
                  let h = 0, extra = 0, hBare = 0, hasText = false, hasTick = false;
                  for (let k = sys.first; k <= sys.last; k++) {
                    const mk = measured[k];
                    h = Math.max(h, mk.secHeight);
                    hBare = Math.max(hBare, mk.secHeightBare ?? mk.secHeight);
                    extra = Math.max(extra, mk.belowExtra || 0);
                    if (mk.txt) hasText = true;
                    if (mk.isMarker) hasTick = true;
                  }
                  if (h <= 0) return 0;
                  if (hasText || !compactTextless) return h + extra - sysTrims[si];
                  // No text: no lyric zone — the system ends just below the staff (or its lowest
                  // note), leaving room for the line-change strokes that hang under it.
                  const staffBottom = (80 - 10) * SCALE - sysTrims[si];
                  return Math.max(hBare - sysTrims[si], staffBottom + (hasTick ? pdfFontSize + 4 : 4));
                });
                // A system never starts so low that its lyrics would run into the bottom margin.
                const systemNeed = (si: number) => (sysHeights[si] || 30) + pdfSyllableTextOffset + pdfFontSize * 0.5;
                // Systems of one line stay together as far as typography asks (no single system alone
                // at the bottom or the top of a page); the headings and rubrics queued in front come with the first.
                const nSys = layout.systems.length;
                const sysHasText = layout.systems.map((sys) => measured.slice(sys.first, sys.last + 1).some((mm) => !!mm.txt));
                const systemAdvance = (si: number) => (sysHeights[si] || 30) + (sysHasText[si] ? pdfSyllableTextOffset + pdfFontSize : 8) + pdfStaffSpacing;
                const groupNeed = (k: number) => {
                  const last = Math.min(nSys, k + systemsToKeep(k, nSys)) - 1;
                  let t = systemNeed(last);
                  for (let q = k; q < last; q++) t += systemAdvance(q);
                  return t;
                };
                const hadLead = lead.length > 0;
                flush(groupNeed(0));
                const leadPage = hadLead ? doc.getNumberOfPages() : 0;
                lineStartY = cursorY;   // the queued items moved the cursor (or a page break did)
                const afterParatext = paratextPending;
                paratextPending = false;
                // Like the printed edition: the first system follows its rubric closely.
                if (afterParatext && lastParatextPage === doc.getNumberOfPages()) {
                  cursorY = Math.min(cursorY, lastParatextBaselineY + lastParatextBelow);
                  lineStartY = cursorY;
                }
                if (cursorY + systemNeed(0) > maxContentY && cursorY > pdfMarginTop + 1) {
                  doc.addPage();
                  cursorY = pdfMarginTop;
                  lineStartY = cursorY;
                }
                // The staff is drawn once per system (and per voice), not per syllable.
                const adiastematicLine = zeile.notation === 'adiastematic';
                const sysVoices = layout.systems.map((sys) => {
                  let v = 1, step = 91;
                  for (let k = sys.first; k <= sys.last; k++) { const g = measured[k].geom; if (g && g.voices.length > v) { v = g.voices.length; step = measured[k].voiceStep; } }
                  return { v, step };
                });
                // A syllable of type "without notes" means: no staff lines in its cell (space unchanged,
                // no clef, no box). A normal syllable that merely has no notes keeps its lines.
                const isBare = (k: number) => hideBareStaff && !measured[k].isMarker && measured[k].geom?.isNormal === false;
                // Staff segments per system: runs of cells that are not bare (markers belong to the run before).
                const staffRuns = layout.systems.map((sys) => {
                  const runs: { x1: number; x2: number }[] = [];
                  let cur: { x1: number; x2: number } | null = null;
                  for (let k = sys.first; k <= sys.last; k++) {
                    const pl = layout.placed[k];
                    const x1 = pl.injectClef ? pl.clefX : pl.x;
                    const x2 = pl.x + measured[k].width;
                    if (isBare(k)) { cur = null; continue; }
                    if (measured[k].isMarker) { if (cur) cur.x2 = x2; continue; }   // a marker never starts a run
                    if (!cur) { cur = { x1, x2 }; runs.push(cur); } else cur.x2 = x2;
                  }
                  return runs;
                });
                let staffDrawn = -1;
                const ensureStaff = (si: number) => {
                  if (staffDrawn === si) return;
                  staffDrawn = si;
                  if (adiastematicLine) return;
                  const top = cursorY - (sysTrims[si] || 0) + (40 - sysRawTops[si]) * SCALE;
                  for (const run of staffRuns[si]) {
                    for (let v = 0; v < sysVoices[si].v; v++) drawStaff(doc, run.x1, run.x2, top + v * sysVoices[si].step * SCALE, SCALE, notationColor);
                  }
                };
                let curSystem = 0;
                let carriedBracketsPending = Object.keys(activeBrackets).length > 0;   // brackets carried over from the line before start at this line's first part
                const sysPage: number[] = [];   // page of each system, for the placement stats
                stats.systems += layout.systems.length;
                stats.clefs += measured.filter((m) => m.hasClef).length + layout.placed.filter((pl) => pl.injectClef).length;
            
                for (let j = 0; j < measured.length; j++) {
                  const m = measured[j];
                  const pl = layout.placed[j];
                  const trim = sysTrims[pl.system] || 0;
                  const lpKind = m.lp.kind;

                  // Print Signatur right-aligned before the first part of this line — also when that part is a
                  // line/folio marker (which must not swallow the signature of its section)
                  if (j === 0 && currentSignatures.length > 0) {
                      doc.setFont(fontFamily, "normal");
                      // A short signature stands at the left margin; a longer one is set right-aligned before the staff —
                      // smaller or in several lines if it would run off the page (it may use the margin, but not the page edge).
                      const sigRight = musicStartX - 6;
                      const sig = layoutSignature(currentSignatures.join(" "), sigRight - PDF_SIGNATURE_PAGE_EDGE, pdfFontSize, (t, sz) => { doc.setFontSize(sz); return doc.getTextWidth(t); });
                      doc.setFontSize(sig.size);
                      // Print edition: the signature's baseline sits ~2.9 pt above the bottom staff line; further lines stand above it.
                      const baseY = cursorY - trim + (80 - sysRawTops[pl.system]) * SCALE - 2.9;
                      linkPlace(`sig:${ji}:${currentSignatures.join(' ')}`, baseY - 22);
                      sig.lines.forEach((line, li) => {
                        const w = doc.getTextWidth(line);
                        const x = sig.lines.length === 1 && pdfMarginLeft + w + 6 <= musicStartX ? pdfMarginLeft : sigRight - w;
                        doc.text(line, x, baseY - (sig.lines.length - 1 - li) * sig.size * 1.15);
                      });
                      doc.setFontSize(pdfFontSize);
                      currentSignatures = [];
                  }

              
                  if (lpKind === 'LineChange' || lpKind === 'FolioChange') {
                    // Manuscript line/folio breaks: a short vertical tick (or two, for a
                    // folio change) hanging just below the staff — matching the on-screen
                    // look. They must NOT wrap the PDF line; only ZeileContainer boundaries
                    // start a new staff line.
                    const isFolio = lpKind === 'FolioChange';
                    const gap = 3;
                    cursorX = pl.x;
                    ensureStaff(pl.system);   // the staff runs through the marker
                    const mx = cursorX + gap;
                    const h = sysHeights[pl.system] || lineMaxHeight || 24;
                    // Like the printed edition: a thin stroke set in the lyric row
                    // between two syllables (not hanging off the staff).
                    // without lyrics there is no lyric row: the stroke hangs right under the staff
                    const systemHasText = measured.some((mm, kk) => layout.placed[kk].system === pl.system && mm.txt);
                    const staffBottomY = cursorY - trim + (80 - sysRawTops[pl.system]) * SCALE;
                    const tickTop = systemHasText || !compactTextless ? cursorY + h + pdfSyllableTextOffset - pdfFontSize * 0.78 : staffBottomY + 3;
                    const tickBottom = tickTop + pdfFontSize * 0.98;
                    const tickGap = PDF_MARKER_TICK_GAP;
                    doc.setLineWidth(0.5);
                    doc.setDrawColor(notationColor[0], notationColor[1], notationColor[2]);
                    doc.line(mx, tickTop, mx, tickBottom);
                    let rightEdge = mx;
                    if (isFolio) {
                      doc.line(mx + tickGap, tickTop, mx + tickGap, tickBottom);
                      rightEdge = mx + tickGap;
                    }
                    doc.setLineWidth(0.2);
                    if (isFolio && m.folioLabel) {
                      const baselineY = tickBottom - pdfFontSize * 0.2;
                      doc.setFont(fontFamily, 'normal');
                      doc.setFontSize(pdfFontSize * 0.85);
                      // flush right with the text block; where the system runs to the edge the label
                      // hangs in the margin instead; several labels in one system stack leftwards
                      const lw = m.labelWidth || 0;
                      const fits = layout.systems[pl.system].endX + 8 <= layoutOpts.maxX - lw;
                      let lx = fits ? layoutOpts.maxX - lw : Math.min(layoutOpts.maxX + 6, pageWidth - 6 - lw);
                      const taken = labelLeft.get(pl.system);
                      if (taken !== undefined) lx = Math.min(lx, taken - 6 - lw);
                      labelLeft.set(pl.system, lx);
                      doc.text(m.folioLabel, lx, baselineY);
                      doc.setFontSize(pdfFontSize);
                    }
                    cursorX = rightEdge + gap + 2;
                    continue;
                  }
              
                  const { txt, secHeight, finalSecWidth } = m;
                  if (txt) lineHasLyrics = true;


                  const partUuid = m.lp.uuid;
                  const partUuids = partUuid ? (uuidMap[partUuid] || [partUuid]) : [];
              
                  if (carriedBracketsPending) {
                      for (const key in activeBrackets) { activeBrackets[key].startX = pl.x + m.lyricShift - 1; activeBrackets[key].startLineY = lineStartY; }
                      carriedBracketsPending = false;
                  }

                  // 1. Check if any comments start here
                  if (partUuids.length > 0) {
                      const startingComments = documentComments.filter((c: any) => partUuids.includes(c.startUUID) && !miSignComments.has(c));
                      if (startingComments.length > 0) {
                          lineHasBrackets = true;
                          for (let ci = 0; ci < startingComments.length; ci++) {
                              const c = startingComments[ci];
                              const idx = documentComments.indexOf(c);
                              activeBrackets[bracketKey(c)] = { startX: pl.x + m.lyricShift - 1, startLineY: lineStartY, idx, endUUID: c.endUUID };
                              linkPlace(`ed:${ji}:${idx}`, lineStartY - 8);
                          }
                      }
                  }
              
                  // Wrap to next line if it exceeds page width
                  if (pl.system !== curSystem) {
                     const bracketY = lineStartY + lineMaxHeight + bracketDrop(lineHasLyrics);
                     for (const key in activeBrackets) {
                         const b = activeBrackets[key];
                         drawActiveBracket(b.startX, lastContentEndX, bracketY, b.idx);
                     }
                     const lowerLevels = closeBracketLevels();
                 
                     let lineBottomY = lineStartY + lineMaxHeight;
                     if (lineHasLyrics) {
                         lineBottomY = lineStartY + lineMaxHeight + pdfSyllableTextOffset + pdfFontSize + lowerLevels;
                     } else if (lineHasBrackets) {
                         lineBottomY = bracketY + 3 + lowerLevels;
                     }
                 
                     cursorY = lineBottomY + pdfStaffSpacing;
                          checkPageOverflow(groupNeed(pl.system));
                 
                     lineStartY = cursorY;
                     cursorX = pl.clefX;
                     curSystem = pl.system;
                     lineMaxHeight = 0;
                     // the syllable that opens the system may be the only one with a lyric
                     lineHasLyrics = !!txt;
                     lineHasBrackets = Object.keys(activeBrackets).length > 0;
                 
                     for (const key in activeBrackets) {
                         const b = activeBrackets[key];
                         b.startX = pl.x + m.lyricShift - 1;
                         b.startLineY = lineStartY;
                     }
                  }
              
                  lineMaxHeight = Math.max(lineMaxHeight, sysHeights[pl.system] || secHeight);
                  if (sysPage[pl.system] === undefined) sysPage[pl.system] = doc.getNumberOfPages();
                  ensureStaff(pl.system);
                  if (pl.injectClef && !isBare(j)) {
                    drawGClef(doc, pl.clefX, cursorY - trim + (40 - sysRawTops[pl.system]) * SCALE, SCALE, notationColor);
                  }
                  cursorX = pl.x;
              
                  // Notes, brackets, ledger lines and the clef, drawn directly from the geometry
                  if (m.geom) {
                    const g = m.geom;
                    timedSync('draw', () => {
                      drawSyllableNotation(doc, g, { cellX: cursorX, rawTopY: cursorY - trim, rawTop: sysRawTops[pl.system], S: SCALE, voiceStep: m.voiceStep, dashedNotes: miSignNotes }, notationColor);
                      if (g.showClef && g.isNormal) drawGClef(doc, cursorX, cursorY - trim + (40 - sysRawTops[pl.system]) * SCALE, SCALE, notationColor);
                    });
                  }
              
                  // Draw Syllable Text below the notes
                  if (txt) {
                    this.drawLyric(doc, fontFamily, txt, cursorX + m.lyricShift, cursorY + lineMaxHeight + pdfSyllableTextOffset, pdfFontSize, m.smallCaps);
                  }
              
                  // 2. Check if any comments end here
                  if (partUuids.length > 0) {
                      const endingComments = documentComments.filter((c: any) => partUuids.includes(c.endUUID) && !miSignComments.has(c));
                      if (endingComments.length > 0) {
                          lineHasBrackets = true;
                          for (let ci = 0; ci < endingComments.length; ci++) {
                              const c = endingComments[ci];
                              const key = bracketKey(c);
                              if (activeBrackets[key]) {
                                  const b = activeBrackets[key];
                                  const bracketY = lineStartY + lineMaxHeight + bracketDrop(lineHasLyrics);
                                  drawActiveBracket(b.startX, pl.x + m.lyricShift + (m.lyricWidth > 0 ? m.lyricWidth : Math.max(4, m.svgWidth - m.lyricShift - 4)) + 1, bracketY, b.idx);
                                  delete activeBrackets[key];
                              }
                          }
                      }
                  }
              
                  lastContentEndX = pl.x + m.lyricShift + (m.lyricWidth > 0 ? m.lyricWidth : Math.max(4, m.svgWidth - m.lyricShift - 4)) + 1;
                  cursorX += finalSecWidth;
                }
            
                // Close active brackets at the very end of the ZeileContainer
                const bracketY = lineStartY + lineMaxHeight + bracketDrop(lineHasLyrics);
                // A comment whose end syllable is in a later line goes on there (its bracket is closed at the end of every line
                // and opened again at the start of the next); only a comment that never ends in the document is dropped here.
                const endsLater = (uuid: string): boolean => blocks.slice(i + 1).some((bl: any) =>
                  bl.kind === 'zeile' && (bl.zeile.children || []).some((lp: any) => VM.getCommentableUUIDsOfLinePart(lp).includes(uuid)));
                for (const key in activeBrackets) {
                    const b = activeBrackets[key];
                    drawActiveBracket(b.startX, lastContentEndX, bracketY, b.idx);
                    if (!endsLater(b.endUUID)) delete activeBrackets[key];
                }
                const lowerLevels = closeBracketLevels();
            
                let lineBottomY = lineStartY + lineMaxHeight;
                if (lineHasLyrics) {
                    lineBottomY = lineStartY + lineMaxHeight + pdfSyllableTextOffset + pdfFontSize + lowerLevels;
                } else if (lineHasBrackets) {
                    lineBottomY = bracketY + 3 + lowerLevels;
                }
                cursorY = lineBottomY + pdfStaffSpacing;
                checkPageOverflow(0);
                stats.placement.lines.push({ job: ji, pages: sysPage.filter((q) => q !== undefined), leadPage });
                const firstPage = sysPage.find((q) => q !== undefined);   // a line of markers only has no system
                if (!firstLineRecorded && firstPage !== undefined) { firstLineRecorded = true; stats.placement.documents.push({ job: ji, head: headPage, firstSystem: firstPage }); }
            
              } else if (block.kind === 'paratext') {
                // Rubric / paratext
                // a folio in brackets at the end ("IN DIE NATALIS DOMINI (f. 107v)") stands without them at the right edge, as in the printed volume
                // The editors also write the folio change into the text: "|| DE SANCTA MARIA (|| f. 157)". The bars say the same as the
                // folio at the end, so both go and the folio stands at the right edge like any other.
                const folioAtEnd = /\s*\(\s*(\|{1,2})?\s*(f{1,2}\.\s*[^()]+)\)\s*$/.exec(block.text || '');
                let txt = typo(folioAtEnd ? block.text.slice(0, folioAtEnd.index) : block.text);
                if (folioAtEnd?.[1]) txt = txt.replace(/^\s*\|{1,2}\s*/, '');
                const folioText = folioAtEnd ? folioAtEnd[2].trim() : '';

                if (txt) {
                  doc.setFontSize(pdfParatextFontSize);
                  doc.setFont(fontFamily, "normal");
                  const folioW = folioText ? doc.getTextWidth(folioText) + 12 : 0;
                  // a rubric in capitals ("VERSUS MULIERUM") is letter-spaced a little: closely set capitals look cramped
                  const rubricSpace = isAllCaps(txt) ? pdfParatextFontSize * RUBRIC_CAPS_TRACKING : 0;
                  doc.setCharSpace(rubricSpace);
                  const splitText = doc.splitTextToSize(txt, Math.max(60, pageWidth - pdfMarginRight - textX - folioW));
                  doc.setCharSpace(0);
                  // Space by what the rubric is (print/paratext-spacing.ts): a heading gets more room below, a label of the next line
                  // less below and more above, a note on the line before none above. Extra room above only after a line of notation
                  // or another rubric (a section start has its own), and only what the rubric before has not left already.
                  const sp = paratextSpacing(block.paratextType, block.retro, pdfParatextSpacing);
                  const extraBefore = kindBefore === 'zeile' ? sp.before : kindBefore === 'paratext' ? Math.max(0, sp.before - Math.max(0, prevParatextAfter)) : 0;
                  if (extraBefore > 0.01) defer(extraBefore, () => { cursorY += extraBefore; }, true);
                  prevParatextAfter = sp.after;
                  const below = Math.max(3, PDF_PARATEXT_BELOW + sp.after);
                  const ownNeed = splitText.length * pdfParatextFontSize * 1.4 + Math.max(2, pdfParatextSpacing + sp.after);
                  // Queued: a rubric (or a run of rubrics) must not be left alone at the bottom of a page —
                  // the first system that follows is placed with it.
                  defer(ownNeed, () => {
                    doc.setFontSize(pdfParatextFontSize);
                    doc.setFont(fontFamily, "normal");
                    doc.setCharSpace(rubricSpace);
                    doc.text(splitText, textX, cursorY);
                    doc.setCharSpace(0);
                    if (folioText) doc.text(folioText, pageWidth - pdfMarginRight - doc.getTextWidth(folioText), cursorY);
                    lastParatextBaselineY = cursorY + (splitText.length - 1) * pdfParatextFontSize * doc.getLineHeightFactor();
                    lastParatextPage = doc.getNumberOfPages();
                    lastParatextBelow = below;
                    paratextPending = true;
                    cursorY += ownNeed;
                  });
                  wasLastElementParatext = true;
                }
              }
            }
            flush(0);   // a document that ends with queued items (rubrics, a heading without lines)

        };

        // ── Critical apparatus of one document ──────────────────────────────────────────────
        // ── Lines of notes outside the edition (comment trees, line comments) ──────────────
        // Drawn at the apparatus scale in one or more rows; `context` notes in grey.
        const inlineZeileBox = (zeile: VM.ZeileContainer, context: boolean, maxW: number): Box => {
          const Sc = pdfCommentStaffScale;
          const fs = pdfCommentFontSize - 1;      // lyrics under the small staves
          const adia = zeile.notation === 'adiastematic';
          type Item = { kind: 's'; g: SyllableGeometry; txt: string; w: number; shift: number } | { kind: 'm'; w: number; folio: boolean };
          const items: Item[] = printedParts(zeile).map((lp): Item => {
            if (lp.kind !== 'Syllable') return { kind: 'm', w: 7, folio: lp.kind === 'FolioChange' };
            const g = syllableGeometry(lp, { showClef: false, adiastematic: adia, spreadVoices: getSpreadVoices() });
            let txt = (lp.text || '').trim();
            if (txt === 'X' || txt === '...' || txt === '<...>') txt = '';
            txt = txt.replace(/-$/, '\u2013');
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(fs);
            const tw = txt ? doc.getTextWidth(txt) : 0;
            const shift = g.shiftUnits >= 0 ? Math.max(0, g.shiftUnits - 0.5) * Sc : 0;
            return { kind: 's', g, txt, w: Math.max(g.widthUnits * Sc, shift + tw + 4), shift };
          });
          let minTop = 40, low = 80;
          for (const it of items) if (it.kind === 's') { minTop = Math.min(minTop, it.g.minTop); low = Math.max(low, ...it.g.lowest); }
          const head = Math.max(4, 40 - minTop + 2);
          const below = Math.max(10, low + 2 - 80);
          const hasText = items.some((it) => it.kind === 's' && !!it.txt);
          const rowH = (head + 40 + below) * Sc + (hasText ? fs * 1.15 : 0);
          const rows: Item[][] = [[]];
          let x = 0;
          for (const it of items) {
            if (x + it.w > maxW && rows[rows.length - 1].length) { rows.push([]); x = 0; }
            rows[rows.length - 1].push(it);
            x += it.w;
          }
          const rowW = (r: Item[]) => r.reduce((acc, it) => acc + it.w, 0);
          const color: RGB = context ? [165, 165, 165] : notationColor;
          return {
            w: Math.max(0, ...rows.map(rowW)), h: rows.length * rowH + (rows.length - 1) * 2,
            anchor: (head + 20) * Sc,
            draw: (ox, oy) => rows.forEach((r, ri) => {
              const staffTop = oy + ri * (rowH + 2) + head * Sc;
              if (!adia) {
                // staff lines only through cells that are not of the type "without notes"
                let sx = ox, runStart: number | null = null;
                for (const it of r) {
                  const bare = it.kind === 's' && !it.g.isNormal;
                  if (bare) { if (runStart !== null) drawStaff(doc, runStart, sx, staffTop, Sc, color); runStart = null; }
                  else if (runStart === null) runStart = sx;
                  sx += it.w;
                }
                if (runStart !== null) drawStaff(doc, runStart, sx, staffTop, Sc, color);
              }
              let cx = ox;
              for (const it of r) {
                if (it.kind === 's') {
                  drawSyllableNotation(doc, it.g, { cellX: cx, rawTopY: staffTop, rawTop: 40, S: Sc, voiceStep: 91 }, color);
                  if (it.txt) {
                    doc.setFont(fontFamily, 'normal');
                    doc.setFontSize(fs);
                    if (context) doc.setTextColor(150, 150, 150); else doc.setTextColor(0, 0, 0);
                    doc.text(it.txt, cx + it.shift, staffTop + (40 + below) * Sc + fs * 0.8);
                    doc.setTextColor(0, 0, 0);
                  }
                } else {
                  const t = staffTop + (40 + below) * Sc;
                  doc.setDrawColor(color[0], color[1], color[2]);
                  doc.setLineWidth(0.4);
                  doc.line(cx + 3, t, cx + 3, t + fs);
                  if (it.folio) doc.line(cx + 5, t, cx + 5, t + fs);
                }
                cx += it.w;
              }
            }),
          };
        };

        // ── Critical apparatus of one document ──────────────────────────────────────────────
        const apparatusChapters = new Set<string>();   // chapters whose heading the apparatus has drawn
        let headingAbove = false;   // a chapter heading was just drawn: the document below it follows closely
        const drawApparatusFor = async (job: PdfDocJob, ji: number) => {
          const jobParts = VM.getAllLineParts(job.cont);
          const hasComments = apparatusComments(job.cont).length > 0 || job.cont.globalComment;
          if (!hasComments) return;
            if (!apparatusStarted) {
                // the apparatus starts on a page of its own, after all editions
                doc.addPage();
                cursorY = pdfMarginTop;
                apparatusPage = editionPage();
                apparatusStarted = true;
                markPart(L.apparatus);
                drawReportPartTitle(L.apparatus);
            }
            if (multi) {
                // Hierarchy like the printed apparatus: the manuscript (chapter heading), below it
                // each document — framed running number, ID, incipit, genre — and its entries.
                // Queued: they are drawn together with the first entry that follows.
                // the chapter heading comes with the first document of the chapter that has entries (the first document of the
                // chapter may have none; the heading then went missing and the entries stood under the chapter before)
                if (!apparatusChapters.has(chapterKeys[ji]) && chapterHeadings) {
                    apparatusChapters.add(chapterKeys[ji]);
                    const drawChapter = () => {
                        if (!dry) apHeadPage ||= doc.getNumberOfPages();
                        // the heading begins a block: more room before it than between it and the first document below it
                        // (the room before a document, `documentGap`, is left out for the first one after a heading)
                        cursorY += atPageTop(cursorY, pageBox) ? 10 : 26;
                        if (!dry) headingAbove = true;
                        if (chapterRows && !dry) apparatusOutline.push({ label: chapterLabelOf(ji), depth: 1, job: ji, page: editionPage() });
                        drawChapterBlock(ji, textX, textColumnW, false);
                    };
                    // not dropped at the top of a page: only space may be dropped there, a heading never (it went missing on
                    // the first page of the apparatus and wherever a manuscript or a document began a page)
                    defer(dryRun(drawChapter), drawChapter);
                }
                const fsD = pdfCommentFontSize + 1;
                // White space joins what belongs together: the room between two documents is larger than the room inside one
                // (between its ID and its first entry, which is about one line), so the eye groups entries by document.
                const documentGap = Math.max(6, fsD * 2.2);
                defer(documentGap + fsD * 1.9 + 3, () => {
                    if (!atPageTop(cursorY, pageBox) && !headingAbove) cursorY += documentGap;
                    headingAbove = false;
                    apHeadPage ||= doc.getNumberOfPages();
                    drawBox(boxTextOf(ji), cursorY + fsD, fsD);
                    linkBoxTo(boxTextOf(ji), cursorY + fsD, fsD, `start:${ji}`);
                    linkPlace(`aphead:${ji}`, cursorY - 6);
                    doc.setFontSize(fsD);
                    doc.setFont(fontFamily, 'bold');
                    doc.setTextColor(0, 0, 0);
                    const idText = job.document.dokumenten_id || '';
                    const incipit = job.document.textinitium || '';
                    // the heading of the edition: the fields set under Settings (the printed volume: the reference only)
                    const parts = headingParts(job.document, docHeadingFields, opts.settings, jobs.map((j) => j.document));
                    cursorY += fsD;   // flowHeading draws on the baseline
                    flowHeading(parts.length ? parts : [{ key: 'dokumenten_id', label: '', text: idText || incipit, style: 'bold' }], fsD);
                    doc.setFont(fontFamily, 'normal');
                    doc.setTextColor(0, 0, 0);
                    cursorY += fsD * 0.9 + 3;
                    apparatusOutline.push({ label: [idText, incipit].filter(Boolean).join(' '), depth: chapterRows ? 2 : 1, job: ji, page: editionPage() });
                });
            }
            let apHeadPage = 0;
            let apEntryRecorded = false;
            defer(0, () => { apparatusSpans.push({ job: ji, from: doc.getNumberOfPages() }); });

            // Text measuring/drawing and the comment-tree layout, all straight from the model.
            const textKit: TextKit = {
              width: (t, st, size) => { doc.setFont(fontFamily, st); doc.setFontSize(size); return doc.getTextWidth(t); },
              draw: (t, x, y, st, size, grey) => {
                doc.setFont(fontFamily, st);
                doc.setFontSize(size);
                if (grey) doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY); else doc.setTextColor(0, 0, 0);
                doc.text(t, x, y);
              },
              rect: (x, y, w, h) => { doc.setLineWidth(0.2); doc.setDrawColor(0, 0, 0); doc.rect(x, y, w, h); },
              // the framed number of another document (a comment "wie 4P") leads to that document
              boxLink: (x, y, w, h, text) => linkArea(x, y, w, h, 'doc:' + text),
            };
            const treeKit: TreeKit = {
              ...textKit,
              fs: pdfCommentFontSize,
              lineH: pdfCommentFontSize * 1.38,
              maxCellW: textColumnW * 0.6,
              refs: docRefs,
              gapX: 6,
              gapY: 3,
              bracket: (x, y, h) => {
                // the bracket between a reading and its variant is dark in the printed volume (the grey corners belong to the edition)
                doc.setDrawColor(PDF_APPARATUS_BRACKET, PDF_APPARATUS_BRACKET, PDF_APPARATUS_BRACKET);
                doc.setLineWidth(0.55);
                doc.line(x, y, x + 3, y);
                doc.line(x + 3, y, x + 3, y + h);
                doc.line(x + 3, y + h, x, y + h);
              },
              notes: (zeile, context, maxW) => inlineZeileBox(zeile, context, maxW),
            };
            /** One entry of the apparatus: how high it is and how it is drawn. An entry is never split, and
             *  the headings queued in front of it are drawn with it (on a new page if they do not fit together). */
            type Entry = { h: number; /** baseline of the entry's first line, from its top */ labelY: number; draw: () => void; /** width of its lemma, the part that links back to the edition */ lemmaW?: number };
            const place = (e: Entry): void => {
              flushLead(e.h);
              if (!apEntryRecorded) { apEntryRecorded = true; stats.placement.apparatus.push({ job: ji, head: apHeadPage || doc.getNumberOfPages(), entry: doc.getNumberOfPages() }); }
              e.draw();
            };

            // Plain-text comments are typeset directly: lemma, "]", then the comment with the
            // usual markup (plain = italic, ((quoted)) = roman, [[SIGLUM]] = bold small, {{boxed}}).
            const textEntry = (c: VM.Comment): Entry => {
                const fs = pdfCommentFontSize;
                const lh = fs * 1.38;
                type Seg = { w: string; style: 'normal' | 'italic' | 'bold'; size: number; grey?: boolean; boxed?: boolean; sep?: boolean };
                const segs: Seg[] = [];
                const lemma = commentLemma(jobParts, c);
                if (lemma) { segs.push({ w: lemma + ']', style: 'normal', size: fs }); }
                const cat = c.category ? (getCategoryDetails(c.category)?.label || '') : '';
                if (cat) segs.push({ w: cat + ':', style: 'italic', size: fs, grey: true });
                for (const token of linkReferences(c.text || '', docRefs).split(/(\(\(.*?\)\)|\{\{.*?\}\}|\[\[.*?\]\])/g)) {
                    if (!token) continue;
                    if (token.startsWith('((')) segs.push({ w: token.replace(/\(\(|\)\)/g, ''), style: 'normal', size: fs });
                    else if (token.startsWith('[[')) segs.push({ w: token.replace(/\[\[|\]\]/g, '').toUpperCase(), style: 'bold', size: fs - 1 });
                    else if (token.startsWith('{{')) segs.push({ w: token.replace(/\{\{|\}\}/g, ''), style: 'normal', size: fs, boxed: true });
                    else segs.push({ w: token, style: 'italic', size: fs });
                }
                if (c.emendation) segs.push({ w: '(em.)', style: 'italic', size: fs, grey: true });
                // lemma bracket, category label and the emendation mark are always set off by a space
                segs.forEach((sg, i) => { if (i > 0 && (/[\]:]$/.test(segs[i - 1].w) || sg.grey)) sg.sep = true; });

                // break into lines (words keep the style of their segment; glued words wrap together)
                const lines = breakLines(segs, textColumnW, textKit);
                const height = lines.length * lh;
                return { h: height, labelY: fs, lemmaW: lemma ? textKit.width(lemma + ']', 'normal', fs) : 0, draw: () => {
                drawLines(lines, textX, cursorY + fs, lh, textKit);
                doc.setTextColor(0, 0, 0);
                cursorY += height + pdfCommentBlockGap;
                } };
            };


            // An entry whose body is a comment tree or a set of lines: like the printed apparatus the
            // lemma stands in a narrow left column, level with the staff, and the body to its right.
            const LEMMA_COL_MAX = lemmaColumnMax;
            const lemmaOf = (c: VM.Comment) => {
              const l = commentLemma(jobParts, c);
              // as in the printed volume the reading stands once: when the tree's first cell gives it
              // ("reading (note) ] variant"), the lemma column is left out
              if (c.tree && (treeRepeatsLemma(c.tree, l) || treeStartsWithTextedNotes(c.tree))) return '';
              // a tree that begins with its bracket ("uatis ] korrigiert aus uatum"): that bracket closes the lemma
              if (c.tree && treeStartsWithBracket(c.tree)) return l;
              return l ? l + ']' : '';
            };
            const lemmaColW = (c: VM.Comment): number => {
              const t = lemmaOf(c);
              if (!t) return 0;
              const w = textKit.width(t, 'normal', pdfCommentFontSize) + 8;
              return w <= LEMMA_COL_MAX ? Math.max(w, 26) : 0;   // longer: above the body
            };
            const structuredEntry = (c: VM.Comment, makeBody: (maxW: number) => Box): Entry => {
              const colW = lemmaColW(c);
              const lemma = lemmaOf(c);
              const body = makeBody(textColumnW - colW - 4);
              const above = !!lemma && colW === 0;
              // a long lemma stands above the body and wraps like text
              const lemmaLines = above ? breakLines([{ w: lemma, style: 'normal', size: pdfCommentFontSize }], textColumnW, textKit) : [];
              const aboveH = above ? lemmaLines.length * pdfCommentFontSize * 1.38 : 0;
              const mid = body.anchor ?? pdfCommentFontSize * 0.7;
              return { h: aboveH + body.h, labelY: above ? pdfCommentFontSize : mid + pdfCommentFontSize * 0.33, lemmaW: lemma ? (above ? linesWidth(lemmaLines) : colW) : 0, draw: () => {
              if (lemma) {
                if (above) drawLines(lemmaLines, textX, cursorY + pdfCommentFontSize, pdfCommentFontSize * 1.38, textKit);
                else textKit.draw(lemma, textX, cursorY + mid + pdfCommentFontSize * 0.33, 'normal', pdfCommentFontSize);
              }
              body.draw(textX + colW + (above ? 8 : 0), cursorY + aboveH, body.h);
              cursorY += aboveH + body.h + pdfCommentBlockGap - 1;
              } };
            };
            const linesBox = (c: VM.Comment, maxW: number): Box => {
              // witness siglum in a left column, its notes / text to the right (as printed)
              const sigFs = pdfCommentFontSize - 0.5;
              const sigs = (c.lines || []).map((_: any, j: number) => c.readingWitnesses?.[j] || '');
              const sigW = Math.max(0, ...sigs.map((sg) => (sg ? textKit.width(sg, 'bold', sigFs) + 8 : 0)));
              const parts: { sig: string; box: Box }[] = [];
              (c.lines || []).forEach((line: any, j: number) => {
                let box: Box | null = null;
                if (line.kind === VM.ContainerKind.ZeileContainer) box = inlineZeileBox(line, false, maxW - sigW);
                else if (line.kind === VM.ContainerKind.ParatextContainer && line.text) {
                  const ls = breakLines([{ w: line.text, style: 'italic', size: pdfCommentFontSize }], maxW - sigW, textKit);
                  box = { w: linesWidth(ls), h: ls.length * pdfCommentFontSize * 1.38, anchor: pdfCommentFontSize * 0.7, draw: (x, y) => drawLines(ls, x, y + pdfCommentFontSize, pdfCommentFontSize * 1.38, textKit) };
                }
                if (box) parts.push({ sig: sigs[j], box });
              });
              const h = parts.reduce((acc, p) => acc + p.box.h + 2, -2);
              return {
                w: sigW + Math.max(0, ...parts.map((p) => p.box.w)), h: Math.max(0, h), anchor: parts[0]?.box.anchor,
                draw: (x, y) => {
                  let cy = y;
                  for (const p of parts) {
                    if (p.sig) textKit.draw(p.sig, x, cy + (p.box.anchor ?? sigFs * 0.7) + sigFs * 0.33, 'bold', sigFs);
                    p.box.draw(x + sigW, cy, p.box.h);
                    cy += p.box.h + 2;
                  }
                },
              };
            };

            if (job.cont.globalComment) {
              // The comment on the whole document, without a label of its own (the printed volume has none).
              const box = layoutCommentTree(job.cont.globalComment, treeKit, textColumnW);
              if (box.h > 0) place({ h: box.h, labelY: 0, draw: () => { box.draw(textX, cursorY, box.h); cursorY += box.h + pdfCommentBlockGap + 2; } });
            }
            const ordered = apparatusComments(job.cont)
              .map((c, i) => ({ c, i, pos: commentStartIndex(jobParts, c) }))
              .sort((x, y) => (x.pos - y.pos) || (x.i - y.i));
            // As in the printed volume the signature of a section (A, B, 23, ...) stands in the margin in front of its first entry.
            const drawSignature = (text: string, baseline: number): void => {
              doc.setFont(fontFamily, 'normal');
              const sig = layoutSignature(text, textX - pdfMarginLeft - 4, pdfFontSize, (t, sz) => { doc.setFontSize(sz); return doc.getTextWidth(t); });
              doc.setFontSize(sig.size);
              doc.setTextColor(0, 0, 0);
              sig.lines.forEach((line, li) => doc.text(line, pdfMarginLeft, baseline - (sig.lines.length - 1 - li) * sig.size * 1.15));
              // the signature leads to its section in the edition
              const sigW = Math.max(0, ...sig.lines.map((line) => doc.getTextWidth(line)));
              linkArea(pdfMarginLeft, baseline - sig.size * 0.85 - (sig.lines.length - 1) * sig.size * 1.15, sigW, sig.size * 1.1 + (sig.lines.length - 1) * sig.size * 1.15, `sig:${ji}:${text}`);
              doc.setFontSize(pdfFontSize);
            };
            let lastSignature = '';
            const printable = printableComments(job.cont);
            // every comment is an entry of its own, also when a neighbour reads the same (two E syllables with one comment each)
            for (const { c } of ordered) {
              const type = commentType(c);
              const entry = type === 'tree' && c.tree ? structuredEntry(c, (w) => layoutCommentTree(c.tree!, treeKit, w))
                : type === 'lines' && c.lines ? structuredEntry(c, (w) => linesBox(c, w))
                : textEntry(c);
              const signature = commentSignature(job.cont, c);
              const label = signature && signature !== lastSignature ? signature : '';
              lastSignature = signature;
              const id = printable.indexOf(c);
              place({ ...entry, draw: () => {
                // the brackets of the edition lead here; the lemma leads back to the first of them
                linkPlace(`ap:${ji}:${id}`, cursorY - 4);
                // an entry whose tree gives the reading itself has no lemma column: the link then covers the start of its first cell
                const lemmaLinkW = entry.lemmaW || Math.min(160, textKit.width(commentLemma(jobParts, c) || '', 'normal', pdfCommentFontSize));
                linkArea(textX - 1, cursorY, Math.max(lemmaLinkW, 28) + 2, pdfCommentFontSize * 1.38, `ed:${ji}:${id}`);
                if (label) drawSignature(label, cursorY + entry.labelY);
                entry.draw();
              } });
            }
            flushLead(0);   // headings of a document whose comments drew nothing
        };

        // ── Source descriptions (Markdown), appended after the editions and the apparatus ────
        let descriptionStarted = false;
        let descriptionPage = 0;
        let descriptionTitle = L.description;
        const descriptionOutline: { label: string; job: number; page: number }[] = [];
        const mdMeasure = (t: string, st: FontStyle, size: number, sc?: boolean): number => {
          doc.setFont(fontFamily, st);
          if (!sc) { doc.setFontSize(size); return doc.getTextWidth(t); }
          let w = 0;
          for (const r of smallCapsRuns(t, 'mixed')) { doc.setFontSize(r.big ? size : size * SMALL_CAPS); w += doc.getTextWidth(r.text); }
          return w;
        };
        const mdHyphenate = hyphenate ? hyphenateWord : undefined;
        /** The largest stretch ratio at which a justified line is closed up (1 = every gap and every letter at the stretch the line breaker allows); a line that would need more stays ragged. */
        const MD_MAX_RATIO = 2.5;
        const justifyTally = { lines: 0, loose: 0, ragged: 0, shrunk: 0, hyphenated: 0, sum: 0 };
        let mdPlainLists = false;   // lists without bullets, the entries hanging (the literature of a description)
        let mdDenseTables = false;  // every table in the small type and close rows of a wide one (a concordance in one column: tables of two columns look like those of twelve)
        let mdTextAlign: 'left' | 'justify' = 'left';
        let mdQuoteBars: number[] = [];   // x of the rules of the block quotes around the text being drawn
        const mdImages = new Map<string, LoadedImage | null>();
        /** Draws already broken lines from `top` on, aligned within `width`; moves nothing and breaks no page. */
        const drawMdLines = (lines: MdLine[], x: number, top: number, width: number, size: number, lh: number, align: 'left' | 'center' | 'right' | 'justify' = 'left'): void => {
          lines.forEach((line, li) => {
            const by = top + li * lh + size;
            const free = width - lineWidth(line);
            const dx = align === 'center' ? free / 2 : align === 'right' ? free : 0;
            // Justified: the free room (or the excess, up to what the line breaker allows) is taken up by the gaps between words
            // (pieces that touch stay together) and by the letters, which are drawn a little wider or narrower (`GLYPH_EXPANSION`)
            // in the same ratio. A line that would have to be stretched too far (a long web address could not follow on it)
            // stays ragged: gaps of several spaces are worse than the unequal right edge.
            let gaps = 0;
            if (align === 'justify') line.forEach((p, k) => { if (k > 0 && p.x - (line[k - 1].x + line[k - 1].width) > 0.1) gaps++; });
            const space = mdMeasure(' ', 'normal', size);
            const natural = lineWidth(line);
            let ratio = 0;             // the stretch ratio of the line (negative: it is set tighter than natural)
            let extra = 0;             // the room added to each gap (pt), measured before the glyphs are scaled
            let scale = 1;             // the horizontal scale of the glyphs of the line
            if (align === 'justify' && gaps) {
              const flex = gaps * space * (free < 0 ? SPACE_SHRINK : SPACE_STRETCH) + (natural - gaps * space) * GLYPH_EXPANSION;
              ratio = free / flex;
              if (ratio >= -1.05 && ratio <= MD_MAX_RATIO) {
                scale = 1 + Math.max(-1.05, Math.min(1.5, ratio)) * GLYPH_EXPANSION;
                extra = (width / scale - natural) / gaps;
              }
              if (!dry) {      // a dry run (measuring) must not count twice
                const j = justifyTally;
                j.lines++;
                if (ratio > 1) j.loose++;
                if (ratio > MD_MAX_RATIO) j.ragged++;
                if (ratio < 0) j.shrunk++;
                if (/[-\u2013]$/.test(line[line.length - 1]?.text ?? '')) j.hyphenated++;
                j.sum += Math.min(Math.max(ratio, -1), 3) ** 2;
              }
            }
            // the line is drawn in a frame stretched horizontally about its left edge; only text in it is affected
            const x0 = x + dx;
            const framed = scale !== 1 && !dry;
            if (framed) { const raw = (doc as any).internal.write.bind((doc as any).internal); raw('q'); raw(`${scale.toFixed(5)} 0 0 1 ${(x0 * (1 - scale)).toFixed(3)} 0 cm`); }
            let moved = 0;
            for (const [k, p0] of line.entries()) {
              if (k > 0 && extra && p0.x - (line[k - 1].x + line[k - 1].width) > 0.1) moved += extra;
              const p = moved ? { ...p0, x: p0.x + moved } : p0;
              const ps = p.sup ? size * SUP_SIZE : size;
              const py = p.sup ? by - size * SUP_RISE : by;
              doc.setFont(fontFamily, p.style);
              doc.setFontSize(ps);
              if (p.grey) doc.setTextColor(PDF_KEY_GREY - 40, PDF_KEY_GREY - 40, PDF_KEY_GREY - 40); else doc.setTextColor(0, 0, 0);
              if (p.sc) {
                let cx = x + dx + p.x;
                for (const r of smallCapsRuns(p.text, 'mixed')) { doc.setFontSize(r.big ? ps : ps * SMALL_CAPS); doc.text(r.text, cx, py); cx += doc.getTextWidth(r.text); }
                doc.setFontSize(ps);
              } else doc.text(p.text, x + dx + p.x + (p.lead ?? 0), py);
              // a link stays clickable; in print it is plain text, as in the printed volume
              const url = p.href ? safeHref(p.href) : null;
              const start = url ? START_LINK.exec(url) : null;
              // `#start:<n>` leads to the start of the n-th document of the volume (a page reference of a register)
              const lx = x0 + scale * p.x;      // a link area follows the scaled letters
              if (start) linkArea(lx, by - size, p.width * scale, size + 2, `start:${start[1]}`);
              else if (url) doc.link(lx, by - size, p.width * scale, size + 2, { url });
            }
            if (framed) (doc as any).internal.write('Q');
          });
          doc.setTextColor(0, 0, 0);
        };
        /** One run of inline text, breaking lines and pages as needed. `marker` hangs in front of the first line. */
        const drawMdFlow = (ins: MdInline[], x0: number, width: number, size: number, o: { bold?: boolean; marker?: string; align?: 'left' | 'center' | 'right' | 'justify'; indent?: number; hang?: number; noHyphens?: boolean; lead?: number; onLine?: (li: number, line: MdLine, y: number, x: number) => void } = {}): void => {
          // a line that ends at a hard line break (a legend of signs in the source descriptions) is not justified either:
          // each part between breaks is laid out as a paragraph of its own, the first with the indent
          const hard = ins.findIndex((i) => i.t === '\n');
          if (o.align === 'justify' && hard > 0 && hard < ins.length - 1 && !o.hang && !o.marker && !o.onLine) {
            drawMdFlow(ins.slice(0, hard), x0, width, size, o);
            drawMdFlow(ins.slice(hard + 1), x0, width, size, { ...o, indent: 0 });
            return;
          }
          const lh = o.lead ?? size * 1.38;
          const hang = o.hang ?? 0;
          const lines = layoutInlines(ins, size, width - hang, mdMeasure, { bold: o.bold, firstW: o.indent ? width - o.indent : hang ? width : undefined, hyphenate: o.noHyphens ? undefined : mdHyphenate, justify: o.align === 'justify' });
          if (o.indent && lines[0]) lines[0] = lines[0].map((p) => ({ ...p, x: p.x + o.indent! }));
          // No orphan (the first line of a paragraph alone at the foot of a column or page) and no widow (its last line
          // alone at the head of the next): at least two lines on each side of a break; a paragraph of two or three lines
          // is not broken. Usual rule of book typesetting (German: Schusterjunge, Hurenkind).
          const n = lines.length;
          lines.forEach((line, li) => {
            checkPageOverflow(li === 0 && n >= 2 ? Math.min(n <= 3 ? n : 2, n) * lh : li === n - 2 && n >= 4 ? 2 * lh : lh);
            const lx = hang && li > 0 ? hang : 0;
            const x = x0 + (mdCols?.shift ?? 0) + lx;
            doc.setDrawColor(PDF_CORNER_GREY, PDF_CORNER_GREY, PDF_CORNER_GREY);
            doc.setLineWidth(0.8);
            for (const bx of mdQuoteBars) doc.line(bx, cursorY + 1, bx, cursorY + lh);
            if (li === 0 && o.marker) {
              doc.setFont(fontFamily, 'normal');
              doc.setFontSize(size);
              doc.setTextColor(0, 0, 0);
              doc.text(o.marker, x - 4 - doc.getTextWidth(o.marker), cursorY + size);
            }
            o.onLine?.(li, line, cursorY, x);
            // the last line of a justified paragraph stays as it is
            drawMdLines([line], x, cursorY, width - lx, size, lh, o.align === 'justify' && li === lines.length - 1 && lineWidth(line) <= width - lx ? 'left' : o.align);
            cursorY += lh;
          });
        };
        /**
         * A table as the printed volume sets its overview of a manuscript: hairlines between the rows, the head in italics,
         * and a row that has text in its first cell only ("Nach f. 98v Lakune") runs across the whole width in italics.
         * Column widths come from the text (natural if it fits, else shared out); the head is repeated in a new column or page.
         */
        const drawMdTable = (b0: Extract<MdBlock, { kind: 'table' }>, x0: number, width: number, fs: number): void => {
          // An empty head row of a table with more than three columns is not a plain list: Markdown needs a head row, so
          // the authors left it empty and set the real head (bold) in the first row, as in the synopsis of Kön D and KöAE 3.
          // That row becomes the head; a table of this width without a bold first row is ruled without a head.
          const emptyHead = b0.head.every((c) => !mdPlain(c));
          const wide = b0.head.length > 3 || mdDenseTables;
          const firstBold = !!b0.rows[0]?.some((c) => mdPlain(c)) && b0.rows[0].every((c) => !mdPlain(c) || c.every((i) => i.bold || !i.t.trim()));
          const b = emptyHead && wide && firstBold ? { ...b0, head: b0.rows[0].map((c) => c.map((i) => ({ ...i, bold: false }))), rows: b0.rows.slice(1) } : b0;
          const headless = emptyHead && wide && !firstBold;
          // tables of more than three columns in smaller type over the full width, as in the printed volume (CM II-2, Kön D)
          const size = wide ? fs - 1.5 : fs - 0.5;
          const lh = size * 1.32;
          const padX = 3.5;
          const padY = emptyHead && !wide ? 0.5 : wide ? 1.2 : 2.2;   // a plain list (empty head) is set closer
          const n = b.head.length;
          const isNote = (r: MdInline[][]) => n > 1 && !!mdPlain(r[0]) && r.slice(1).every((c) => !mdPlain(c));
          const italic = (c: MdInline[]) => c.map((i) => (i.t === '\n' ? i : { ...i, italic: true }));   // a line break in a head cell stays one (styled, it would read as a space)
          const natural = (c: MdInline[]) => Math.max(0, ...layoutInlines(c, size, 1e5, mdMeasure).map(lineWidth));
          const longest = (c: MdInline[]) => Math.max(0, ...c.flatMap((i) => i.t.split(/\s+/).map((w) => mdMeasure(w, i.bold ? 'bold' : i.italic ? 'italic' : 'normal', size, i.sc))));
          const sized = [b.head.map(italic), ...b.rows.filter((r) => !isNote(r))];
          // In a wide table a single long cell (a note on a lacuna in a folio column) wraps instead of widening its column:
          // a cell counts at most three times the median width of the filled cells of its column.
          const maxW = Array.from({ length: n }, (_, k) => {
            const ws = sized.map((r) => natural(r[k]));
            if (!wide) return Math.max(0, ...ws);
            const filled = ws.filter((v) => v > 0).sort((a, c) => a - c);
            const cap = 3 * (filled[Math.floor(filled.length / 2)] ?? 0);
            return Math.max(0, ...ws.map((v) => Math.min(v, cap)));
          });
          const minW = Array.from({ length: n }, (_, k) => Math.max(8, ...sized.map((r) => longest(r[k]))));
          const inner = Math.max(n * 10, width - n * 2 * padX);
          const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
          let colW: number[];
          const plainList = emptyHead && !wide;
          if (plainList && n >= 2 && maxW[0] <= 72 - 2 * padX) maxW[0] = minW[0] = 72 - 2 * padX;
          // a wide table with long cells spans the full width; one of short cells (a list of quires) keeps its natural widths
          if (sum(maxW) <= inner) colW = wide && sum(maxW) >= 0.6 * inner ? maxW.map((m) => (inner * m) / Math.max(1, sum(maxW)))
            : wide ? maxW.map((m) => Math.min(m + 12, m + (inner - sum(maxW)) / n)) : maxW;
          else if (sum(minW) >= inner) colW = minW.map((m) => (inner * m) / sum(minW));
          else {
            const room = inner - sum(minW);
            const want = maxW.map((m, k) => m - minW[k]);
            colW = minW.map((m, k) => m + (room * want[k]) / Math.max(1, sum(want)));
          }
          const colX0: number[] = [];
          let cx = 0;
          for (const w of colW) { colX0.push(cx + padX); cx += w + 2 * padX; }
          const tableW = cx;
          const layoutRow = (r: MdInline[][], head: boolean) => {
            if (!head && isNote(r)) {
              const lines = layoutInlines(italic(r[0]), size, tableW - 2 * padX, mdMeasure, { hyphenate: mdHyphenate });
              return { cells: [lines], note: true, h: lines.length * lh + 2 * padY };
            }
            const cells = r.map((c, k) => layoutInlines(head ? italic(c) : c, size, colW[k], mdMeasure, { hyphenate: mdHyphenate }));
            return { cells, note: false, h: Math.max(1, ...cells.map((l) => l.length)) * lh + 2 * padY };
          };
          const head = layoutRow(b.head, true);
          const body = b.rows.map((r) => layoutRow(r, false));
          const where = () => `${doc.getNumberOfPages()}:${(mdCols?.col ?? 0) + 1}`;
          const left = () => x0 + (mdCols?.shift ?? 0);
          const rule = (y: number, w: number, grey: number) => {
            doc.setDrawColor(grey, grey, grey);
            doc.setLineWidth(w);
            doc.line(left(), y, left() + tableW, y);
          };
          const drawRow = (row: { cells: MdLine[][]; note: boolean; h: number }) => {
            row.cells.forEach((lines, k) => drawMdLines(lines, left() + colX0[k], cursorY + padY, row.note ? tableW - 2 * padX : colW[k], size, lh, row.note ? 'left' : b.align[k] ?? 'left'));
            cursorY += row.h;
          };
          // a table with an empty head row is a plain list of two or three columns (editorial signs, abbreviations): no
          // head, no rules, as the printed volume sets such lists
          const plain = plainList;
          const startBlock = (): void => {
            if (plain) return;
            rule(cursorY, 0.4, 120);
            if (headless) return;
            drawRow(head);
            rule(cursorY, 0.4, 120);
          };
          checkPageOverflow((plain || headless ? 0 : head.h) + (body[0]?.h ?? 0) * (wide ? 3 : 1) + 4);
          startBlock();
          body.forEach((row, ri) => {
            const at = where();
            checkPageOverflow(row.h);
            if (where() !== at) startBlock();
            drawRow(row);
            if (ri < body.length - 1 && !plain && !wide) rule(cursorY, 0.25, 205);
          });
          if (!plain) rule(cursorY, 0.4, 120);
          cursorY += fs * 0.7;
        };
        const drawMdBlocks = (blocks: MdBlock[], x: number, width: number, fs: number): void => {
          blocks.forEach((b, bi) => {
            const gap = fs * 0.6;
            switch (b.kind) {
              case 'heading': {
                const size = fs + (b.level === 1 ? 3 : b.level === 2 ? 1.5 : 0.5);
                if (bi > 0) cursorY += size * 0.7;
                checkPageOverflow(size * 1.25 + fs * 1.38 * 2);    // a heading never ends a page alone
                drawMdFlow(b.inlines, x, width, size, { bold: true });
                cursorY += size * 0.2;
                break;
              }
              case 'paragraph':
                drawMdFlow(b.inlines, x, width, fs);
                cursorY += gap;
                break;
              case 'quote':
                mdQuoteBars = [...mdQuoteBars, x + 2];
                drawMdBlocks(b.blocks, x + 12, width - 12, fs);
                mdQuoteBars = mdQuoteBars.slice(0, -1);
                break;
              case 'code': {
                doc.setFont(fontFamily, 'normal');
                doc.setFontSize(fs - 0.5);
                for (const raw of b.text.split('\n')) {
                  const parts: string[] = doc.splitTextToSize(raw || ' ', width - 8);
                  for (const part of parts) {
                    checkPageOverflow(fs * 1.3);
                    doc.setFont(fontFamily, 'normal');
                    doc.setFontSize(fs - 0.5);
                    doc.setTextColor(PDF_KEY_GREY - 40, PDF_KEY_GREY - 40, PDF_KEY_GREY - 40);
                    doc.text(part, x + 8, cursorY + fs);
                    cursorY += fs * 1.3;
                  }
                }
                doc.setTextColor(0, 0, 0);
                cursorY += gap;
                break;
              }
              case 'table':
                drawMdTable(b, x, width, fs);
                break;
              case 'image': {
                const img = mdImages.get(b.src);
                // a number as the description (`![0.4](…)`) is the width as a fraction of the text, not a caption
                const scale = /^\s*(0?\.\d+|1(\.0+)?)\s*$/.test(b.alt) ? Number(b.alt) : 0;
                const cap = b.title || (scale ? '' : b.alt);
                if (!img) {
                  drawMdFlow([{ t: '[image: ' + (scale ? 'not available' : b.alt || 'not available') + ']', italic: true }], x, width, fs);
                  cursorY += gap;
                  break;
                }
                // at its own size (96 dpi), shrunk to the column and to most of a page
                let w = Math.min(width, scale ? Math.max(0.05, scale) * Math.max(textColumnW, width) : img.w * 0.75);
                let h = (w * img.h) / img.w;
                const maxH = (maxContentY - pdfMarginTop) * 0.8;
                if (h > maxH) { h = maxH; w = (h * img.w) / img.h; }
                const capSize = fs - 1;
                const capLines = cap ? layoutInlines([{ t: cap, italic: true }], capSize, width, mdMeasure) : [];
                checkPageOverflow(h + 3 + capLines.length * capSize * 1.38);
                doc.addImage(img.data, img.format, x + (mdCols?.shift ?? 0) + (width - w) / 2, cursorY, w, h, undefined, 'FAST');   // in the right column when two run
                cursorY += h + 3;
                if (cap) drawMdFlow([{ t: cap, italic: true }], x, width, capSize, { align: 'center' });
                cursorY += gap;
                break;
              }
              case 'rule':
                checkPageOverflow(10);
                doc.setDrawColor(PDF_KEY_GREY + 40, PDF_KEY_GREY + 40, PDF_KEY_GREY + 40);
                doc.setLineWidth(0.4);
                doc.line(x, cursorY + 4, x + width, cursorY + 4);
                cursorY += 10;
                break;
              case 'list': {
                if (mdPlainLists && !b.ordered) {
                  // entries of a bibliography: no bullets, the first line stands out, the others hang
                  b.items.forEach((it) => {
                    drawMdFlow(it.inlines, x, width, fs, { hang: fs * 1.3, align: mdTextAlign });
                    cursorY += fs * 0.15;
                    drawMdBlocks(it.blocks, x + fs * 1.3, width - fs * 1.3, fs);
                  });
                  cursorY += gap * 0.6;
                  break;
                }
                const indent = fs * 1.7;
                b.items.forEach((it, k) => {
                  drawMdFlow(it.inlines, x + indent, width - indent, fs, { marker: b.ordered ? (b.start + k) + '.' : '•', align: mdTextAlign });
                  cursorY += fs * 0.2;
                  drawMdBlocks(it.blocks, x + indent, width - indent, fs);
                });
                cursorY += gap * 0.6;
                break;
              }
            }
          });
        };
        const mdPlain = (ins: MdInline[]): string => ins.map((i) => i.t).join('').replace(/\s+/g, ' ').trim();
        /**
         * Bold text inside running text and lists becomes small capitals (the authors of the references in the printed
         * volume); a short paragraph that starts with bold text is a label and stays bold, as do tables and headings.
         */
        const smallCapsOf = (blocks: MdBlock[]): MdBlock[] => {
          const sc = (ins: MdInline[]): MdInline[] => ins.map((i) => (i.bold ? { ...i, bold: false, sc: true } : i));
          return blocks.map((b): MdBlock => {
            switch (b.kind) {
              case 'paragraph': return b.inlines[0]?.bold && mdPlain(b.inlines).length < 60 ? b : { ...b, inlines: sc(b.inlines) };
              case 'list': return { ...b, items: b.items.map((it) => ({ inlines: sc(it.inlines), blocks: smallCapsOf(it.blocks) })) };
              case 'quote': return { ...b, blocks: smallCapsOf(b.blocks) };
              default: return b;
            }
          });
        };
        const squash = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
        /**
         * A source description as the printed volume sets it: what the chapter heading above says is not said again (the
         * manuscript's name and shelfmark, the list of links to its sections); the lines on the manuscript stand apart in
         * one column; from the first section on it runs in two justified, hyphenated columns, the headings of the sections
         * in italics, paragraphs indented. A picture runs across both columns where it stands in the text, and the text
         * above it is spread evenly over the two columns.
         */
        /**
         * A paragraph that starts with a line in italics, ended by a line break (`*Editionsquellen*` + `<br>`), carries a
         * margin label: the printed volume sets such labels in italics left of the paragraph (notes on using the volume).
         */
        const marginLabelOf = (b: MdBlock): { label: MdInline[]; rest: MdInline[] } | null => {
          if (b.kind !== 'paragraph') return null;
          const k = b.inlines.findIndex((i) => i.t === '\n');
          if (k < 1 || !b.inlines.slice(0, k).every((i) => i.italic || !i.t.trim())) return null;
          return { label: b.inlines.slice(0, k), rest: b.inlines.slice(k + 1) };
        };
        /**
         * `register`: the number of columns (2 or 3) of a register (index): the paragraphs before the first other block stay across
         * the page (the introduction), the rest runs in that many columns in smaller type, ragged, its list entries hanging.
         */
        const drawMdVolume = (all: MdBlock[], sigle: string, sourceLine: string, textPart = false, wide = false, register = 0): void => {
          // a text with margin labels runs in two columns from its start, each with a narrow column of labels; it is set in
          // the measures of the notes on use of the printed volume II-2: 10 pt on 12.1 pt, columns of 79 + 147 pt, gutter 14.4 pt
          const withLabels = !register && all.some((b) => !!marginLabelOf(b) || (b.kind === 'paragraph' && hasMarginAnchors(b.inlines)));
          const count = register || 2;
          const fs = withLabels ? 10 : register ? pdfFontSize - 2 : pdfFontSize - 1;
          const LEAD = withLabels ? 12.1 : fs * 1.38;
          // a part of running text spans the whole type area from margin to margin, as in the printed volume; a source
          // description keeps to the text edge of the edition (right of the column of chant numbers)
          const X0 = textPart || wide ? pdfMarginLeft : textX;
          const TW = textPart || wide ? pageWidth - pdfMarginLeft - pdfMarginRight : textColumnW;
          let list = [...all];
          if (list[0]?.kind === 'heading' && list[0].level === 1 && mdPlain(list[0].inlines) === sigle) list.shift();
          const titles = new Set(list.flatMap((b) => (b.kind === 'heading' ? [mdPlain(b.inlines)] : [])));
          list = list.filter((b) => !(b.kind === 'list' && b.items.length && b.items.every((it) => titles.has(mdPlain(it.inlines)))));
          // in a part of running text a level-1 heading is a title of the size of the part's own title and stays in one column
          // (editorial signs, then abbreviations, on one page); the two columns start with the first smaller heading
          const at = withLabels ? 0 : register ? list.findIndex((b) => b.kind !== 'paragraph')
            : list.findIndex((b) => b.kind === 'heading' && !(textPart && b.level === 1));
          const said = new Set([sourceLine, sigle, [sourceLine, sigle].filter(Boolean).join(' | ')].filter(Boolean).map(squash));
          let lead = at < 0 ? list : list.slice(0, at);
          lead = lead.filter((b) => !(b.kind === 'paragraph' && said.has(squash(mdPlain(b.inlines)))));
          let body = at < 0 ? [] : list.slice(at);
          // (not in a text with margin labels: its bold labels stay bold)
          if (boldAsSmallCaps && !withLabels) { lead = smallCapsOf(lead); body = smallCapsOf(body); }
          for (const b of lead) {
            if (textPart && b.kind === 'heading' && b.level === 1) {
              cursorY += 22;
              checkPageOverflow(60);
              drawMdFlow(b.inlines, X0, TW, 16, { bold: true });
              cursorY += 12;
            } else if (b.kind === 'paragraph') {
              const leadFs = register ? pdfFontSize - 1 : fs;   // the introduction of a register in the size of running text
              drawMdFlow(b.inlines, X0, TW, leadFs); cursorY += leadFs * 1.2;
            }
            else drawMdBlocks([b], X0, TW, fs);
          }
          if (!body.length) return;
          const gap = withLabels ? 14.4 : register >= 3 ? 12 : 16;
          const w = (TW - (count - 1) * gap) / count;
          const lh = LEAD;
          cursorY += fs * 0.6;
          checkPageOverflow(lh * 4);
          mdPlainLists = true;
          mdDenseTables = register === 1;
          let afterHeading = true;
          const lw = withLabels ? Math.round(w * 0.35 * 10) / 10 : 0;   // the column of the margin labels inside each text column
          /** Where the last label of a column ends, so that labels of neighbouring lines do not overlap. */
          const labelEnd = new Map<string, number>();
          const drawLabel = (label: MdInline[], page: number, x: number, y: number): void => {
            if (dry || !label.length) return;
            const bold = label.every((i) => i.bold || !i.t.trim());
            const ins = label.map((i) => ({ ...i, italic: !bold, bold }));
            const st: FontStyle = bold ? 'bold' : 'italic';
            // labels break between words; a word wider than the label column ("Transkriptionsäquivalente") is hyphenated
            const longWord = ins.some((i) => i.t.split(/\s+/).some((wd) => mdMeasure(wd, st, fs, i.sc) > lw - 6));
            const lines = layoutInlines(ins, fs, lw - 6, mdMeasure, { hyphenate: longWord ? mdHyphenate : undefined });
            const key = `${page}:${x}`;
            const top = Math.max(y, labelEnd.get(key) ?? -1);
            const here = doc.getNumberOfPages();
            if (page !== here) doc.setPage(page);
            drawMdLines(lines, x, top, lw - 6, fs, LEAD, 'left');
            if (page !== here) doc.setPage(here);
            labelEnd.set(key, top + lines.length * LEAD);
          };
          /** A paragraph with its margin labels: the text in the text column, each label beside the line of its word. */
          const drawLabelled = (ins: MdInline[], anchors: MarginAnchor[]): void => {
            const boldStart = anchors[0]?.word === 0 && anchors[0].label.every((i) => i.bold || !i.t.trim());
            checkPageOverflow(LEAD * 2);
            const seen: { start: number; end: number; page: number; y: number; x: number }[] = [];
            let words = 0;
            let prevHyphen = false;
            drawMdFlow(ins, X0 + lw, w - lw, fs, {
              align: 'justify', lead: LEAD, indent: afterHeading || boldStart ? 0 : fs * 1.28,
              onLine: (_li, line, y, x) => {
                const start = words;
                line.forEach((p, k) => {
                  const fresh = k === 0 ? !(prevHyphen && /^[a-zäöüß]/.test(p.text)) : p.x > line[k - 1].x + line[k - 1].width + 0.5;
                  if (fresh && p.text.trim()) words++;
                });
                const last = line[line.length - 1];
                prevHyphen = !!last && /\p{L}-$/u.test(last.text);
                seen.push({ start, end: words, page: doc.getNumberOfPages(), y, x: x - lw });
              },
            });
            for (const a of anchors) {
              const at = seen.find((l) => a.word < l.end) ?? seen[seen.length - 1];
              if (at) drawLabel(a.label, at.page, at.x, at.y);
            }
            afterHeading = false;
          };
          const drawText = (blocks: MdBlock[]): void => {
            blocks.forEach((b, bi) => {
              const ml = withLabels ? marginLabelOf(b) : null;
              if (withLabels && b.kind === 'heading') {
                // bold, above the text column (not above the labels), as the sections of the notes in the printed volume
                if (cursorY > mdCols!.top) cursorY += 18;
                checkPageOverflow(LEAD * 4);
                drawMdFlow(b.inlines, X0 + lw, w - lw, 11.5, { bold: true, lead: LEAD });
                cursorY += 7;
                afterHeading = true;
              } else if (ml) {
                drawLabelled(ml.rest, [{ word: 0, label: ml.label }]);
              } else if (withLabels && b.kind === 'paragraph') {
                const { inlines, anchors } = extractMarginAnchors(b.inlines);
                drawLabelled(inlines, anchors);
              } else if (withLabels) {
                drawMdBlocks([b], X0 + lw, w - lw, fs);
                afterHeading = false;
              } else if (b.kind === 'heading') {
                if (cursorY > mdCols!.top) cursorY += fs * 0.9;
                checkPageOverflow(lh * 3 + (blocks[bi + 1]?.kind === 'table' ? lh * 4 : 0));    // a heading never ends a column alone, nor stands apart from its table
                drawMdFlow(b.inlines.map((i) => ({ ...i, italic: true })), X0, w, fs);
                afterHeading = true;
              } else if (b.kind === 'paragraph') {
                drawMdFlow(b.inlines, X0, w, fs, { align: 'justify', indent: afterHeading ? 0 : fs * 1.3 });
                afterHeading = false;
              } else {
                drawMdBlocks([b], X0, w, fs);
                afterHeading = false;
              }
            });
          };
          /** Two columns from here on, filled up to `limit` (the bottom of the page if not given). */
          const columns = (blocks: MdBlock[], limit?: number, last?: { after: number; h: number }): { second: boolean; end: number; breaks: number } => {
            mdCols = { w, gap, shift: 0, col: 0, count, top: cursorY, firstEnd: 0, limit, last };
            mdTextAlign = register ? 'left' : 'justify';   // the entries of a register are ragged
            mdPageBreaks = 0;
            const resume = afterHeading;
            drawText(blocks);
            const r = { second: mdCols.col > 0, end: Math.max(cursorY, mdCols.firstEnd), breaks: mdPageBreaks };
            afterHeading = resume;
            mdCols = null;
            mdTextAlign = 'left';
            return r;
          };
          /** The text laid out in two columns of the same length, as far as it fits on the page. */
          const balanced = (blocks: MdBlock[]): void => {
            if (!blocks.length) return;
            checkPageOverflow(lh * 4);
            const top = cursorY;
            let total = 0;
            dryRun(() => { total = columns(blocks, Infinity).end - top; });
            const fits = (h: number): boolean => {
              let ok = false;
              dryRun(() => { const r = columns(blocks, top + h); ok = r.breaks === 0 && (!r.second || r.end <= top + h + 0.01); });
              return ok;
            };
            let lo = total / count;
            // a register fills the columns of its last page evenly, however many columns the text needs; other texts only
            // when everything fits into one column's height
            let hi = register ? Math.min(total, maxContentY - top) : total;
            if ((!register && top + hi > maxContentY) || !fits(hi)) { cursorY = columns(blocks).end; return; }
            while (hi - lo > 1) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
            const done = columns(blocks, top + hi);
            cursorY = done.end;
          };
          /** A text over several pages: the full pages as they come, the last page with two columns of the same length, so
           *  that the next text can follow below it (otherwise its left column reached the bottom and the next manuscript
           *  always began a new page). */
          const balancedTail = (blocks: MdBlock[]): void => {
            if (!blocks.length) return;
            checkPageOverflow(lh * 4);
            let breaks = 0;
            dryRun(() => { breaks = columns(blocks).breaks; });
            if (breaks === 0) { balanced(blocks); return; }
            const fits = (h: number): boolean => {
              let ok = false;
              dryRun(() => { const r = columns(blocks, undefined, { after: breaks, h }); ok = r.breaks === breaks && (!r.second || r.end <= pdfMarginTop + h + 0.01); });
              return ok;
            };
            let lo = 0;
            let hi = maxContentY - pdfMarginTop;
            if (!fits(hi)) { cursorY = columns(blocks).end; return; }
            while (hi - lo > 1) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
            cursorY = columns(blocks, undefined, { after: breaks, h: hi }).end;
          };
          // pictures and wide tables (more than three columns) across both columns; the text around them in columns
          const fullWidth = (b: MdBlock): boolean => (b.kind === 'image' && !(/^\s*0?\.[0-3]\d*\s*$/.test(b.alt) || /^\s*0?\.4\s*$/.test(b.alt))) || (b.kind === 'table' && b.head.length > 3 && !register);   // a register keeps its tables in the column
          let pending: MdBlock[] = [];
          for (const b of body) {
            if (!fullWidth(b)) { pending.push(b); continue; }
            // A short paragraph that ends with a colon right before a wide table introduces it ("Tropen zu den Antiphonen
            // … in Kön D und …:"). The printed volume sets it as the caption below the table, without the colon.
            const prev = pending[pending.length - 1];
            const intro = b.kind === 'table' && prev?.kind === 'paragraph' && /:\s*$/.test(mdPlain(prev.inlines)) && mdPlain(prev.inlines).length < 300 ? prev : null;
            if (intro) pending = pending.slice(0, -1);
            balancedTail(pending);   // a text over a page before the picture or table ends in balanced columns too
            pending = [];
            cursorY += fs * 0.6;
            drawMdBlocks([b], X0, TW, fs);
            if (intro) {
              const inl = intro.inlines.map((i) => ({ ...i }));
              const last = inl[inl.length - 1];
              last.t = last.t.replace(/\s*:\s*$/, '');
              cursorY -= fs * 0.3;
              drawMdFlow(inl.map((i) => ({ ...i, italic: !i.italic })), X0, TW, fs - 1);
            }
            cursorY += fs * 0.6;
          }
          balancedTail(pending);
          mdPlainLists = false;
          mdDenseTables = false;
          cursorY += fs * 1.2;
        };
        const imageSources = (blocks: MdBlock[], into: Set<string>): void => {
          for (const b of blocks) {
            if (b.kind === 'image') into.add(b.src);
            else if (b.kind === 'quote') imageSources(b.blocks, into);
            else if (b.kind === 'list') for (const it of b.items) imageSources(it.blocks, into);
          }
        };
        const drawDescriptions = async (): Promise<void> => {
          const withText: { job: number; blocks: MdBlock[] }[] = [];
          const seen = new Set<string>();
          jobs.forEach((job, ji) => {
            const key = sourceKeyOf(job);
            if (seen.has(key)) return;
            seen.add(key);
            const blocks = parseMarkdown(sourceDescription(job.source));
            if (blocks.length) withText.push({ job: ji, blocks });
          });
          if (!withText.length) return;
          // pictures are fetched first, so that drawing can stay in one go
          const srcs = new Set<string>();
          for (const w of withText) imageSources(w.blocks, srcs);
          await Promise.all([...srcs].map(async (src) => { mdImages.set(src, await loadImage(src)); }));
          if (hyphenate) await loadHyphenation();
          descriptionTitle = withText.length > 1 ? L.descriptions : L.description;
          doc.addPage();
          cursorY = pdfMarginTop;
          descriptionPage = editionPage();
          descriptionStarted = true;
          markPart(descriptionTitle);
          drawReportPartTitle(descriptionTitle);
          withText.forEach(({ job: ji, blocks }, k) => {
            if (multi) {
              // the manuscript as a chapter heading, like in the apparatus
              checkPageOverflow(80);
              if (k > 0) cursorY += 22;   // more room before the heading than after it
              cursorY += 10;
              descriptionOutline.push({ label: sourceLabelOf(ji), job: ji, page: editionPage() });
              drawChapterBlock(ji, textX, textColumnW, false, true);
            } else checkPageOverflow(60);
            apparatusSpans.push({ job: ji, from: doc.getNumberOfPages() });   // the running head names this manuscript
            mdQuoteBars = [];
            drawMdVolume(blocks, siglumOf(ji), sourceLineOf(jobs[ji]));
          });
        };

        // ── Parts of running text (Markdown): notes on the volume, introduction, literature … (opts.textParts) ──
        type TextPlace = 'front' | 'report' | 'back';
        const textPartRows: { title: string; page: number; front: boolean; place: TextPlace }[] = [];
        const textPartNames = new Set<string>();
        let backParts = 0;   // text parts behind the critical report drawn so far
        /** A part of running text: front parts start on the page the edition would start on, back parts on a new page. */
        const textTitleTop = (s as any).pdfTextPartTitle === 'top';
        /** `pdfNotationWide`: the notation documentation (its headings and Markdown) across the whole type area. */
        const notationWide = !!(s as any).pdfNotationWide;
        const drawTextPart = async (tp: PdfTextPart, front: boolean, place: TextPlace = front ? 'front' : 'back'): Promise<void> => {
          // `{{page:<document>}}` becomes the page on which that document starts: known only behind the edition (print/page-references.ts)
          const starts = place === 'front' ? undefined : documentStarts(docEntries.map((e) => ({ ids: [jobs[e.job].document.id, jobs[e.job].document.dokumenten_id], page: e.page, index: e.job })));
          const refs = expandPageReferences(tp.markdown || '', starts, links);
          if (refs.resolved || refs.missing.length) {
            const seen = stats.pageReferences ?? { resolved: 0, missing: [] };
            seen.resolved += refs.resolved;
            for (const m of refs.missing) if (!seen.missing.includes(m)) seen.missing.push(m);
            stats.pageReferences = seen;
          }
          const blocks = parseMarkdown(refs.markdown);
          const srcs = new Set<string>();
          imageSources(blocks, srcs);
          await Promise.all([...srcs].map(async (src) => { mdImages.set(src, await loadImage(src)); }));
          if (hyphenate) await loadHyphenation();
          // a front part starts on the page left free by the part before it (or the first page behind the front pages)
          if (!front) { doc.addPage(); cursorY = pdfMarginTop; }
          // main parts start on a right-hand page: the front parts and the first part behind the report (the registers that follow it,
          // short as they are, come on the next page); the parts of the critical report follow its page
          if (place === 'back') backParts++;
          if (tp.recto !== false && (front || (place === 'back' && backParts === 1))) startOnRecto();
          const title = (tp.title || '').trim();
          textPartRows.push({ title, page: editionPage(), front, place });
          textPartNames.add(title);
          markPart(title);
          if (volumeParts && textTitleTop && title) {
            // `pdfTextPartTitle: 'top'` (the printed volume): the title bold and black at the top of the page, without a rule
            // of its own (the running head above has one), and the text follows on the same page
            // positions of volume II-2: title baseline 11.3 pt below the top margin, first text baseline 45.9 pt below it
            const ty = pdfMarginTop + 11.3;
            doc.setFont(fontFamily, 'bold');
            doc.setFontSize(16);
            doc.setTextColor(0, 0, 0);
            doc.text(title, pdfMarginLeft, ty);
            doc.setFont(fontFamily, 'normal');
            cursorY = ty + 29.9;
          } else if (volumeParts) drawPartPage(title);
          else if (title) cursorY = drawHeading(title, textX, cursorY + 3, textColumnW, 10) + 2;
          mdQuoteBars = [];
          if (blocks.length) drawMdVolume(blocks, '', '', true, false, tp.columns === 1 || tp.columns === 2 || tp.columns === 3 ? tp.columns : 0);
          if (front) { doc.addPage(); cursorY = pdfMarginTop; }
        };

        // ── Notation documentation: per manuscript the neume table and strips of the lines its signs stand in ──
        let notationStarted = false;
        let notationPage = 0;
        const notationOutline: { label: string; job: number; page: number }[] = [];
        const notationProblems: string[] = [];
        const notationSetup = readSetup(opts.settings);
        const notationDocOf = (job: PdfDocJob): NotationDoc => buildNotationDoc(job.source || {}, notationSetup);
        const hasNotation = (nd: NotationDoc) => nd.rows.length > 0 || nd.strips.length > 0;
        // `pdfNotationMarkdownField` names a source field that holds a notation documentation written as Markdown (with
        // pictures by URL); it is printed in the part of the notation documentation, behind the table built from the neume
        // equivalents, if there is one.
        const notationMdField = String((opts.settings as any)?.pdfNotationMarkdownField || '').trim();
        // `pdfNotationPatternsField`: a source field with the pattern codes of a manuscript, one per line; with the option
        // `neumeTree` the tree of these patterns follows the Markdown documentation (a manuscript without equivalents file)
        const notationPatternsField = String((opts.settings as any)?.pdfNotationPatternsField || '').trim();
        // `pdfNeumeTreeMaxNotes`, `pdfNeumeTreeSpecialSigns: false`: the tree shows only patterns of up to n notes, and none
        // with a special sign (liquescence, oriscus, quilisma, strophicus …; the virga counts as an ordinary sign)
        const treeMax = Number((opts.settings as any)?.pdfNeumeTreeMaxNotes) || 0;
        const treeSpecial = (opts.settings as any)?.pdfNeumeTreeSpecialSigns !== false;
        const treeShowCodes = (opts.settings as any)?.pdfNeumeTreeCodes !== false;   // false: the signs without their codes
        const treeCodes = (codes: string[]): string[] => codes.filter((c) => {
          const p = parseTreeCode(c);
          return !!p && (!treeMax || p.count <= treeMax) && (treeSpecial || !hasSpecialSign(c));
        });
        const notationPatternsOf = (job: PdfDocJob): string[] => notationPatternsField
          ? sourceFieldText(job.source, notationPatternsField).split(/\r?\n/).map((c) => c.trim()).filter(Boolean) : [];
        const notationMarkdownOf = (job: PdfDocJob): MdBlock[] => notationMdField ? parseMarkdown(sourceFieldText(job.source, notationMdField)) : [];
        const drawNotations = async (): Promise<void> => {
          const withDoc: { job: number; nd: NotationDoc; md: MdBlock[] }[] = [];
          const seen = new Set<string>();
          jobs.forEach((job, ji) => {
            const key = sourceKeyOf(job);
            if (seen.has(key)) return;
            seen.add(key);
            // the table of transcription equivalents only for a source that has an equivalents file of its own: without one
            // the table would list the default sign set, which says nothing about this manuscript
            const own = ((job.source as any)?.equivalents?.length ?? 0) > 0 || ((job.source as any)?.annotationItems?.length ?? 0) > 0;
            const nd0 = notationDocOf(job);
            const nd: NotationDoc = own ? nd0 : { ...nd0, rows: [], strips: [] };
            const md = notationMarkdownOf(job);
            if (hasNotation(nd) || md.length) withDoc.push({ job: ji, nd, md });
          });
          if (!withDoc.length) return;
          {
            // pictures of a notation documentation written as Markdown are fetched first, as for the descriptions
            const srcs = new Set<string>();
            for (const w of withDoc) imageSources(w.md, srcs);
            await Promise.all([...srcs].map(async (src) => { mdImages.set(src, await loadImage(src)); }));
            if (hyphenate && withDoc.some((w) => w.md.length)) await loadHyphenation();
          }
          doc.addPage();
          cursorY = pdfMarginTop;
          notationPage = editionPage();
          notationStarted = true;
          markPart(L.notation);
          drawReportPartTitle(L.notation);
          // in the layout of the printed volume the notation documentation spans the type area from margin to margin
          const nx = notationWide ? pdfMarginLeft : textX;
          const nw = notationWide ? pageWidth - pdfMarginLeft - pdfMarginRight : textColumnW;
          const host: NotationHost = {
            doc, fontFamily, fs: pdfFontSize - 1, x: textX, width: textColumnW, top: pdfMarginTop, bottom: maxContentY, noImage: L.noImage,
            newPage: () => { doc.addPage(); cursorY = pdfMarginTop; return pdfMarginTop; },
          };
          for (let k = 0; k < withDoc.length; k++) {
            const { job: ji, nd, md } = withDoc[k];
            const job = jobs[ji];
            opts.onProgress?.('Notation ' + siglumOf(ji), k, withDoc.length);
            // the images are fetched first; a manuscript starts on a page of its own, as in the printed volume
            const { pictures, problems } = await loadStripPictures(nd.strips, (job.source as any)?.iiifManifestUrl,
              (d, t) => opts.onProgress?.(`Notation ${siglumOf(ji)}: strip ${d} of ${t}`, k, withDoc.length),
              await loadStripImages((job.source as any)?.id));
            for (const p of problems) notationProblems.push(`${siglumOf(ji) || 'Manuscript'}: ${p}`);
            if (k > 0) { doc.addPage(); cursorY = pdfMarginTop; }
            if (multi) {
              cursorY += 10;
              notationOutline.push({ label: sourceLabelOf(ji), job: ji, page: editionPage() });
              drawChapterBlock(ji, nx, nw, false, true);
            }
            apparatusSpans.push({ job: ji, from: doc.getNumberOfPages() });   // the running head names this manuscript
            cursorY += 4;
            if (nd.rows.length) {
              cursorY = drawSubheading(host, L.equivalents, cursorY);
              cursorY = drawEquivalents(host, nd, cursorY);
            }
            cursorY = drawNotes(host, nd, notationNotes(job.source), cursorY);
            // the signs of the lines follow the table at once, and the tree comes last: it needs room and
            // would leave a gap in front of it
            if (nd.strips.length) {
              cursorY = drawStrips(host, nd.strips, pictures, cursorY + 16, L.inventory);
            }
            if (opts.neumeTree && nd.rows.length) {
              cursorY = drawNeumeTree(host, treeCodes(nd.rows.map(r => r.pattern)), cursorY + 16, L.tree, { codes: treeShowCodes });
            }
            if (md.length) {
              mdQuoteBars = [];
              drawMdVolume(md, siglumOf(ji), sourceLineOf(job), false, notationWide);
              const codes = opts.neumeTree && !nd.rows.length ? treeCodes(notationPatternsOf(job)) : [];
              if (codes.length) cursorY = drawNeumeTree({ ...host, x: nx, width: nw }, codes, cursorY + 16, L.tree, { codes: treeShowCodes });
            }
          }
        };

        // ── Render, lay out, then the apparatus ─────────────────────────────────────────────
        // Volume style needs more than one part: the edition plus an apparatus or descriptions that exist.
        {
          const hasApparatus = !!opts.apparatus && jobs.some((j) => apparatusComments(j.cont).length > 0 || j.cont.globalComment);
          const hasDescriptions = !!opts.sourceDescriptions && jobs.some((j) => parseMarkdown(sourceDescription(j.source)).length > 0);
          const hasNotationDocs = !!opts.notationDocumentation && jobs.some((j) => hasNotation(notationDocOf(j)) || notationMarkdownOf(j).length > 0);
          const hasTextParts = !!(opts.textParts?.front?.length || opts.textParts?.report?.length || opts.textParts?.back?.length);
          multiPart = hasApparatus || hasDescriptions || hasNotationDocs || hasTextParts;
          volumeParts = partStyle === 'volume' && multiPart;
          for (const tp of opts.textParts?.front ?? []) await drawTextPart(tp, true);
          // a job without documents has no edition after its front parts: the page that the last part left free is not needed
          if (!jobs.length && doc.getNumberOfPages() > 1) doc.deletePage(doc.getNumberOfPages());
          // a job without documents has no edition part: its pages belong to the text parts
          if (volumeParts && jobs.length) startOnRecto();
          if (opts.textParts?.front?.length && jobs.length) markPart(L.edition);
          if (volumeParts && jobs.length) drawPartPage(L.edition);
        }
        for (let ji = 0; ji < jobs.length; ji++) {
          opts.onProgress?.('Rendering ' + (jobs[ji].document.dokumenten_id || jobs[ji].document.textinitium || ''), ji, jobs.length);
          let gap = 0;
          if (multi && chapterFirst[ji] && chapterNewPage) {
            // a manuscript starts a new page with its chapter heading
            if (ji > 0) { doc.addPage(); cursorY = pdfMarginTop; }
          } else if (ji > 0) {
            if (opts.newPagePerDocument) { doc.addPage(); cursorY = pdfMarginTop; }
            // otherwise the next document follows with a gap (left out at the top of a page); its headings,
            // metadata and first system are kept together by `layoutDocument`
            // A manuscript's heading begins a block: more room before it than inside the block (between the heading and the
            // first document), as white space joins what belongs together.
            else gap = pdfVerticalSpace * (multi && chapterFirst[ji] && chapterHeadings ? 4 : 2) + 6;
          }
          await layoutDocument(jobs[ji], ji, gap);
          if (multi && showBox) {
            // related documents that another document already shows: a line that points to it, in its place
            for (const note of see[ji]) {
              const draw = () => drawSeeLine(note);
              defer(dryRun(draw), draw);
              flushLead(0);
            }
          }
        }
        // the critical report: its own parts of running text first (literature sigla in the printed volume), then the parts
        // behind the edition in the order of the setting `pdfPartOrder` (the printed volume: descriptions, notation, apparatus)
        const reportStartPage = doc.getNumberOfPages() + 1;
        // the printed volume opens its critical report with a page of its own ("Kritischer Bericht"), then each part starts
        // with its title at the top of a page (`pdfTextPartTitle: 'top'`)
        const reportTitleText = String((s as any).pdfReportTitle || '').trim();
        const reportPartPage = volumeParts && (s as any).pdfTextPartTitle === 'top' && !!reportTitleText;
        let reportPage = 0;
        if (reportPartPage) {
          doc.addPage();
          startOnRecto();
          reportPage = editionPage();
          markPart(reportTitleText);
          const x = pageWidth * 0.4;
          const y = pageHeight * 0.288;
          partPages.add(doc.getNumberOfPages());
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(24);
          doc.setTextColor(120, 120, 120);
          doc.text(reportTitleText, x, y);
          doc.setDrawColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
          doc.setLineWidth(0.5);
          doc.line(x, y + 10, pageWidth, y + 10);
          doc.setTextColor(0, 0, 0);
        }
        for (const tp of opts.textParts?.report ?? []) await drawTextPart(tp, false, 'report');
        for (const part of partOrder((s as any).pdfPartOrder)) {
          if (part === 'apparatus' && opts.apparatus) {
            for (let ji = 0; ji < jobs.length; ji++) {
              opts.onProgress?.('Apparatus ' + (jobs[ji].document.dokumenten_id || ''), ji, jobs.length);
              await drawApparatusFor(jobs[ji], ji);
            }
          } else if (part === 'descriptions' && opts.sourceDescriptions) {
            opts.onProgress?.('Source description', jobs.length, jobs.length);
            await drawDescriptions();
          } else if (part === 'notation' && opts.notationDocumentation) {
            opts.onProgress?.('Notation documentation', jobs.length, jobs.length);
            await drawNotations();
          }
        }
        for (const tp of opts.textParts?.back ?? []) await drawTextPart(tp, false);
        stats.documents = docEntries.map((e) => ({ id: jobs[e.job].document.dokumenten_id || '', page: e.page }));
        if (justifyTally.lines) stats.justification = { lines: justifyTally.lines, loose: justifyTally.loose, ragged: justifyTally.ragged, shrunk: justifyTally.shrunk, hyphenated: justifyTally.hyphenated, meanSquare: Math.round((justifyTally.sum / justifyTally.lines) * 1000) / 1000 };
        stats.apparatusPage = apparatusStarted ? apparatusPage : 0;
        stats.descriptionPage = descriptionStarted ? descriptionPage : 0;
        stats.notationPage = notationStarted ? notationPage : 0;
        stats.notationProblems = notationProblems;

        // ── Title page: title, source and — for one document — its metadata table, for several
        //    documents the contents table (ID, incipit, genre, page) ─────────────────────────────
        if (opts.cover) {
          doc.setPage(1);
          drawCover(doc, opts.cover.template, makeLookup(jobs, opts.settings, opts.cover.template.variables, { titel: opts.title, gruppe: opts.cover.group, gruppenfeld: opts.cover.groupField, gruppenteile: opts.cover.groupParts }), fontFamily);
        }
        extraCovers.forEach((c, k) => {
          doc.setPage((opts.cover ? 1 : 0) + k + 1);
          drawCover(doc, c.template, makeLookup(jobs, opts.settings, c.template.variables, { titel: opts.title, gruppe: c.group ?? opts.cover?.group, gruppenfeld: opts.cover?.groupField, gruppenteile: opts.cover?.groupParts }), fontFamily);
        });
        if (useTitlePage) {
          const cx = pageWidth / 2;
          const keyX = cx - 9;
          const valX = cx + 9;
          const valW = Math.max(60, pageWidth - pdfMarginRight - valX);
          const startNewTitlePage = (): number => {
            const target = titlePageCount + 1 - trailingBlank;   // before a trailing blank page
            doc.insertPage(target);      // behind the existing title pages, before the edition
            titlePageCount++;
            doc.setPage(target);
            return pdfMarginTop + 10;
          };
          doc.setPage(coverPages + 1);
          // Several documents: no automatic title block — only a title of one's own, if one was given
          // (the contents then start at the top of the page). The cover carries the title already.
          const ownTitle = multi && !opts.cover && !extraCovers.length ? (opts.title || '').trim() : '';
          let y = multi && !ownTitle ? pdfMarginTop + 10 : Math.max(pdfMarginTop + 30, pageHeight * 0.17);
          doc.setTextColor(0, 0, 0);
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(PDF_TITLE_PAGE_SIZE);
          if (!multi || ownTitle) {
            const mainTitle = multi ? ownTitle : titleOf(jobs[0]);
            for (const line of doc.splitTextToSize(mainTitle, printWidth - 60)) {
              doc.text(line, cx, y, { align: 'center' });
              y += PDF_TITLE_PAGE_SIZE * 1.22;
            }
            if (!multi) {
              const subtitle = headOf(0);
              if (subtitle && subtitle !== mainTitle) {
                y += 4;
                doc.setFontSize(pdfFontSize + 1);
                doc.setTextColor(PDF_KEY_GREY - 30, PDF_KEY_GREY - 30, PDF_KEY_GREY - 30);
                doc.text(subtitle, cx, y, { align: 'center' });
                y += 10;
              }
            }
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.5);
            doc.line(cx - 22, y, cx + 22, y);
            y += 34;
          }

          if (!multi && opts.includeMetadata) {
            // One document: its metadata as a quiet two-column table (keys light grey, right-aligned).
            for (const item of inlineMetadataItems(jobs[0].document, opts.settings)) {
              doc.setFontSize(metaFontSize + 0.5);
              const lines: string[] = doc.splitTextToSize(String(item.val), valW);
              const rowH = lines.length * (metaFontSize + 0.5) * 1.35 + 3;
              if (y + rowH > maxContentY) y = startNewTitlePage();
              doc.setFont(fontFamily, 'normal');
              doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
              doc.text(item.label, keyX, y, { align: 'right' });
              doc.setTextColor(0, 0, 0);
              lines.forEach((l, li) => doc.text(l, valX, y + li * (metaFontSize + 0.5) * 1.35));
              y += rowH;
            }
          }

          if (multi && opts.contents !== false) {
            // Contents: one row per document — ID, incipit, genre (light grey) — with dot leaders
            // and the page the document starts on; the apparatus is listed after them.
            // Hierarchy as in the printed volume's contents: part (Edition / Critical Apparatus) >
            // manuscript (chapter) > documents, each with the framed running number.
            type Row = { id: string; incipit: string; genre: string; page: number; plain?: boolean; chapter?: boolean; indent: number; depth: number; num?: string; bookmarkOnly?: boolean; sub?: string[] };
            const rows: Row[] = [];
            const withUnits = units.some(Boolean);   // plays inside the manuscripts' chapters: a row for each play, the documents one step further in
            const docIndent = (chapterRows ? 24 : 12) + (withUnits ? 12 : 0);
            const docDepth = (chapterRows ? 2 : 1) + (withUnits ? 1 : 0);
            // the contents list the manuscripts only, like the printed volume; the documents stay in the bookmarks
            const manuscriptsOnly = contentsEdition !== 'documents';
            const twoLineChapters = (s as any).pdfContentsChapterLines === 'two';
            for (const t of textPartRows.filter((r) => r.front)) rows.push({ id: '', incipit: t.title, genre: '', page: t.page, plain: true, chapter: true, indent: 0, depth: 0 });
            rows.push({ id: '', incipit: L.edition, genre: '', page: (docEntries[0]?.page ?? 1) - (volumeParts ? 1 : 0), plain: true, chapter: true, indent: 0, depth: 0 });
            docEntries.forEach((e) => {
              const j = jobs[e.job];
              if (chapterRows && chapterFirst[e.job]) {
                // `pdfContentsChapterLines: 'two'`: the chapter's name, and below it the shelfmark and siglum of each manuscript (the printed volume)
                if (twoLineChapters) rows.push({ id: '', incipit: (chapterCount > 1 ? chapterNo[e.job] + '. ' : '') + (placeOf(e.job) || siglumOf(e.job)), genre: '', page: e.page, plain: true, indent: 12, depth: 1, sub: membersOf(e.job).map(headOf) });
                else rows.push({ id: '', incipit: chapterLabelOf(e.job), genre: '', page: e.page, plain: true, indent: 12, depth: 1 });
              }
              if (units[e.job]) rows.push({ id: '', incipit: unitTitleOf(e.job), genre: unitFirstValue(e.job), page: e.page, plain: true, indent: docIndent - 12, depth: docDepth - 1 });
              rows.push({ id: j.document.dokumenten_id || '', incipit: j.document.textinitium || '', genre: genreOf(j.document), page: e.page, indent: docIndent, depth: docDepth, num: boxTextOf(e.job), bookmarkOnly: manuscriptsOnly });
            });
            const partRows: Record<PdfPartKey, () => void> = {
              apparatus: () => {
                if (!apparatusStarted) return;
                rows.push({ id: '', incipit: L.apparatus, genre: '', page: apparatusPage, plain: true, chapter: true, indent: 0, depth: 0 });
                for (const ao of apparatusOutline) {
                  if (ao.depth === 1 && chapterRows) rows.push({ id: '', incipit: ao.label, genre: '', page: ao.page, plain: true, indent: 12, depth: 1, bookmarkOnly: contentsApparatus === 'none' });
                  else {
                    const j = jobs[ao.job];
                    rows.push({ id: j.document.dokumenten_id || '', incipit: j.document.textinitium || '', genre: genreOf(j.document), page: ao.page, indent: docIndent, depth: docDepth, num: boxTextOf(ao.job), bookmarkOnly: contentsApparatus !== 'documents' });
                  }
                }
              },
              descriptions: () => {
                if (!descriptionStarted) return;
                rows.push({ id: '', incipit: descriptionTitle, genre: '', page: descriptionPage, plain: true, chapter: true, indent: 0, depth: 0 });
                if (chapterRows) for (const d of descriptionOutline) rows.push({ id: '', incipit: d.label, genre: '', page: d.page, plain: true, indent: 12, depth: 1 });
              },
              notation: () => {
                if (!notationStarted) return;
                rows.push({ id: '', incipit: L.notation, genre: '', page: notationPage, plain: true, chapter: true, indent: 0, depth: 0 });
                if (chapterRows) for (const d of notationOutline) rows.push({ id: '', incipit: d.label, genre: '', page: d.page, plain: true, indent: 12, depth: 1 });
              },
            };
            // `pdfReportTitle` ("Kritischer Bericht"): one heading over the report's text parts and the parts behind the edition,
            // which move one step in, as in the printed volume
            const reportTitle = String((s as any).pdfReportTitle || '').trim();
            const reportFrom = rows.length;
            for (const t of textPartRows.filter((r) => r.place === 'report')) rows.push({ id: '', incipit: t.title, genre: '', page: t.page, plain: true, chapter: true, indent: 0, depth: 0 });
            for (const part of partOrder((s as any).pdfPartOrder)) partRows[part]();
            if (reportTitle && rows.length > reportFrom) {
              const inner = rows.splice(reportFrom).map((r) => ({ ...r, indent: r.indent + 12, depth: r.depth + 1, chapter: r.depth === 0 ? false : r.chapter }));
              rows.push({ id: '', incipit: reportTitle, genre: '', page: reportPage || (inner.find((r) => !r.bookmarkOnly)?.page ?? reportStartPage), plain: true, chapter: true, indent: 0, depth: 0 }, ...inner);
            }
            for (const t of textPartRows.filter((r) => r.place === 'back')) rows.push({ id: '', incipit: t.title, genre: '', page: t.page, plain: true, chapter: true, indent: 0, depth: 0 });
            if (y + 40 > maxContentY) y = startNewTitlePage();
            if (volumeParts && textTitleTop) {
              // like the titles of the text parts: bold and black at the top, no rule (the printed volume)
              doc.setFont(fontFamily, 'bold');
              doc.setFontSize(16);
              doc.setTextColor(0, 0, 0);
              doc.text(L.contents, pdfMarginLeft, y + 11.3);
              y += 11.3 + 29.9;
            } else y = drawHeading(L.contents, textX, y, textColumnW, 10) + 6;
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(pdfFontSize);
            const idW = Math.min(110, Math.max(0, ...rows.filter((r) => !r.plain).map((r) => doc.getTextWidth(r.id))) + 12);
            const lineH = pdfFontSize * 1.6;
            // The framed numbers share one width (the widest number), so that the IDs line up.
            doc.setFontSize(pdfFontSize - 1);
            const numBoxW = Math.max(12, ...rows.filter((q) => q.num).map((q) => doc.getTextWidth(q.num!) + 5));
            doc.setFontSize(pdfFontSize);
            for (const r of rows) {
              // the apparatus part lists manuscripts only (like the printed volume); its documents are
              // reachable through the bookmarks
              if (r.bookmarkOnly) {
                stats.outline.push({ label: [r.id, r.incipit, r.genre].filter(Boolean).join(' | '), page: r.page, depth: r.depth });
                continue;
              }
              if (r.chapter) y += lineH * 0.5;
              const ix = textX + r.indent;
              // a part or manuscript row (plain) is never the last row of a page: its first row comes with it
              if (y + lineH * (r.plain ? 2 : 1) > maxContentY) y = startNewTitlePage();
              doc.setFont(fontFamily, r.chapter ? 'bold' : 'normal');
              doc.setFontSize(pdfFontSize);
              doc.setTextColor(0, 0, 0);
              const pageStr = String(r.page);
              const pageX = pageWidth - pdfMarginRight - doc.getTextWidth(pageStr);
              // the framed running number in front of a document row
              const numW = rows.some((q) => q.num) ? numBoxW + 8 : 0;
              if (r.num) {
                const fsN = pdfFontSize - 1;
                doc.setFontSize(fsN);
                const nw = doc.getTextWidth(r.num);
                doc.setLineWidth(0.4);
                doc.setDrawColor(0, 0, 0);
                doc.rect(ix, y - fsN * 0.8 - 1.5, numBoxW, fsN + 3);
                doc.text(r.num, ix + numBoxW / 2 - nw / 2, y);
                doc.setFontSize(pdfFontSize);
              }
              const x1 = r.plain ? ix : ix + numW + idW;
              if (!r.plain) doc.text(r.id, ix + numW, y);
              // incipit, then the genre in light grey; both cut to what fits before the leader
              let incipit = r.incipit;
              const room = pageX - x1 - 24;
              while (incipit.length > 1 && doc.getTextWidth(incipit) > room) incipit = incipit.slice(0, -1);
              if (incipit !== r.incipit) incipit = incipit.trimEnd() + '…';
              doc.text(incipit, x1, y);
              if (r.chapter) doc.setFont(fontFamily, 'normal');
              let endX = x1 + doc.getTextWidth(incipit);
              if (r.genre && room - doc.getTextWidth(incipit) > 40) {
                let g = r.genre;
                const gRoom = room - doc.getTextWidth(incipit) - 12;
                doc.setFontSize(pdfFontSize - 1);
                while (g.length > 1 && doc.getTextWidth(g) > gRoom) g = g.slice(0, -1);
                doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
                doc.text(g, endX + 10, y);
                endX += 10 + doc.getTextWidth(g);
                doc.setFontSize(pdfFontSize);
              }
              doc.setTextColor(0, 0, 0);
              doc.text(pageStr, pageX, y);
              // the row leads to the page it names
              if (r.page > 0) linkArea(ix, y - lineH * 0.75, pageX + doc.getTextWidth(pageStr) - ix, lineH, { shown: r.page });
              const dotStep = doc.getTextWidth(' .');
              const n = Math.floor((pageX - 5 - (endX + 6)) / dotStep);
              if (n > 1) {
                doc.setTextColor(PDF_KEY_GREY, PDF_KEY_GREY, PDF_KEY_GREY);
                doc.text(' .'.repeat(n), pageX - 5 - n * dotStep, y);
                doc.setTextColor(0, 0, 0);
              }
              stats.outline.push({ label: [r.id, r.incipit, r.genre].filter(Boolean).join(' | '), page: r.page, depth: r.depth });
              y += lineH;
              for (const line of r.sub ?? []) {
                // the shelfmark line below a chapter: smaller, without a page number
                if (y + lineH > maxContentY) y = startNewTitlePage();
                doc.setFontSize(pdfFontSize - 1);
                let t = line;
                while (t.length > 1 && doc.getTextWidth(t) > pageWidth - pdfMarginRight - ix - 40) t = t.slice(0, -1);
                doc.text(t === line ? t : t.trimEnd() + '…', ix + 14, y - lineH * 0.25);
                doc.setFontSize(pdfFontSize);
                y += lineH * 0.75;
              }
            }
          }
        }

        // Facing pages: the front pages (covers, title pages, contents) must come to an even number, so that the first part starts on a
        // right-hand page. The contents table may have grown by a page: the blank page kept for it is dropped, or one is added.
        if (rectoStarts && titlePageCount % 2 === 1) {
          if (trailingBlank) { doc.deletePage(titlePageCount); titlePageCount--; trailingBlank = 0; }
          else { doc.insertPage(titlePageCount + 1); titlePageCount++; }
        }

        // References from each manuscript's start in the edition to its other parts
        for (const ref of crossRefs) {
          const firstOf = (list: { job: number; page: number }[]) => list.find((x) => chapterKeyOf(jobs[x.job]) === chapterKeyOf(jobs[ref.ji]))?.page;
          const parts: { text: string; shown: number }[] = [];
          const descPage = firstOf(descriptionOutline);
          const notPage = firstOf(notationOutline);
          const appPage = firstOf(apparatusOutline.filter((o) => o.depth === 1 || !chapterRows));
          // the other parts of the manuscript, in the order of the printed volume; the edition is where the reader is
          const section = sectionPages.get(chapterKeyOf(jobs[ref.ji]));
          if (section) parts.push({ text: `${section.title}: ${L.page} ${section.page}`, shown: section.page });
          if (descPage) parts.push({ text: `${descriptionTitle}: ${L.page} ${descPage}`, shown: descPage });
          if (notPage) parts.push({ text: `${L.notation}: ${L.page} ${notPage}`, shown: notPage });
          if (appPage) parts.push({ text: `${L.apparatus}: ${L.page} ${appPage}`, shown: appPage });
          if (!parts.length) continue;
          doc.setPage(ref.page + pageShift());
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(60, 60, 60);
          doc.text(parts.map((p) => p.text).join(' | '), textX, ref.y);
          doc.setTextColor(0, 0, 0);
          if (links) {
            // each part leads to its page: its words, from the end of the one before
            let x = textX;
            for (const p of parts) {
              const w = doc.getTextWidth(p.text);
              doc.link(x, ref.y - 7.5, w, 10, { pageNumber: Math.max(1, p.shown - numberOffset + titlePageCount), magFactor: 'XYZ', top: pdfMarginTop });
              x += w + doc.getTextWidth(' | ');
            }
          }
        }

        // The links inside the PDF, now that every page is where it stays (see `linkArea`)
        if (links) {
          let made = 0;
          const finalPage = (page: number, front: boolean): number => (front ? page : page + pageShift());
          for (const a of linkAreas) {
            const dest = typeof a.to === 'string'
              ? (() => { const p = linkPlaces.get(a.to); return p ? { page: finalPage(p.page, p.front), top: Math.max(0, p.y) } : null; })()
              : { page: Math.max(1, a.to.shown - numberOffset + titlePageCount), top: pdfMarginTop };
            if (!dest) continue;
            doc.setPage(finalPage(a.page, a.front));
            doc.link(a.x, a.y, a.w, a.h, { pageNumber: dest.page, magFactor: 'XYZ', top: dest.top });
            made++;
          }
          stats.links = made;
        }

        // Page furniture. 'print' (default) follows the printed edition: a running head on
        // EVERY page — source line left, page number right, a thin rule underneath — and no
        // footer. 'classic' keeps the old footer ("Page n of m") and headline from page 2.
        const totalPages = doc.getNumberOfPages();
        const printStyle = (s.pdfPageStyle ?? PRINT_PDF_DEFAULTS.pdfPageStyle) !== 'classic';
        for (let pageNum = 1; pageNum <= (opts.runningHead === false ? 0 : totalPages); pageNum++) {
          doc.setPage(pageNum);
          doc.setTextColor(0, 0, 0);
          if (pageNum <= titlePageCount) continue;          // title page(s): no running head, no number
          if (partPages.has(pageNum - pageShift())) continue;             // part pages: only the name and the rule
          const editionNo = pageNum - titlePageCount;       // position inside the edition
          const shownPage = editionNo + numberOffset;
          const shownTotal = totalPages - titlePageCount + numberOffset;

          if (printStyle) {
            const headY = Math.max(14, pdfMarginTop - 22);
            doc.setFont(fontFamily, "normal");
            doc.setFontSize(pdfHeadlineFontSize);
            const maxHeadW = printWidth - 30;
            const fit = (text: string): string => {
              while (text.length > 1 && doc.getTextWidth(text) > maxHeadW) text = text.slice(0, -1);
              return text;
            };
            const owner = ownerOf(pageNum);
            const part = partStarts.filter((p) => p.page <= pageNum - pageShift()).pop()?.name ?? L.edition;
            const num = pdfShowPageNumbers ? String(shownPage) : '';
            const numAt = (x: number) => {
              if (!num) return;
              doc.setFontSize(pdfPageNumberFontSize);
              doc.text(num, x, headY);
              doc.setFontSize(pdfHeadlineFontSize);
            };
            if (textPartNames.has(part)) {
              // a part of running text names only itself
              const label = fit(part);
              if (mirrorMargins && pageNum % 2 === 0) { numAt(pdfMarginLeft); doc.text(label, pageWidth - pdfMarginRight - doc.getTextWidth(label), headY); }
              else { doc.text(label, pdfMarginLeft, headY); numAt(pageWidth - pdfMarginRight - (num ? (doc.setFontSize(pdfPageNumberFontSize), doc.getTextWidth(num)) : 0)); }
            } else if (mirrorMargins && pageNum % 2 === 0) {
              // a verso, as in the printed volume: the number outside (left), the part and the manuscript on the right
              numAt(pdfMarginLeft);
              const label = fit(part + ' | ' + chapterTitleOf(owner));
              doc.text(label, pageWidth - pdfMarginRight - doc.getTextWidth(label), headY);
            } else {
              // a recto: the manuscript on the left (in the edition by its shelfmark, in the other parts as in the contents), the number outside
              const headText = fit(part === L.edition ? headOf(owner) : chapterLabelOf(owner));
              if (headText) doc.text(headText, pdfMarginLeft, headY);
              numAt(pageWidth - pdfMarginRight - (num ? (doc.setFontSize(pdfPageNumberFontSize), doc.getTextWidth(num)) : 0));
            }
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.4);
            doc.line(pdfMarginLeft, headY + 5.5, pageWidth - pdfMarginRight, headY + 5.5);
            continue;
          }

          // Classic page numbers
          if (pdfShowPageNumbers) {
            doc.setFontSize(pdfPageNumberFontSize);
            doc.setFont(fontFamily, "normal");
            doc.setTextColor(120, 120, 120);
            const pageNumText = `Page ${shownPage} of ${shownTotal}`;
            const pageNumWidth = doc.getTextWidth(pageNumText);
            const textY = pageHeight - (pdfMarginBottom / 2);
            doc.text(pageNumText, pdfMarginLeft + printWidth / 2 - pageNumWidth / 2, textY);
          }

          // Classic running headline from the edition's second page
          if (editionNo > 1) {
            const headlineText = buildHeadline(jobs[ownerOf(pageNum)].document, pdfHeadlineMetadataFields, opts.settings);
            if (headlineText) {
              const headlineFontSize = pdfHeadlineFontSize;
              doc.setFontSize(pdfHeadlineFontSize);
              doc.setFont(fontFamily, "italic");
              doc.setTextColor(80, 80, 80);
              
              const splitHeadline = doc.splitTextToSize(headlineText, printWidth);
              let headlineY = pdfMarginTop / 2;
              
              for (const line of splitHeadline) {
                const lineX = pdfMarginLeft + printWidth / 2 - doc.getTextWidth(line) / 2;
                doc.text(line, lineX, headlineY);
                headlineY += headlineFontSize * 1.2;
              }
              
              const lineUnderY = headlineY - (headlineFontSize * 1.2) + 6;
              doc.setLineWidth(0.5);
              doc.setDrawColor(200, 200, 200);
              doc.line(pdfMarginLeft, lineUnderY, pageWidth - pdfMarginRight, lineUnderY);
            }
          }
        }


        // QR code of each document (setting `pdfDocumentQr`): small and light grey, on the line of the document's heading, flush with the right edge of the
        // text block, as the framed number stands at its left edge. Drawn as on a recto; the shift of the verso pages below moves it with the text.
        const qrConf = s.pdfDocumentQr;
        if (qrConf?.url && !dry) {
          const side = (qrConf.sizeMm ?? 8) * 72 / 25.4;
          const grey = qrConf.grey ?? 100;
          doc.setFillColor(grey, grey, grey);
          const drawn = new Set<number>();                                  // a document gets one code even if its heading is met twice
          for (const spot of qrSpots) {
            if (drawn.has(spot.job)) continue;
            drawn.add(spot.job);
            const d = jobs[spot.job].document;
            const url = qrAddress(qrConf.url, d);
            if (url === null) {                                              // the document lacks what the address needs (`{uuid}`, `{field:<name>}`): no code, but it is counted
              stats.qrSkipped = (stats.qrSkipped || 0) + 1;
              (stats.qrSkippedDocuments ||= []).push((d.dokumenten_id || '').trim() || String(d.id || ''));
              continue;
            }
            const page = spot.page + pageShift();
            const x = pageWidth - pdfMarginRight - side;
            const y = Math.min(Math.max(spot.y, 10), pageHeight - side - 10);
            const { size, runs } = qrRuns(url);
            const m = side / size;
            doc.setPage(page);
            for (const [r, c, n] of runs) doc.rect(x + c * m, y + r * m, n * m, m, 'F');
            stats.qrCodes = (stats.qrCodes || 0) + 1;
          }
        }

        // QR code of each chapter (setting `pdfChapterQr`): the same size and grey as the document codes unless the setting says otherwise, at the first line of the chapter
        // heading, flush with the right edge of the text block. The address comes from the documents of the chapter (`chapterQrAddress`).
        if (chapterQrConf && !dry) {
          const side = chapterQrSideOf();
          const grey = chapterQrConf.grey ?? s.pdfDocumentQr?.grey ?? 100;
          doc.setFillColor(grey, grey, grey);
          for (const spot of chapterQrSpots) {
            const page = spot.page + pageShift();
            const x = pageWidth - pdfMarginRight - side;
            const y = Math.min(Math.max(spot.y, 10), pageHeight - side - 10);
            const { size, runs } = qrRuns(spot.url);
            const m = side / size;
            doc.setPage(page);
            for (const [r, c, n] of runs) doc.rect(x + c * m, y + r * m, n * m, m, 'F');
            stats.chapterQrCodes = (stats.chapterQrCodes || 0) + 1;
          }
        }

        // Draft stamp (setting `pdfDraftStamp`), drawn in the foot margin as on a recto; the shift of the verso pages below moves it with the rest.
        const stampText = [(s.pdfDraftStamp || '').trim(), (opts.footer?.text || '').trim()].filter(Boolean).join(' · ');
        if (stampText) {
          const footY = pageHeight - Math.min(pdfMarginBottom / 2, 24);
          const footSize = 6.5;
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(footSize);
          doc.setTextColor(140, 140, 140);
          const firstPage = titlePageCount + 1;
          for (let pageNum = firstPage; pageNum <= totalPages; pageNum++) {
            doc.setPage(pageNum);
            doc.text(stampText, pdfMarginLeft + printWidth / 2 - doc.getTextWidth(stampText) / 2, footY);
            if (opts.footer?.pageNumbers) {
              const n = `${pageNum - titlePageCount} / ${totalPages - titlePageCount}`;
              doc.text(n, pdfMarginLeft + printWidth - doc.getTextWidth(n), footY);
            }
          }
          doc.setTextColor(0, 0, 0);
        }

        // PDF properties (title, author, subject, keywords, language), shown by every PDF reader and read by library catalogues
        const meta = s.pdfMetadata;
        if (meta) {
          doc.setProperties({ title: meta.title || jobs[0].document.textinitium || '', author: meta.author || '', subject: meta.subject || '',
            keywords: meta.keywords || '', creator: meta.creator || 'Monodi-Zero' });
          if (meta.language) (doc as any).setLanguage?.(meta.language);
        }

        // Facing pages: the layout above is that of a recto (inner margin left, outer right); a verso page is moved by the
        // difference of the margins, running head and links included, so that its outer margin is on the left.
        if (mirrorMargins && pdfMarginRight !== pdfMarginLeft) shiftVersoPages(doc, pdfMarginRight - pdfMarginLeft, totalPages);

        // PDF bookmarks mirror the hierarchy of the contents (chapter > document)
        const outlineApi = (doc as any).outline;
        if (bookmarks && outlineApi?.add && stats.outline.length) {
          const parents: any[] = [null];
          for (const o of stats.outline) {
            const depth = Math.min(Math.max(o.depth, 0), parents.length - 1);
            const node = outlineApi.add(parents[depth], o.label || '–', { pageNumber: Math.max(1, o.page - numberOffset + titlePageCount) });
            parents[depth + 1] = node;
            parents.length = depth + 2;
          }
        }
        stats.pages = doc.getNumberOfPages();
        stats.frontPages = titlePageCount;
        const tSave = performance.now();
        if (opts.output === 'none') { /* the caller reads the drawing calls */ }
        else if (opts.output === 'blob') stats.blob = doc.output('blob');
        else doc.save(opts.fileName || (multi ? 'Documents.pdf' : 'Document_' + (jobs[0].document.dokumenten_id || 'Export') + '.pdf'));
        stats.timings['save'] = performance.now() - tSave;
        stats.timings['total'] = performance.now() - t0;
        console.debug('[pdf-export]', JSON.stringify({ documents: jobs.length, pages: stats.pages, ms: Object.fromEntries(Object.entries(stats.timings).map(([k, v]) => [k, Math.round(v)])) }));
        return stats;
    } finally {
      // nothing to restore: the export reads the model and never touches the page
    }
  }
}
