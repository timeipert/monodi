/**
 * The "setter": ligatures for the printed volumes (ff, fi, fl, ffi, ffl), as a typesetter sets them.
 *
 * jsPDF draws one glyph per character and applies no OpenType substitutions (GSUB). The bundled Crimson Text fonts
 * (Regular, Bold, Italic) do contain the f ligatures as glyphs, but only at private-use code points U+F100…U+F104; the
 * GSUB table is stripped in Regular and Bold, and in the Italic the ligatures are in the discretionary feature `dlig`
 * (the italic ligatures have a wider swash than the letters they replace). The font files stay untouched
 * (SIL OFL: a modified font would need a new name). Instead
 *   1. `registerLigatureGlyphs` adds the standard Unicode presentation forms U+FB00…U+FB04 to the character map that
 *      jsPDF keeps in memory for each font, pointing at those glyphs; and
 *   2. `setLigatures` replaces the letter sequences by those characters, and `withLigatures` does so in every text
 *      call and width measurement of one jsPDF document.
 * The text layer of the PDF would then read "ﬁ" (U+FB01), which not every viewer finds when searching for "fi". So each
 * text call that contains a ligature is wrapped in a marked-content span with `/ActualText` (the letters as written):
 * PDF viewers search and copy "fi" for it.
 *
 * Where a ligature must not be set, a zero-width non-joiner (U+200C) between the letters prevents it (the usual
 * typesetting convention for a boundary between the parts of a compound word); `setLigatures` removes the joiner. The
 * German prefix "auf" before f, l or i is such a boundary ("Auf|fassung", "Auf|lage") and is recognised by itself.
 */

/** Ligature (longest first, so that "ffi" wins over "ff") → Unicode presentation form. */
const LIGATURES: ReadonlyArray<readonly [string, string]> = [
  ['ffi', '\uFB03'],
  ['ffl', '\uFB04'],
  ['ff', '\uFB00'],
  ['fi', '\uFB01'],
  ['fl', '\uFB02'],
];

/** Presentation form → private-use code point of the same glyph in Crimson Text (identical in all three cuts). */
const GLYPH_SOURCE: ReadonlyArray<readonly [number, number]> = [
  [0xfb00, 0xf100], // ff
  [0xfb01, 0xf101], // fi
  [0xfb02, 0xf103], // fl
  [0xfb03, 0xf102], // ffi
  [0xfb04, 0xf104], // ffl
];

/** Name under which jsPDF knows the font (see `pdf-font.ts`). */
const LIGATURE_FAMILY = 'CrimsonText';

const JOINER = '\u200C';
const LETTER = /[A-Za-zÀ-ÖØ-öø-ÿ]/;

/**
 * True when the f at `index` is the f of the German prefix "auf" at the start of a word: the boundary of the compound
 * lies right after it ("Auf|fassung", "Auf|lage", "Auf|führung"), so no ligature may start there.
 */
function endsAufPrefix(text: string, index: number): boolean {
  return index >= 2 && text.slice(index - 2, index).toLowerCase() === 'au' && (index === 2 || !LETTER.test(text[index - 3]));
}

/**
 * The text with its f ligatures set. A text without "f" and without joiner is returned as it is (the same string).
 */
export function setLigatures(text: string): string {
  if (!text.includes('f')) return text.includes(JOINER) ? text.split(JOINER).join('') : text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const hit = text[i] === 'f' && !endsAufPrefix(text, i) ? LIGATURES.find(([seq]) => text.startsWith(seq, i)) : undefined;
    if (hit) { out += hit[1]; i += hit[0].length; } else { out += text[i]; i++; }
  }
  return out.includes(JOINER) ? out.split(JOINER).join('') : out;
}

/**
 * Adds U+FB00…U+FB04 to the character map of every Crimson Text cut registered in `doc`, so that jsPDF finds the ligature
 * glyphs. Returns the number of cuts that got ligatures (0: no such font or no ligature glyphs in it). jsPDF keeps one
 * font entry (with its own parsed character map) per cut; `internal.getFont(name, style)` looks one up without changing
 * the active font.
 */
export function registerLigatureGlyphs(doc: any): number {
  let cuts = 0;
  for (const style of ['normal', 'bold', 'italic', 'bolditalic']) {
    const font = doc?.internal?.getFont?.(LIGATURE_FAMILY, style, { noFallback: true });
    if (font?.fontName !== LIGATURE_FAMILY) continue;
    const codeMap = font.metadata?.cmap?.unicode?.codeMap;
    if (!codeMap) continue;
    let added = 0;
    for (const [form, source] of GLYPH_SOURCE) {
      if (codeMap[source]) { codeMap[form] = codeMap[source]; added++; }
    }
    if (added === GLYPH_SOURCE.length) cuts++;
  }
  return cuts;
}

/** True when the font that is active in `doc` can show the ligatures (a registered Crimson Text cut). */
export function canSetLigatures(doc: any): boolean {
  const font = doc.internal?.getFont?.();
  if (font?.fontName !== LIGATURE_FAMILY) return false;
  const map = font.metadata?.cmap?.unicode?.codeMap;
  return !!map && GLYPH_SOURCE.every(([form]) => !!map[form]);
}

/** A PDF text string in UTF-16BE with byte order mark, as hexadecimal digits: `<FEFF0066…>`. */
export function pdfTextString(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

/**
 * Sets the ligatures in every `text` and `getTextWidth` (and `splitTextToSize`, so that lines are broken on the measures of
 * the set text) of one jsPDF document. Apply it before `withDrawnGlyphs` and `withCaretSuperscript`, which then hand
 * plain parts to it. Letter-spaced text (a `charSpace` option) is left alone: ligatures do not belong there.
 */
export function withLigatures<T>(doc: T): T {
  const d = doc as any;
  if (d.__ligatures) return doc;
  const text = d.text.bind(d);
  const width = d.getTextWidth.bind(d);
  const split = d.splitTextToSize.bind(d);
  const set = (t: any): any => (typeof t === 'string' ? setLigatures(t) : Array.isArray(t) ? t.map((x) => (typeof x === 'string' ? setLigatures(x) : x)) : t);
  d.getTextWidth = (t: string): number => (canSetLigatures(d) ? width(set(t)) : width(t));
  d.splitTextToSize = (t: string, maxWidth: number, options?: any): string[] => split(canSetLigatures(d) ? set(t) : t, maxWidth, options);
  d.text = (t: any, x: number, y: number, options?: any, transform?: any) => {
    if (!canSetLigatures(d) || (options && options.charSpace) || d.getCharSpace?.()) return text(t, x, y, options, transform);
    const setText = set(t);
    const written = Array.isArray(t) ? t.join('\n') : t;
    const changed = typeof written === 'string' && (Array.isArray(t) ? setText.join('\n') : setText) !== written;
    // the letters as written stand behind the ligatures for searching and copying (a text call is one BT … ET block)
    if (changed && typeof d.internal?.write === 'function') {
      d.internal.write(`/Span <</ActualText ${pdfTextString(written)}>> BDC`);
      const result = text(setText, x, y, options, transform);
      d.internal.write('EMC');
      return result;
    }
    return text(setText, x, y, options, transform);
  };
  d.__ligatures = true;
  return doc;
}
