import qrcode from 'qrcode-generator';
import type { Document } from '../api.service';
import { metadataFieldValue } from '../document-metadata';

/**
 * The dark modules of a QR code as horizontal runs, for drawing it as a few filled rectangles (a run of dark modules is one rectangle; a
 * 33 x 33 code is about 200 rectangles instead of 500). Error correction level L (7 %): the code is printed small and clean, and the lowest
 * level has the fewest modules, so each module can be larger.
 *
 * `size` is the number of modules on a side (version 4 = 33 for a URL of about 70 characters), `runs` the rectangles `[row, firstColumn, length]`.
 */
export interface QrRuns { size: number; runs: Array<[number, number, number]>; }

export function qrRuns(text: string): QrRuns {
  const qr = qrcode(0, 'L');           // type number 0: the smallest version that holds the text
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  const runs: Array<[number, number, number]> = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!qr.isDark(r, c)) { c++; continue; }
      const start = c;
      while (c < size && qr.isDark(r, c)) c++;
      runs.push([r, start, c - start]);
    }
  }
  return { size, runs };
}

/**
 * The address a document's QR code holds (setting `pdfDocumentQr`): the template with its placeholders filled in, each value escaped for a URL.
 * `{uuid}` is the id of the document in the workspace, `{id}` its document ID (`dokumenten_id`), `{field:<name>}` the value of the field `<name>`
 * of the document (a custom field; the name runs up to the closing brace and may hold spaces). The engine does not know what the address means: the
 * template and the field names come from the print settings, the values from the document.
 *
 * Returns `null` when the document cannot be addressed: it has no id for `{uuid}`, or the field named in `{field:<name>}` is missing or blank.
 * The caller then draws no code and counts the document as skipped. An empty `{id}` is not an error (it fills in as nothing).
 */
export function qrAddress(template: string, document: Pick<Document, 'id' | 'dokumenten_id' | 'custom'>): string | null {
  let missing = false;
  const address = template
    .replace(/\{uuid\}/g, () => { const v = String(document.id || ''); if (!v) missing = true; return encodeURIComponent(v); })
    .replace(/\{id\}/g, () => encodeURIComponent((document.dokumenten_id || '').trim()))
    .replace(/\{field:([^}]+)\}/g, (_, name: string) => {
      const v = metadataFieldValue(document as Document, name.trim()).trim();
      if (!v) missing = true;
      return encodeURIComponent(v);
    });
  return missing ? null : address;
}

/**
 * The address the QR code at a chapter heading holds (setting `pdfChapterQr`). A chapter is one manuscript (or the manuscripts joined by
 * `pdfChapterGroupField`); its code is filled in from the documents of the chapter with the same template language as the document codes
 * (`qrAddress`): the first document that has what the template needs gives the address. Documents of one manuscript carry the same value in a
 * custom field (for example `source_slug`), so which of them is first does not matter, and one document that lacks the field does not cost the
 * chapter its code.
 *
 * Returns `null` when no document of the chapter can fill the template; the caller then draws no code and counts the chapter as skipped.
 */
export function chapterQrAddress(template: string, chapterDocuments: ReadonlyArray<Pick<Document, 'id' | 'dokumenten_id' | 'custom'>>): string | null {
  for (const d of chapterDocuments) {
    const url = qrAddress(template, d);
    if (url !== null) return url;
  }
  return null;
}
