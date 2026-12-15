/**
 * The rows of the start page of the MEI settings: one row per thing that can be customized, with what it is set to now,
 * whether that differs from the default, and a reset to the default. No DOM, so it can be tested in Node.
 *
 * What it is for. The settings have eight sections. A person who only wants to see what is set, or change one thing, should
 * not have to open them all: the start page lists every section as a row with its real content (the element names, the
 * flags, the rules), marks the rows that differ from the default, and opens the section on a click.
 *
 * What "default" means. The profile it came from: a built-in profile (`presetId`, see `MEI_PRESETS`) is compared with its
 * preset, every other profile with `defaultMeiProfile()`. A field that a profile leaves unset counts as the default.
 * Flags, pattern rules and annotation rules are additions of the project and have no default; they are listed, never
 * marked as changed.
 */
import type { MeiEntityKey, MeiMappingProfileV2 } from './mapping.model';
import { DEFAULT_STAFF, MEI_PRESETS, defaultMeiProfile } from './mapping.model';
import { bodyStructureOf } from './structure';
import type { NoteFlagDef } from '../document/note-flags';

export type StartRowId = 'structure' | 'levels' | 'elements' | 'header' | 'flags' | 'patterns' | 'rules' | 'schema';

/** The section of the settings that a row opens. `elements` opens with an entity selected. */
export interface StartTarget {
  section: 'general' | 'levels' | 'elements' | 'header' | 'flags' | 'patterns' | 'rules' | 'schema';
  entity?: MeiEntityKey;
}

export interface StartRow {
  id: StartRowId;
  group: 'File structure' | 'Extra MEI on notes' | 'Checks';
  title: string;
  /** Keywords of what the section covers. */
  hint: string;
  /** What is set now, as short items; empty when nothing is set. */
  chips: string[];
  /** A short text after the chips (a count); may be empty. */
  summary: string;
  /** Shown greyed when `chips` is empty: a tiny example of what would go here. */
  example: string;
  /** The row has a default and differs from it. */
  changed: boolean;
  /** The row has a default, so "Reset to default" exists for it. */
  resettable: boolean;
  opens: StartTarget;
}

/** The profile that "default" means for `profile`. */
export function baselineOf(profile: MeiMappingProfileV2): MeiMappingProfileV2 {
  return MEI_PRESETS.find(p => p.id === profile.presetId)?.build() ?? defaultMeiProfile();
}

type Field = keyof MeiMappingProfileV2;
const STRUCTURE_FIELDS: Field[] = [
  'skeleton', 'schemaConformant', 'syllableTypes', 'staff', 'lineBreaks', 'voices', 'voiceText', 'voiceLink', 'voiceLabels',
  'voiceBracket', 'firstLineBreak', 'wordPosition', 'adiastematic', 'accidentals', 'inlineInterventions'
];
const HEADER_FIELDS: Field[] = ['emitHeader', 'headerLevel'];
const SCHEMA_FIELDS: Field[] = ['schemaId', 'attributePolicy', 'schemaExtensions'];
const LEVEL_ENTITIES: MeiEntityKey[] = ['syllable', 'syllableText', 'neume', 'note'];

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** What an unset field means (the documented default of the export); a field not listed here is unset in the default as well. */
const UNSET: Partial<Record<Field, unknown>> = {
  headerLevel: 1, schemaConformant: true, staff: DEFAULT_STAFF, lineBreaks: true, voices: true, firstLineBreak: true, wordPosition: true,
  adiastematic: 'contour', accidentals: 'accid', voiceText: 'first', voiceLink: 'corresp', voiceBracket: false, inlineInterventions: false,
  emitHeader: true, attributePolicy: 'warn', schemaId: 'mei-5.0-all'
};

const effective = (profile: MeiMappingProfileV2, f: Field): unknown => profile[f] ?? UNSET[f];

/** Fields differ when their effective values differ: a field that is left unset counts as its documented default. */
function fieldsDiffer(profile: MeiMappingProfileV2, base: MeiMappingProfileV2, fields: Field[]): boolean {
  return fields.some(f => !same(effective(profile, f), effective(base, f)));
}

function entitiesWithoutTags(profile: MeiMappingProfileV2): unknown {
  return Object.fromEntries(Object.entries(profile.entities).map(([k, e]) => [k, { ...e, tag: undefined }]));
}

/** Whether a row differs from the default; a row without a default is never changed. */
export function rowChanged(profile: MeiMappingProfileV2, id: StartRowId, base: MeiMappingProfileV2 = baselineOf(profile)): boolean {
  switch (id) {
    case 'structure': return fieldsDiffer(profile, base, STRUCTURE_FIELDS);
    case 'levels':
      return !same(bodyStructureOf(profile), bodyStructureOf(base)) || LEVEL_ENTITIES.some(k => profile.entities[k]?.tag !== base.entities[k]?.tag);
    case 'elements': return !same(entitiesWithoutTags(profile), entitiesWithoutTags(base));
    case 'header': return fieldsDiffer(profile, base, HEADER_FIELDS);
    case 'schema': return fieldsDiffer(profile, base, SCHEMA_FIELDS);
    default: return false;
  }
}

const RESETTABLE: StartRowId[] = ['structure', 'levels', 'elements', 'header', 'schema'];

/** Puts the settings of a row back to the default, in place. A row without a default is left alone. */
export function resetRow(profile: MeiMappingProfileV2, id: StartRowId, base: MeiMappingProfileV2 = baselineOf(profile)): void {
  const record = profile as unknown as Record<string, unknown>;
  const reset = (fields: Field[]) => {
    for (const f of fields) {
      const v = base[f];
      if (v === undefined) delete record[f]; else record[f] = clone(v);
    }
  };
  switch (id) {
    case 'structure': reset(STRUCTURE_FIELDS); break;
    case 'header': reset(HEADER_FIELDS); break;
    case 'schema': reset(SCHEMA_FIELDS); break;
    case 'levels':
      profile.structure = clone(bodyStructureOf(base));
      for (const k of LEVEL_ENTITIES) if (profile.entities[k] && base.entities[k]) profile.entities[k].tag = base.entities[k].tag;
      break;
    case 'elements':
      for (const k of Object.keys(base.entities) as MeiEntityKey[]) {
        const tag = profile.entities[k]?.tag ?? base.entities[k].tag;
        profile.entities[k] = { ...clone(base.entities[k]), tag };
      }
      break;
    default: break;
  }
}

const more = (items: string[], max = 3): string[] => (items.length > max ? [...items.slice(0, max), `+${items.length - max}`] : items);

/** All rows of the start page, in display order. */
export function startRows(profile: MeiMappingProfileV2, flags: NoteFlagDef[] = []): StartRow[] {
  const base = baselineOf(profile);
  const staff = profile.staff ?? DEFAULT_STAFF;
  const tag = (k: MeiEntityKey) => `<${profile.entities[k]?.tag ?? k}>`;
  const level = profile.headerLevel ?? 1;
  const patterns = profile.patternRules ?? [];
  const rules = profile.annotationRules ?? [];
  const row = (r: Omit<StartRow, 'changed' | 'resettable' | 'summary' | 'example'> & Partial<Pick<StartRow, 'summary' | 'example'>>): StartRow =>
    ({ summary: '', example: '', ...r, resettable: RESETTABLE.includes(r.id), changed: rowChanged(profile, r.id, base) });
  const F = 'File structure' as const, X = 'Extra MEI on notes' as const, C = 'Checks' as const;
  return [
    row({ id: 'structure', group: F, title: 'Structure', hint: 'staff, clef, line breaks, voices', opens: { section: 'general' },
      chips: [`${staff.lines} lines`, `${staff.clefShape} clef`, ...(profile.lineBreaks !== false ? ['line breaks'] : []), ...(profile.voices !== false ? ['voices'] : [])] }),
    row({ id: 'levels', group: F, title: 'Element names', hint: 'syllable, neume, note, text', opens: { section: 'levels' },
      chips: LEVEL_ENTITIES.map(tag) }),
    row({ id: 'elements', group: F, title: 'Note attributes', hint: 'what every note carries', opens: { section: 'elements', entity: 'note' },
      chips: more((profile.entities.note?.attributes ?? []).map(a => '@' + a.name), 4) }),
    row({ id: 'header', group: F, title: 'File header', hint: 'title, source, publication', opens: { section: 'header' },
      chips: profile.emitHeader ? [`level ${level}`, ['', 'minimal', 'standard', 'extended'][level]] : ['no header'] }),
    row({ id: 'flags', group: X, title: 'Flags', hint: 'a letter on a note', opens: { section: 'flags' },
      chips: more(flags.map(f => `${f.key} ${f.label}`)), summary: flags.length > 3 ? `${flags.length} flags` : '', example: 'V → type="virga"' }),
    row({ id: 'patterns', group: X, title: 'Neume shapes', hint: 'fixed MEI per shape', opens: { section: 'patterns' },
      chips: more(patterns.map(p => p.pattern)), summary: patterns.length > 3 ? `${patterns.length} shapes` : '', example: '[*d] → type="clivis"' }),
    row({ id: 'rules', group: X, title: 'Rules', hint: 'if … then …', opens: { section: 'rules' },
      chips: more(rules.map(r => r.name)), summary: rules.length > 3 ? `${rules.length} rules` : '', example: 'pitch G4 → tilt="s"' }),
    row({ id: 'schema', group: C, title: 'Schema', hint: 'valid attributes', opens: { section: 'schema' },
      chips: [profile.schemaId ?? 'MEI 5.0'] })
  ];
}

/** How many rows differ from the default, and how many rows have a default at all. */
export function changedCount(rows: StartRow[]): { changed: number; ofRows: number } {
  const withDefault = rows.filter(r => r.resettable);
  return { changed: withDefault.filter(r => r.changed).length, ofRows: withDefault.length };
}
