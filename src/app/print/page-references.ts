/**
 * Page references in parts of running text: the register (index) at the back of a volume.
 *
 * A register lists where something is found ("Kyrie Cunctipotens genitor: Pa 1235, p. 12"). The pages are known only when
 * the edition has been drawn, but the text of a register is written before that, outside the print. So a Markdown text part
 * (`PdfExportOptions.textParts`) may hold tokens that name documents of the volume by their `id` or `dokumenten_id`:
 *
 *  - `{{page:<document>}}`: the printed page on which the document starts, the number that the contents shows for it;
 *  - `{{pages:<document>,<document>,…}}`: the pages of several documents as a list "12, 15", each page once, in the order of
 *    the documents (two documents on one page give one number); the ids must not contain a comma;
 *  - `{{range:<first>,<last>}}`: "12–40" from the start of the first document to the start of the last (one number if both
 *    start on the same page): the pages of a play, a chapter or any run of documents.
 *
 * Behind the edition the tokens are replaced. With the option `internalLinks` every number is a link to the start of its
 * document: written as the Markdown link `[12](#start:3)`, whose address `#start:<n>` the drawing turns into a clickable area
 * inside the PDF (see `START_LINK`). A document that is not in the volume, or whose page is not known yet (a part in front of
 * the edition), is written `?` and reported, so that a wrong reference does not pass unseen.
 *
 * Which entries a register has and how they are sorted is the business of the project that writes the text (for the
 * Corpus Monodicum: CM-hub, `src/cmhub/registers.py`); the engine only resolves the pages.
 */

/** The address of a link to the start of the n-th document of the volume (`#start:3`), the same key as the drawing uses. */
export const START_LINK = /^#start:(\d+)$/;

/** Where a document of the volume starts: its printed page and its place in the order of the volume (the key of the link). */
export interface DocumentStart { page: number; index: number }

export interface PageReferenceResult {
  /** The Markdown with the tokens replaced. */
  markdown: string;
  /** How many tokens were replaced by a page. */
  resolved: number;
  /** The documents that could not be resolved, each once, in the order of their first token. */
  missing: string[];
}

const TOKEN = /\{\{(page|pages|range):([^}]*)\}\}/g;

/**
 * Replaces every page token in `markdown`. `starts` maps document ids to their start; it is `undefined` while the edition has
 * not been drawn (every token is then unresolved). With `links` each page is written as a link to the document.
 */
export function expandPageReferences(markdown: string, starts: ReadonlyMap<string, DocumentStart> | undefined, links: boolean): PageReferenceResult {
  const missing: string[] = [];
  let resolved = 0;
  const find = (raw: string): DocumentStart | undefined => {
    const id = raw.trim();
    const hit = starts?.get(id);
    if (hit && hit.page > 0) return hit;
    if (!missing.includes(id)) missing.push(id);
    return undefined;
  };
  const show = (hit: DocumentStart): string => (links ? `[${hit.page}](#start:${hit.index})` : String(hit.page));
  const out = markdown.replace(TOKEN, (_all, kind: string, raw: string) => {
    if (kind === 'page') {
      const hit = find(raw);
      if (!hit) return '?';
      resolved++;
      return show(hit);
    }
    const ids = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (kind === 'range') {
      const a = find(ids[0] ?? '');
      const b = find(ids[ids.length - 1] ?? '');
      if (!a || !b) return '?';
      resolved++;
      return a.page === b.page ? show(a) : `${show(a)}\u2013${show(b)}`;
    }
    const seen = new Set<number>();
    const parts: string[] = [];
    for (const id of ids) {
      const hit = find(id);
      if (!hit) { parts.push('?'); continue; }
      resolved++;
      if (seen.has(hit.page)) continue;
      seen.add(hit.page);
      parts.push(show(hit));
    }
    return parts.join(', ');
  });
  return { markdown: out, resolved, missing };
}

/**
 * The start of each document of a volume by its ids. `entries` are the documents in the order they were drawn, each with the
 * ids it can be named by; a document that is named twice keeps its first start (several documents may share a `dokumenten_id`;
 * the `id` is the exact name).
 */
export function documentStarts(entries: ReadonlyArray<{ ids: ReadonlyArray<string | undefined>; page: number; index: number }>): Map<string, DocumentStart> {
  const map = new Map<string, DocumentStart>();
  for (const e of entries) {
    for (const id of e.ids) {
      const key = id === undefined || id === null ? '' : String(id).trim();
      if (key && !map.has(key)) map.set(key, { page: e.page, index: e.index });
    }
  }
  return map;
}
