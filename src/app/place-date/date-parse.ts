/**
 * Dates of sources as they are written in catalogues ("Ende 12. Jh.", "s. XIII ex.", "ca. 1250", "1280/90",
 * "vor 1350", "between 1250 and 1275") turned into a *fuzzy date*: a span of years with a likely core and wider
 * outer limits. Pure functions, no Angular. Part of the experimental place-and-date lab (`documentation/PLACE-DATE-LAB.md`).
 *
 * Terms.
 * - **Outer limits** (`earliest`, `latest`): no year outside is possible. They map to the TEI attributes
 *   `@notBefore` / `@notAfter` (TEI = Text Encoding Initiative, the XML standard for text metadata) and to an
 *   EDTF interval (EDTF = Extended Date/Time Format, ISO 8601-2, for example `1271/1305`).
 * - **Core** (`coreFrom`, `coreTo`): the span that the statement most likely means ("Ende 12. Jh." means 1176 to
 *   1200). The area between core and outer limits is the "blur" that the lab draws as a soft edge.
 * - An open end (`null`) is a statement such as "vor 1350": nothing is known about the earliest year.
 */

export type DateCertainty = 'high' | 'medium' | 'low';

export type DatePrecision = 'day' | 'month' | 'year' | 'decade' | 'quarter' | 'third' | 'half' | 'century' | 'span' | 'open';

export interface FuzzyDate {
  /** Earliest possible year, or `null` when open ("vor 1350"). */
  earliest: number | null;
  /** Latest possible year, or `null` when open ("nach 1200"). */
  latest: number | null;
  /** Start of the likely span (always inside the outer limits). */
  coreFrom: number;
  /** End of the likely span. */
  coreTo: number;
  precision: DatePrecision;
  /** The statement says "about" / "circa" / "um". */
  circa: boolean;
  certainty: DateCertainty;
  /** Name of the rule that matched, for the table and for tests. */
  rule: string;
  /** The text that was read. */
  text: string;
}

/** Year range a year-like number must be in. Nothing earlier than the first neumes, nothing after the print era. */
export const YEAR_MIN = 700;
export const YEAR_MAX = 1900;

/** Years added on each side of a "circa" year, and of the part of a century that is named ("Ende"). */
export const CIRCA_BLUR = 10;
export const PART_BLUR = 5;

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };

/** `xiii` → 13. Returns `null` for anything that is not a Roman numeral from I to XXI. */
export function romanToInt(s: string): number | null {
  const t = s.toLowerCase();
  if (!/^[ivxlc]+$/.test(t)) return null;
  let total = 0;
  for (let i = 0; i < t.length; i++) {
    const v = ROMAN[t[i]];
    const next = ROMAN[t[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total >= 1 && total <= 21 ? total : null;
}

/** A century as a number (13) → its first and last year (1201, 1300). */
export function centuryYears(c: number): [number, number] {
  return [(c - 1) * 100 + 1, c * 100];
}

type PartName = 'beginning' | 'first-half' | 'middle' | 'second-half' | 'end'
  | 'first-third' | 'second-third' | 'last-third'
  | 'first-quarter' | 'second-quarter' | 'third-quarter' | 'last-quarter' | 'whole';

/** The offsets (inside a century, 1–100) of every named part, and the precision it implies. */
const PARTS: Record<PartName, { from: number; to: number; precision: DatePrecision }> = {
  'whole':         { from: 1,  to: 100, precision: 'century' },
  'beginning':     { from: 1,  to: 25,  precision: 'quarter' },
  'first-half':    { from: 1,  to: 50,  precision: 'half' },
  'middle':        { from: 40, to: 60,  precision: 'quarter' },
  'second-half':   { from: 51, to: 100, precision: 'half' },
  'end':           { from: 76, to: 100, precision: 'quarter' },
  'first-third':   { from: 1,  to: 33,  precision: 'third' },
  'second-third':  { from: 34, to: 67,  precision: 'third' },
  'last-third':    { from: 68, to: 100, precision: 'third' },
  'first-quarter': { from: 1,  to: 25,  precision: 'quarter' },
  'second-quarter':{ from: 26, to: 50,  precision: 'quarter' },
  'third-quarter': { from: 51, to: 75,  precision: 'quarter' },
  'last-quarter':  { from: 76, to: 100, precision: 'quarter' },
};

export const PART_LABELS: { part: PartName; label: string }[] = [
  { part: 'whole', label: 'whole century' },
  { part: 'first-half', label: '1st half' },
  { part: 'second-half', label: '2nd half' },
  { part: 'beginning', label: 'beginning (in.)' },
  { part: 'middle', label: 'middle (med.)' },
  { part: 'end', label: 'end (ex.)' },
  { part: 'first-third', label: '1st third' },
  { part: 'second-third', label: '2nd third' },
  { part: 'last-third', label: 'last third' },
];

/** Spans of a century part as years, for the date editor. */
export function partYears(century: number, part: PartName): { coreFrom: number; coreTo: number; precision: DatePrecision } {
  const base = (century - 1) * 100;
  const p = PARTS[part];
  return { coreFrom: base + p.from, coreTo: base + p.to, precision: p.precision };
}

/** Lower-case, no diacritics, `ß` as `ss`, dashes unified, one space between words. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[‐-―−]/g, '-')
    .replace(/¹/g, '1').replace(/²/g, '2').replace(/³/g, '3')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words that say "about". */
const CIRCA_RE = /(?:^|[\s(])(?:ca|circa|c|um|etwa|ungefahr|rund|around|about|approx|approximately|environ|vers|wohl|vermutlich|probably|prob|presumably|c\.)(?=[\s.(\d]|$)|~|\?/;

function mk(init: Partial<FuzzyDate> & Pick<FuzzyDate, 'coreFrom' | 'coreTo' | 'precision' | 'rule' | 'text'>): FuzzyDate {
  const circa = init.circa ?? false;
  const blur = init.earliest !== undefined || init.latest !== undefined ? 0 : (circa ? CIRCA_BLUR : 0);
  return {
    earliest: init.coreFrom - blur,
    latest: init.coreTo + blur,
    circa,
    certainty: circa ? 'medium' : 'high',
    ...init,
  };
}

/** Pulls a year-sized number out of `s`, or `null`. Also reads two-digit abbreviations of the second year ("1250-75"). */
function year(s: string): number | null {
  const n = parseInt(s, 10);
  return n >= YEAR_MIN && n <= YEAR_MAX ? n : null;
}

/** The second year of a range written short ("1250-75" → 1275, "1280/90" → 1290, "1298/1302" stays). */
function expandSecondYear(first: number, second: string): number | null {
  if (second.length >= 3) return year(second);
  const n = parseInt(second, 10);
  const base = Math.floor(first / 100) * 100;
  let y = base + (second.length === 1 ? Math.floor(first / 10) * 10 - base + n : n);
  if (y < first) y += 100;
  return year(String(y));
}

const MONTHS: Record<string, number> = {
  jan: 1, januar: 1, january: 1, janvier: 1, ianuarius: 1,
  feb: 2, februar: 2, february: 2, fevrier: 2, februarius: 2,
  mar: 3, marz: 3, march: 3, mars: 3, martius: 3,
  apr: 4, april: 4, avril: 4, aprilis: 4,
  mai: 5, may: 5, maius: 5,
  jun: 6, juni: 6, june: 6, juin: 6, iunius: 6,
  jul: 7, juli: 7, july: 7, juillet: 7, iulius: 7,
  aug: 8, august: 8, aout: 8, augustus: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  okt: 10, oct: 10, oktober: 10, october: 10, octobre: 10, october_: 10,
  nov: 11, november: 11, novembre: 11,
  dez: 12, dec: 12, dezember: 12, december: 12, decembre: 12,
};

const PART_WORDS: [RegExp, PartName][] = [
  [/\b(?:anfang|beginn|beginnend\w*|beginning|begin|early|debut|inizio|in|fruh\w*)\b(?:\s+des|\s+of\s+the|\s+du)?/, 'beginning'],
  [/\b(?:ende|schluss|ausgehend\w*|late|end|fin|fine|ex|spat\w*)\b(?:\s+des|\s+of\s+the|\s+du)?/, 'end'],
  [/\b(?:mitte|middle|mid|milieu|med|medio)\b(?:\s+des|\s+of\s+the|\s+du)?/, 'middle'],
  [/\b(?:1\.?\s*(?:halfte|half)|erste\s+halfte|first\s+half|premiere\s+moitie|1\s*\/\s*2|1st\s+half)\b/, 'first-half'],
  [/\b(?:2\.?\s*(?:halfte|half)|zweite\s+halfte|second\s+half|seconde\s+moitie|deuxieme\s+moitie|2nd\s+half)\b/, 'second-half'],
  [/\b(?:1\.?\s*drittel|erstes\s+drittel|first\s+third)\b/, 'first-third'],
  [/\b(?:2\.?\s*drittel|zweites\s+drittel|second\s+third|mittleres\s+drittel)\b/, 'second-third'],
  [/\b(?:3\.?\s*drittel|letztes\s+drittel|last\s+third|drittes\s+drittel)\b/, 'last-third'],
  [/\b(?:1\.?\s*viertel|erstes\s+viertel|first\s+quarter)\b/, 'first-quarter'],
  [/\b(?:2\.?\s*viertel|zweites\s+viertel|second\s+quarter)\b/, 'second-quarter'],
  [/\b(?:3\.?\s*viertel|drittes\s+viertel|third\s+quarter)\b/, 'third-quarter'],
  [/\b(?:4\.?\s*viertel|letztes\s+viertel|viertes\s+viertel|last\s+quarter|fourth\s+quarter)\b/, 'last-quarter'],
];

/** The century part named in `t` (a normalised text), or `whole`. */
function partIn(t: string): PartName {
  // the longer phrases are tried first: "2. hälfte" must not be read as "in"
  for (const [re, name] of [...PART_WORDS].sort((a, b) => b[0].source.length - a[0].source.length)) {
    if (re.test(t)) return name;
  }
  return 'whole';
}

function centuryDate(c: number, part: PartName, text: string, rule: string, circa: boolean): FuzzyDate {
  const p = partYears(c, part);
  const blur = part === 'whole' ? 0 : PART_BLUR;
  const [cFrom, cTo] = centuryYears(c);
  return mk({
    coreFrom: p.coreFrom, coreTo: p.coreTo, precision: p.precision,
    earliest: Math.max(cFrom - (part === 'whole' ? 0 : 0), p.coreFrom - blur),
    latest: Math.min(cTo + (part === 'whole' ? 0 : blur), p.coreTo + blur),
    circa, certainty: part === 'whole' ? (circa ? 'medium' : 'high') : 'medium', rule, text,
  });
}

/** What ends one statement and begins another: a part word on the far side of it belongs to the other statement. */
const STATEMENT_BREAK = /[,;()]|\b(?:und|oder|bis|mit|and|or)\b|\s-\s/;

/**
 * The part of the century named next to one century number: in front of it ("Ende 12. Jh.") or else behind it
 * ("12. Jh Ende", "13. Jh 2. Viertel"), never beyond the neighbouring statement.
 */
function partAround(t: string, from: number, to: number): PartName {
  const before = t.slice(0, from).split(STATEMENT_BREAK).pop() ?? '';
  // only the words since the previous number of a century: "11. Jh Ende 12. Jh" has "Ende" for the 12th
  const own = before.split(/(?:jh|jhd|jahrhunderts?|century)\.?/).pop() ?? '';
  const front = partIn(own);
  if (front !== 'whole') return front;
  const after = t.slice(to).split(STATEMENT_BREAK)[0] ?? '';
  // a number of a century behind the words means that they stand in front of that one
  return /\b(?:1[0-9]|[89])\b|\b[xv]{1}[ivx]+\b/.test(after) ? 'whole' : partIn(after);
}

/** `13`, `xiii`, `13th`, `xiiie`, `xiii.` → 13. */
function centuryNumber(tok: string): number | null {
  const t = tok.replace(/(?:st|nd|rd|th|e|er|eme|\.)+$/, '');
  if (/^\d{1,2}$/.test(t)) {
    const n = parseInt(t, 10);
    return n >= 8 && n <= 19 ? n : null;
  }
  return romanToInt(t);
}

const CENTURY_WORD = '(?:jahrhundert|jahrhunderts|jh|jhd|jhdt|century|cent|cen|siecle|siecles|s|saec|saeculum|saeculo|sec|secolo|seculo)';
/** After the number, "c" ("13th c.") also names a century; in front of a number "c." means circa, so it is not in `CENTURY_WORD`. */
const CENTURY_WORD_AFTER = '(?:jahrhundert|jahrhunderts|jh|jhd|jhdt|century|cent|c|cen|siecle|siecles|s|saec|sec|secolo)';
/** The text names a century at all: a century word, "s. XIII", or "13th c.". */
const CENTURY_HINT = /jh|jahrh|century|\bcent\b|siecle|saec|secolo|\bsec\b|\bs\.? ?[ivxl]+\b|\d(?:st|nd|rd|th|e|er)? ?c\b/;

/** Rules about centuries, from the most to the least specific: turn of a century, two centuries, one century with a part. */
function centuryRules(t: string, text: string, circa: boolean): FuzzyDate | null {
  // turn of the century: "Wende vom 12. zum 13. Jh."
  let m = /\b(?:wende|turn|fin)\s+(?:vom|of the|du)?\s*([0-9xvil]+)\.?\s*(?:zum|to the|au|\/|-)\s*([0-9xvil]+)/.exec(t);
  if (m) {
    const c1 = centuryNumber(m[1]);
    const c2 = centuryNumber(m[2]);
    if (c1 && c2 && c2 === c1 + 1) {
      return mk({ coreFrom: c1 * 100 - 12, coreTo: c1 * 100 + 12, earliest: c1 * 100 - 25, latest: c1 * 100 + 25, precision: 'quarter', rule: 'turn-of-century', text, circa, certainty: 'medium' });
    }
  }

  // two centuries: "12./13. Jh.", "XII/XIII", "12th-13th century", "s. XII-XIII"
  m = new RegExp(`\\b([0-9]{1,2}(?:st|nd|rd|th)?|[ivxl]+)\\.?\\s*(?:/|-|bis|to|et|und|or|oder)\\s*([0-9]{1,2}(?:st|nd|rd|th)?|[ivxl]+)\\.?\\s*${CENTURY_WORD}?(?=[\\s.,;)]|$)`).exec(t);
  if (m && (CENTURY_HINT.test(t) || /^[ivxl]{3,}$/.test(m[1]) && /^[ivxl]{3,}$/.test(m[2]))) {
    const c1 = centuryNumber(m[1]);
    const c2 = centuryNumber(m[2]);
    if (c1 && c2 && c2 === c1 + 1) {
      return mk({ coreFrom: c1 * 100 - 24, coreTo: c2 * 100 - 76, earliest: (c1 - 1) * 100 + 1, latest: c2 * 100, precision: 'span', rule: 'two-centuries', text, circa, certainty: 'low' });
    }
  }

  // century (with part): "13. Jh.", "Ende des 12. Jahrhunderts", "13th c.", "s. XIII ex.", "XIIIe siècle", "saec. XIII²"
  const cen = new RegExp(`(?:^|[\\s(,;])(?:${CENTURY_WORD}\\.?\\s*)?([ivxl]{1,5}(?:e|er|eme)?(?![a-z0-9])|[0-9]{1,2}(?:st|nd|rd|th|e|er|eme)?(?![0-9]))\\.?\\s*(?:${CENTURY_WORD_AFTER}(?=[\\s.,;)]|$))?`, 'g');
  if (CENTURY_HINT.test(t)) {
    let best: FuzzyDate | null = null;
    for (const mm of t.matchAll(cen)) {
      const raw = mm[1];
      const c = centuryNumber(raw);
      if (!c) continue;
      // "1250" is a year, not a century: a century has at most two digits
      const at = (mm.index ?? 0) + mm[0].indexOf(raw);
      let part = partAround(t, at, (mm.index ?? 0) + mm[0].length);
      // medieval Latin notation: "XIII ex.", "XIII in.", "XIII med.", "XIII 1/2", "XIII 2/2"
      const suffix = t.slice((mm.index ?? 0) + mm[0].length, (mm.index ?? 0) + mm[0].length + 8);
      if (/^\s*ex\b/.test(suffix)) part = 'end';
      else if (/^\s*in\b/.test(suffix)) part = 'beginning';
      else if (/^\s*med\b/.test(suffix)) part = 'middle';
      else if (/^\s*1\s*\/\s*2/.test(suffix) || /^\s*1(?![\d.])\b/.test(suffix)) part = 'first-half';
      else if (/^\s*2\s*\/\s*2/.test(suffix) || /^\s*2(?![\d.])\b/.test(suffix)) part = 'second-half';
      best = centuryDate(c, part, text, part === 'whole' ? 'century' : 'century-part', circa);
      break;
    }
    if (best) return best;
  }
  return null;
}

/** "14 - beginning", "16 - first third": the century first, then the part (the form of the Cantus database). */
function numberThenPart(t: string, text: string, circa: boolean): FuzzyDate | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th)?\s*-\s*([a-z ]+)$/.exec(t);
  if (!m) return null;
  const c = centuryNumber(m[1]);
  const part = partIn(m[2]);
  return c && part !== 'whole' ? centuryDate(c, part, text, 'century-part', circa) : null;
}

/** Whether one side of a two-sided statement says enough on its own to be read as a date of a century. */
function isOwnSide(side: string): boolean {
  return /\d|\b[ivx]{2,}\b/.test(side) && (partIn(side) !== 'whole' || CENTURY_HINT.test(side) || /\d{3}0er/.test(side));
}

/**
 * Two statements joined to one span: "spätes 13./frühes 14. Jahrhundert", "Ende 11. oder Anfang 12. Jh.",
 * "11. Jh – 12. Jh", "1360er Jahre bis Anfang 15. Jahrhundert". "12./13. Jh." is not of this kind: its first side says
 * nothing on its own, and `centuryRules` reads it as the turn of the two centuries.
 */
function spanOfTwo(t: string, text: string, circa: boolean): FuzzyDate | null {
  const bare = t.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim();
  const sides = bare.split(/\s*(?:\/|-|\bbis\b|\boder\b|\bor\b|\bto\b)\s*/);
  if (sides.length !== 2) return null;
  // "spätes 13./frühes 14. Jahrhundert": the century word at the end holds for both sides
  const left = !CENTURY_HINT.test(sides[0]) && partIn(sides[0]) !== 'whole' ? sides[0] + ' jh.' : sides[0];
  const right = !CENTURY_HINT.test(sides[1]) && partIn(sides[1]) !== 'whole' ? sides[1] + ' jh.' : sides[1];
  if (!isOwnSide(left) || !isOwnSide(right)) return null;
  const read = (side: string): FuzzyDate | null => {
    const d = /\b(\d{3})0er/.exec(side);
    if (d) return mk({ coreFrom: +(d[1] + '0'), coreTo: +(d[1] + '0') + 9, precision: 'decade', rule: 'decade', text });
    return centuryRules(side, text, circa);
  };
  const a = read(left);
  const b = read(right);
  if (!a || !b || a.coreFrom >= b.coreTo) return null;
  const either = /\b(oder|or)\b/.test(bare);
  return mk({ coreFrom: a.coreFrom, coreTo: b.coreTo, earliest: a.earliest, latest: b.latest, precision: 'span', rule: 'span-of-two', text, circa, certainty: either ? 'low' : 'medium' });
}

/**
 * Reads one statement. `null` when nothing in it looks like a date.
 * The first rule that matches wins; the order goes from the most specific to the most general.
 */
export function parseDate(input: string): FuzzyDate | null {
  const text = input.trim();
  if (!text) return null;
  // catalogues misspell the German word for century often enough to read it anyway
  const t = normalizeText(text).replace(/\bjah?rh?undert/g, 'jahrhundert');
  const circa = CIRCA_RE.test(' ' + t);

  // 1. exact day: 2024-03-12, 12.03.1250, 12 march 1250
  let m = /\b(\d{3,4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m && year(m[1])) return mk({ coreFrom: +m[1], coreTo: +m[1], earliest: +m[1], latest: +m[1], precision: 'day', rule: 'iso-day', text, circa, certainty: 'high' });
  m = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{3,4})\b/.exec(t);
  if (m && year(m[3])) return mk({ coreFrom: +m[3], coreTo: +m[3], earliest: +m[3], latest: +m[3], precision: 'day', rule: 'dmy-day', text, circa, certainty: 'high' });
  m = /\b(\d{1,2})\.?\s+([a-z]+)\.?\s+(\d{3,4})\b/.exec(t);
  if (m && MONTHS[m[2]] && year(m[3])) return mk({ coreFrom: +m[3], coreTo: +m[3], earliest: +m[3], latest: +m[3], precision: 'day', rule: 'd-month-y', text, circa, certainty: 'high' });
  m = /\b([a-z]+)\.?\s+(\d{3,4})\b/.exec(t);
  if (m && MONTHS[m[1]] && year(m[2])) return mk({ coreFrom: +m[2], coreTo: +m[2], earliest: +m[2], latest: +m[2], precision: 'month', rule: 'month-y', text, circa, certainty: 'high' });

  const twoSided = numberThenPart(t, text, circa) ?? spanOfTwo(t, text, circa);
  if (twoSided) return twoSided;

  // "1420-1430er Jahre": a span of decades
  m = /\b(\d{3})0\s*(?:-|\/|bis)\s*(\d{3})0er\b/.exec(t);
  if (m && year(m[1] + '0') && year(m[2] + '0')) {
    return mk({ coreFrom: +(m[1] + '0'), coreTo: +(m[2] + '0') + 9, precision: 'span', rule: 'decades', text, circa, certainty: circa ? 'medium' : 'high' });
  }

  // centuries first when the text names a part of a century or no year ("Ende 12. Jh. (nach 1170?)"), else years first
  const hasYear = /\b\d{3,4}\b/.test(t);
  const centuryFirst = CENTURY_HINT.test(t) && (!hasYear || partIn(t) !== 'whole');
  if (centuryFirst) {
    const c = centuryRules(t, text, circa);
    if (c) return c;
  }

  // 2. open ends: "vor 1350", "nach 1200", "post 1214", "terminus post quem 1200", "bis 1350", "spätestens 1300"
  m = /\b(vor|ante|before|bis|spatestens|by|avant|t\.?a\.?q\.?|terminus ante quem)\s+(?:dem\s+jahr\s+|ca\.?\s+|circa\s+|um\s+)?(\d{3,4})\b/.exec(t);
  if (m && year(m[2])) {
    const y = +m[2];
    return mk({ coreFrom: y - 25, coreTo: y, earliest: null, latest: y, precision: 'open', rule: 'before', text, circa, certainty: 'medium' });
  }
  m = /\b(nach|post|after|ab|since|seit|apres|fruhestens|t\.?p\.?q\.?|terminus post quem)\s+(?:dem\s+jahr\s+|ca\.?\s+|circa\s+|um\s+)?(\d{3,4})\b/.exec(t);
  if (m && year(m[2])) {
    const y = +m[2];
    return mk({ coreFrom: y, coreTo: y + 25, earliest: y, latest: null, precision: 'open', rule: 'after', text, circa, certainty: 'medium' });
  }

  // 3. years written out: "1250-1275", "1250-75", "1280/90", "zwischen 1250 und 1275", "1250 bis 1275"
  m = /\b(\d{3,4})\s*(?:-|\/|bis|to|et|und|and|oder|or)\s*(\d{2,4})\b/.exec(t) ?? /\b(?:zwischen|between|entre)\s+(\d{3,4})\s+(?:und|and|et)\s+(\d{3,4})\b/.exec(t);
  if (m) {
    const a = year(m[1]);
    const b = a ? expandSecondYear(a, m[2]) : null;
    if (a && b && b >= a && b - a <= 150) {
      const alternative = /\b(oder|or)\b/.test(t);
      return mk({ coreFrom: a, coreTo: b, earliest: a - (circa ? CIRCA_BLUR : 0), latest: b + (circa ? CIRCA_BLUR : 0), precision: a === b ? 'year' : 'span', rule: alternative ? 'either-year' : 'year-range', text, circa, certainty: alternative ? 'low' : (circa ? 'medium' : 'high') });
    }
  }

  // 4. decades: "1250er Jahre", "1250s"
  m = /\b(\d{3})0\s*(?:er|s)\b/.exec(t);
  if (m) {
    const d = +(m[1] + '0');
    if (year(String(d))) return mk({ coreFrom: d, coreTo: d + 9, earliest: d, latest: d + 9, precision: 'decade', rule: 'decade', text, circa, certainty: circa ? 'medium' : 'high' });
  }

  // 5. centuries, when not already tried above
  if (!centuryFirst) {
    const c = centuryRules(t, text, circa);
    if (c) return c;
  }

  // 8. a lone year: "1250", "ca. 1250", "um 1250", "1250?"
  m = /\b(\d{3,4})\b/.exec(t);
  if (m && year(m[1])) {
    const y = +m[1];
    return mk({ coreFrom: y, coreTo: y, precision: 'year', rule: circa ? 'circa-year' : 'year', text, circa, certainty: circa ? 'medium' : 'high' });
  }

  return null;
}

/** All statements of a free text that has several ("13. Jh.; Nachtrag 14. Jh."). The first is the main one. */
export function parseDates(input: string): FuzzyDate[] {
  return input.split(/\s*(?:;|\n|\bnachtrag\b|\bnachtrage\b|\bergaenzt\b|\bergänzt\b|\bsupplement\b)\s*/i)
    .map((part) => parseDate(part))
    .filter((d): d is FuzzyDate => d !== null);
}

// ---------------------------------------------------------------- output formats

/** EDTF (ISO 8601-2) of a year: `1250`; the unknown end of an interval is `..`. */
function edtfYear(y: number | null): string {
  return y === null ? '..' : String(y).padStart(4, '0');
}

/** The outer limits as an EDTF interval: `1271/1305`, `../1350`, `1200/..`, or a single year `1250`. */
export function toEdtf(d: FuzzyDate): string {
  if (d.earliest !== null && d.earliest === d.latest) return edtfYear(d.earliest);
  return `${edtfYear(d.earliest)}/${edtfYear(d.latest)}`;
}

/** The likely span as an EDTF interval. */
export function coreToEdtf(d: FuzzyDate): string {
  return d.coreFrom === d.coreTo ? edtfYear(d.coreFrom) : `${edtfYear(d.coreFrom)}/${edtfYear(d.coreTo)}`;
}

/**
 * Reads what `toEdtf` and `coreToEdtf` wrote. Anything that is not a year or an interval of years gives `null`.
 * `core` is optional; without it the core equals the outer limits (an open end is closed by 25 years).
 */
export function fromEdtf(outer: string, core?: string): { earliest: number | null; latest: number | null; coreFrom: number; coreTo: number } | null {
  const read = (s: string): [number | null, number | null] | null => {
    const m = /^\s*(\d{3,4}|\.\.)?(?:\/(\d{3,4}|\.\.))?\s*$/.exec(s);
    if (!m || m[1] === undefined) return null;
    const a = m[1] === '..' ? null : +m[1];
    const b = m[2] === undefined ? a : m[2] === '..' ? null : +m[2];
    return [a, b];
  };
  const o = read(outer);
  if (!o) return null;
  const c = core ? read(core) : null;
  const coreFrom = c?.[0] ?? o[0] ?? (o[1] !== null ? o[1] - 25 : 0);
  const coreTo = c?.[1] ?? o[1] ?? (o[0] !== null ? o[0] + 25 : 0);
  return { earliest: o[0], latest: o[1], coreFrom, coreTo };
}

/** TEI `cert` value (`high`, `medium`, `low`) of the date. */
export function teiCert(d: FuzzyDate): DateCertainty {
  return d.certainty;
}

/**
 * The date as a TEI `origDate` element, using the attributes of `att.datable.w3c`: `@when` for one year,
 * `@notBefore` / `@notAfter` for limits, `@cert` for certainty, and the original wording as text content.
 * `precision` is written as the TEI `@precision`-like attribute `precision` only when the date is circa.
 */
export function toTei(d: FuzzyDate): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const attrs: string[] = [];
  if (d.earliest !== null && d.earliest === d.latest) attrs.push(`when="${edtfYear(d.earliest)}"`);
  else {
    if (d.earliest !== null) attrs.push(`notBefore="${edtfYear(d.earliest)}"`);
    if (d.latest !== null) attrs.push(`notAfter="${edtfYear(d.latest)}"`);
  }
  attrs.push(`cert="${d.certainty}"`);
  if (d.circa) attrs.push('precision="medium"');
  return `<origDate ${attrs.join(' ')}>${esc(d.text)}</origDate>`;
}

/** A short human label: `1176–1200 (blur 1171–1205)`. */
export function describeDate(d: FuzzyDate): string {
  const core = d.coreFrom === d.coreTo ? String(d.coreFrom) : `${d.coreFrom}–${d.coreTo}`;
  const blur = d.earliest === d.coreFrom && d.latest === d.coreTo
    ? ''
    : ` (${d.earliest ?? '…'}–${d.latest ?? '…'})`;
  return core + blur;
}

/** The fuzzy date for a year span written by hand (the date editor). */
export function manualDate(init: { coreFrom: number; coreTo: number; blurBefore: number; blurAfter: number; openBefore?: boolean; openAfter?: boolean; circa?: boolean; precision: DatePrecision; certainty: DateCertainty; text?: string }): FuzzyDate {
  return {
    earliest: init.openBefore ? null : init.coreFrom - init.blurBefore,
    latest: init.openAfter ? null : init.coreTo + init.blurAfter,
    coreFrom: init.coreFrom,
    coreTo: init.coreTo,
    precision: init.precision,
    circa: !!init.circa,
    certainty: init.certainty,
    rule: 'manual',
    text: init.text ?? '',
  };
}

/** How far a fuzzy date overlaps a window of years: `core` (the likely span touches it), `outer` (only the blur), or `none`. */
export function overlapWithWindow(d: Pick<FuzzyDate, 'earliest' | 'latest' | 'coreFrom' | 'coreTo'>, from: number, to: number): 'core' | 'outer' | 'none' {
  if (d.coreFrom <= to && d.coreTo >= from) return 'core';
  const lo = d.earliest ?? -Infinity;
  const hi = d.latest ?? Infinity;
  return lo <= to && hi >= from ? 'outer' : 'none';
}
