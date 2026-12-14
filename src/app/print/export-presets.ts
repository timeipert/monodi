/**
 * Presets of the print dialog: one choice per purpose ("user story"), each setting the dialog's options to what that purpose
 * needs. Pure: no Angular, no jsPDF. The dialog (`pdf-export-dialog.component.ts`) applies a preset when it is chosen and
 * lets every option be changed afterwards. Explanation: `documentation/PDF-TARGETS.md`.
 */

/** What a print is for. The first four lay out pages; the figure presets cut the drawing out (see `print/figure.ts`). */
export type PdfPreset = 'copy' | 'proof' | 'edition' | 'notation' | 'figure-pdf' | 'figure-svg' | 'figure-png';

/** The layout family behind a preset: 'edition' (heading, optional title page and running head), 'content' (the chant alone), or a figure. */
export type PdfTarget = 'edition' | 'content' | 'figure-pdf' | 'figure-svg' | 'figure-png';

/** The dialog options a preset sets. Options not named here keep the user's value. */
export interface PresetOptions {
  target: PdfTarget;
  titlePage: boolean;
  contents: boolean;
  metadata: boolean;
  apparatus: boolean;
  /** Running head (source line, rule) and, if the setting `pdfShowPageNumbers` is on, page numbers in it. */
  runningHead: boolean;
  /** Small grey identification line in the foot margin: "Monodi-Zero · ID · siglum · exported <date>", page n / m. */
  footer: boolean;
  cover: boolean;
  sourceDescription: boolean;
  notationDocumentation: boolean;
  neumeTree: boolean;
  internalLinks: boolean;
  newPage: boolean;
}

export interface PresetInfo {
  id: PdfPreset;
  label: string;
  /** One sentence: who needs this and what comes out. */
  story: string;
  /** The preset is offered for one document / for several documents. */
  single: boolean;
  multi: boolean;
}

export const PRESETS: PresetInfo[] = [
  {
    id: 'copy', label: 'Print copy (title, metadata, identification in the footer)',
    story: 'To print a chant and file it: title, a line of metadata, the notation, the apparatus. A small footer says what it is, where it comes from and when it was exported.',
    single: true, multi: true,
  },
  {
    id: 'proof', label: 'Proof copy (title page, running head, page numbers, footer)',
    story: 'For checking and correcting: title page with the metadata table, running head on every page, page numbers, the apparatus, and the identification footer.',
    single: true, multi: true,
  },
  {
    id: 'edition', label: 'Edition (printed volume: contents, cover, chapters)',
    story: 'For making an edition: the layout of the printed volume with title page, contents, running head and the parts behind the edition. No footer line.',
    single: true, multi: true,
  },
  {
    id: 'notation', label: 'Notation only (the staves, nothing else)',
    story: 'For a publication or a handout: the notation and its text on a page, with no title, metadata, apparatus, running head or footer.',
    single: true, multi: true,
  },
  { id: 'figure-pdf', label: 'Figure, vector PDF (cut to the drawing)', story: 'Only the drawing, cut to its edges, for a figure in a publication.', single: true, multi: true },
  { id: 'figure-svg', label: 'Figure, SVG (editable vector)', story: 'Only the drawing as SVG, for editing in a vector program.', single: true, multi: true },
  { id: 'figure-png', label: 'Figure, PNG (pixels)', story: 'Only the drawing as an image, at 300, 600 or 1200 dpi.', single: true, multi: true },
];

/** The preset a dialog starts with when nothing is remembered: a print copy for one document, the edition for several. */
export function defaultPreset(multi: boolean): PdfPreset {
  return multi ? 'edition' : 'copy';
}

const BASE: PresetOptions = {
  target: 'edition', titlePage: false, contents: false, metadata: true, apparatus: true, runningHead: false, footer: false,
  cover: false, sourceDescription: false, notationDocumentation: false, neumeTree: false, internalLinks: false, newPage: false,
};

/** The options a preset sets. `multi`: several documents (the edition then has a title page with contents, and chapters). */
export function presetOptions(id: PdfPreset, multi: boolean): PresetOptions {
  switch (id) {
    case 'copy':
      return { ...BASE, target: 'edition', footer: true };
    case 'proof':
      return { ...BASE, target: 'edition', titlePage: true, contents: multi, runningHead: true, footer: true };
    case 'edition':
      return { ...BASE, target: 'edition', titlePage: true, contents: multi, runningHead: true, footer: false };
    case 'notation':
      return { ...BASE, target: 'content', metadata: false, apparatus: false };
    default:
      return { ...BASE, target: id, metadata: false, apparatus: false };
  }
}

export interface FooterInput {
  /** Document ID of the one document, or empty. */
  documentId?: string;
  /** Siglum of its manuscript, or empty. */
  siglum?: string;
  /** Several documents: how many, and the title of the print if there is one. */
  count: number;
  title?: string;
  /** Date of the export. */
  date: Date;
  /** The tool, e.g. "Monodi-Zero" (the app has no version constant, state 2026-12-14). */
  generator: string;
}

/** ISO date `2026-12-14` in local time. */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * The identification line of the footer: what the file is, where it comes from, when it was made.
 * One document: "Monodi-Zero 0.9.1 · CANT-1234 · Sigle · exported 2026-12-14". Several: the title (if any) and the number of documents.
 */
export function footerText(i: FooterInput): string {
  const parts = [i.generator];
  if (i.count <= 1) {
    if (i.documentId) parts.push(i.documentId);
    if (i.siglum) parts.push(i.siglum);
  } else {
    if (i.title) parts.push(i.title);
    parts.push(`${i.count} documents`);
  }
  parts.push(`exported ${isoDate(i.date)}`);
  return parts.join(' · ');
}
