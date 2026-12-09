import { FontStyle } from './rich-text';

/**
 * Small typographic rules for the running text of the print (comments, descriptions, paratexts), independent of jsPDF.
 * The editors type what the keyboard offers; the printed volume sets what a typesetter would:
 *
 *  - `typo`: a hyphen between two numbers ("1-4", "6-19", "1.-2.", "1a-4b") and a hyphen with spaces around it become an
 *    en dash. Document IDs and shelfmarks with a number ("Pa 1235-206-6", "Bo 7-15v-4") keep their hyphens: a chain with
 *    more than one hyphen, or a number that follows a siglum, is an ID, not a range.
 *  - `bindSpaces`: the space inside a reference that must not be broken across lines ("S. 217", "Pa 1139", "Mt 28, 1–7").
 *  - `typoPieces`: the pieces a word is set in. Brackets inside italic text are upright (an italic bracket leans into the
 *    letters next to it), the commas of a list of numbers ("1,3,4,6") get a thin space behind them, a "+" inside italic text
 *    gets some air, and an apostrophe behind a letter in italics is moved off the letter.
 */

/** Words that can precede a range of numbers although they start with a capital: "Takt 12-14" is a range, "Ba 12-47" is not. */
const UNITS = new Set(['Takt', 'Takte', 'Zeile', 'Zeilen', 'Silbe', 'Silben', 'Note', 'Noten', 'Vers', 'Verse', 'Strophe', 'Strophen',
  'Seite', 'Seiten', 'Teil', 'Folio', 'Kapitel', 'Nr', 'Nummer', 'Psalm', 'Ps', 'Jh', 'Systeme', 'System']);
const RANGE = /(?<![\w\-./#%=&?])(\d+[a-z]{0,2}\.?)[-−](\d+[a-z]{0,2}\.?)(?![\w\-])/g;

export function typo(text: string): string {
  if (!text || /(?:https?:\/\/|www\.)/i.test(text)) return text;
  // three dots are one ellipsis character
  const spaced = text.replace(/\.{3}/g, '\u2026').replace(/(?<=\S) [-−] (?=\S)/g, ' – ');
  return spaced.replace(RANGE, (m, a: string, b: string, offset: number) => {
    const before = /([^\s(]+)\s+$/.exec(spaced.slice(0, offset));
    const word = before?.[1];
    // a siglum in front ("Ba 12-47"): the numbers belong to an ID. A word with a full stop is an abbreviation ("S. 12-15", "f. 3-5").
    if (word && !word.endsWith('.') && /^[A-ZÄÖÜ][A-Za-zäöüÄÖÜ]{0,4}$/.test(word) && !UNITS.has(word)) return m;
    return `${a}–${b}`;
  });
}

/** Stands for a space that must not break; `layoutInlines` turns it into a plain space inside the word. */
export const BOUND_SPACE = '\uE000';

/** Abbreviations that stand in front of a number or a name and belong to it: "S. 217", "f. 102v", "Nr. 12", "vgl. Mk 16". */
const BOUND_ABBREVIATION = /(?<![\p{L}])(?:S|Sp|Z|Nr|Bl|Taf|Tab|Abb|Anm|Fol|fol|f|ff|Bd|Kap|vgl|Vgl|cf|ca|Hs)\. (?=[\p{L}\d])/gu;
/** A siglum or abbreviation of a book with a number: "Pa 1139", "CAO 3782", "Mt 28", "Ps 50". */
const BOUND_SIGLUM = /(?<![\p{L}\d])[A-ZÄÖÜ][A-Za-zäöü]{1,4} (?=\d)/gu;

/**
 * Marks the spaces of a text that must stay on one line with `BOUND_SPACE`: after an abbreviation ("S. 217", "vgl. Mk"), between a
 * siglum and its number ("Pa 1139"), between chapter and verse ("Mt 28, 1–7") and in "12. Jh". The text is not changed otherwise.
 */
export function bindSpaces(text: string): string {
  if (!text || !/[ ]/.test(text)) return text;
  return text
    .replace(BOUND_ABBREVIATION, (m) => m.slice(0, -1) + BOUND_SPACE)
    .replace(BOUND_SIGLUM, (m) => m.slice(0, -1) + BOUND_SPACE)
    .replace(new RegExp(`(?<=${BOUND_SPACE}\\d+,) (?=\\d)`, 'g'), BOUND_SPACE)
    .replace(/(?<=\d\.) (?=Jh)/g, BOUND_SPACE);
}

export interface TypoPiece { text: string; style: FontStyle; /** Space in front of the piece, in sizes (em). */ gapBefore: number }

const BRACKET = /[()[\]]/;
const BRACKET_AFTER_ITALIC = 0.05;
const LIST_COMMA_GAP = 0.08;
const PLUS_GAP = 0.12;
const APOSTROPHE_GAP = 0.08;

/** The pieces one word (no spaces) is set in; a word without anything to adjust is one piece. */
export function typoPieces(word: string, style: FontStyle): TypoPiece[] {
  if (!word) return [];
  const listCommas = new Set<number>();
  for (const m of word.matchAll(/\d+(?:,\d+){2,}/g)) {
    [...m[0].matchAll(/,/g)].forEach((c) => listCommas.add((m.index ?? 0) + (c.index ?? 0)));
  }
  const italic = style === 'italic';
  const plusAt = (i: number) => word[i] === '+' && i > 0 && i < word.length - 1 && /[\p{L}\p{N}]/u.test(word[i - 1]) && /[\p{L}\p{N}]/u.test(word[i + 1]);
  const apostropheAt = (i: number) => (word[i] === "'" || word[i] === '’') && i > 0 && /\p{L}/u.test(word[i - 1]);
  if (!listCommas.size && !(italic && (BRACKET.test(word) || word.includes('+') || /['’]/.test(word)))) return [{ text: word, style, gapBefore: 0 }];

  const out: TypoPiece[] = [];
  let cur = '';
  let curStyle: FontStyle = style;
  let gap = 0;
  const flush = () => { if (cur) { out.push({ text: cur, style: curStyle, gapBefore: gap }); gap = 0; cur = ''; } };
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (italic && BRACKET.test(ch)) {
      // the bracket is upright; a closing one moves a little away from the italic letter before it
      flush();
      const closing = ch === ')' || ch === ']';
      if (closing && out.length && out[out.length - 1].style === 'italic') gap = BRACKET_AFTER_ITALIC;
      out.push({ text: ch, style: 'normal', gapBefore: gap });
      gap = 0;
      curStyle = style;
      continue;
    }
    if (italic && plusAt(i)) { flush(); gap = PLUS_GAP; cur = '+'; flush(); gap = PLUS_GAP; continue; }
    if (italic && apostropheAt(i)) { flush(); gap = APOSTROPHE_GAP; cur = ch; continue; }
    cur += ch;
    if (listCommas.has(i)) { flush(); gap = LIST_COMMA_GAP; }
  }
  flush();
  return out;
}
