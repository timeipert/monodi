// The rows of the start page of the MEI settings: contents, "changed", reset (start-rows.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { baselineOf, changedCount, resetRow, rowChanged, startRows } from './start-rows.ts';
import { MEI_PRESETS, defaultMeiProfile } from './mapping.model.ts';
import type { MeiMappingProfileV2 } from './mapping.model.ts';
import type { NoteFlagDef } from '../document/note-flags.ts';

const row = (p: MeiMappingProfileV2, id: string, flags: NoteFlagDef[] = []) => startRows(p, flags).find(r => r.id === id)!;

describe('start page rows', () => {
  it('lists every section once, in three groups, with the real content of the profile', () => {
    const p = defaultMeiProfile();
    const rows = startRows(p, [{ key: 'V', label: 'Virga', abbrev: 'V' }]);
    assert.deepEqual(rows.map(r => r.id), ['structure', 'levels', 'elements', 'header', 'flags', 'patterns', 'rules', 'schema']);
    assert.deepEqual([...new Set(rows.map(r => r.group))], ['File structure', 'Extra MEI on notes', 'Checks']);
    assert.deepEqual(row(p, 'levels').chips, ['<syllable>', '<syl>', '<neume>', '<nc>']);
    assert.deepEqual(row(p, 'structure').chips.slice(0, 2), ['5 lines', 'G clef']);
    assert.deepEqual(row(p, 'header').chips, ['level 1', 'minimal']);
    assert.deepEqual(row(p, 'flags', [{ key: 'V', label: 'Virga', abbrev: 'V' }]).chips, ['V Virga']);
    assert.deepEqual(row(p, 'rules').chips, []);
    assert.equal(row(p, 'rules').example, 'pitch G4 → tilt="s"');
  });

  it('a profile that has not been changed has no changed row', () => {
    const p = defaultMeiProfile();
    assert.deepEqual(startRows(p).filter(r => r.changed), []);
    assert.deepEqual(changedCount(startRows(p)), { changed: 0, ofRows: 5 });
  });

  it('a built-in profile is compared with its preset, so it is not changed either', () => {
    for (const preset of MEI_PRESETS) {
      const p = preset.build();
      assert.deepEqual(startRows(p).filter(r => r.changed).map(r => r.id), [], preset.id);
    }
    // The premensural preset differs from the default in its element names.
    assert.equal(rowChanged(MEI_PRESETS[1].build(), 'levels', defaultMeiProfile()), true);
  });

  it('marks the row of each changed setting, and only that row', () => {
    const header = defaultMeiProfile(); header.headerLevel = 2;
    assert.deepEqual(startRows(header).filter(r => r.changed).map(r => r.id), ['header']);
    const staff = defaultMeiProfile(); staff.staff = { lines: 4, clefShape: 'C', clefLine: 3 };
    assert.deepEqual(startRows(staff).filter(r => r.changed).map(r => r.id), ['structure']);
    const tag = defaultMeiProfile(); tag.entities.note.tag = 'punctum';
    assert.deepEqual(startRows(tag).filter(r => r.changed).map(r => r.id), ['levels']);
    const attr = defaultMeiProfile(); attr.entities.note.attributes.push({ name: 'label', source: 'static', value: 'x' });
    assert.deepEqual(startRows(attr).filter(r => r.changed).map(r => r.id), ['elements']);
    const schema = defaultMeiProfile(); schema.attributePolicy = 'strict';
    assert.deepEqual(startRows(schema).filter(r => r.changed).map(r => r.id), ['schema']);
  });

  it('a field that is left unset counts as the default', () => {
    const p = defaultMeiProfile();
    delete p.headerLevel; delete p.staff; delete p.lineBreaks;
    assert.deepEqual(startRows(p).filter(r => r.changed), []);
  });

  it('a value that equals the documented default is not a change, even when it is written out', () => {
    const p = defaultMeiProfile();
    p.headerLevel = 1; p.accidentals = 'accid'; p.lineBreaks = true; p.staff = { lines: 5, clefShape: 'G', clefLine: 2 };
    assert.deepEqual(startRows(p).filter(r => r.changed), []);
    p.accidentals = 'note';
    assert.deepEqual(startRows(p).filter(r => r.changed).map(r => r.id), ['structure']);
  });

  it('rules, flags and shapes are additions of the project: listed, never changed, no reset', () => {
    const p = defaultMeiProfile();
    p.annotationRules = [{ id: 'a', name: 'tilt of G4', enabled: true, target: 'nc', match: {}, set: { tilt: 's' } }];
    const r = row(p, 'rules');
    assert.deepEqual(r.chips, ['tilt of G4']);
    assert.equal(r.changed, false);
    assert.equal(r.resettable, false);
    assert.deepEqual(changedCount(startRows(p)), { changed: 0, ofRows: 5 });
  });

  it('shows the first three entries and the rest as a count', () => {
    const p = defaultMeiProfile();
    p.annotationRules = ['a', 'b', 'c', 'd', 'e'].map(n => ({ id: n, name: n, enabled: true, target: 'nc' as const, match: {}, set: { x: '1' } }));
    assert.deepEqual(row(p, 'rules').chips, ['a', 'b', 'c', '+2']);
    assert.equal(row(p, 'rules').summary, '5 rules');
  });

  it('resets one row and leaves the others', () => {
    const p = defaultMeiProfile();
    p.headerLevel = 3;
    p.staff = { lines: 4, clefShape: 'C', clefLine: 3 };
    p.entities.note.tag = 'punctum';
    resetRow(p, 'header');
    assert.deepEqual(startRows(p).filter(r => r.changed).map(r => r.id), ['structure', 'levels']);
    resetRow(p, 'structure');
    resetRow(p, 'levels');
    assert.deepEqual(startRows(p).filter(r => r.changed), []);
    assert.equal(p.entities.note.tag, 'nc');
  });

  it('resetting the elements keeps the element names and puts the attributes back', () => {
    const p = defaultMeiProfile();
    p.entities.note.tag = 'punctum';
    p.entities.note.attributes = [];
    resetRow(p, 'elements');
    assert.equal(p.entities.note.tag, 'punctum');
    assert.ok(p.entities.note.attributes.length > 0);
    assert.equal(rowChanged(p, 'elements'), false);
  });

  it('a reset never touches the additions of the project', () => {
    const p = defaultMeiProfile();
    p.annotationRules = [{ id: 'a', name: 'a', enabled: true, target: 'nc', match: {}, set: { x: '1' } }];
    p.patternRules = [{ id: 'p', pattern: '[*d]', enabled: true, nc: [{}, {}] }];
    for (const id of ['structure', 'levels', 'elements', 'header', 'schema'] as const) resetRow(p, id);
    assert.equal(p.annotationRules.length, 1);
    assert.equal(p.patternRules.length, 1);
  });

  it('baselineOf picks the preset of a built-in profile and the default otherwise', () => {
    assert.equal(baselineOf(MEI_PRESETS[1].build()).presetId, MEI_PRESETS[1].id);
    assert.equal(baselineOf(defaultMeiProfile()).presetId, undefined);
  });
});
