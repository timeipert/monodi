import { NoteFlagDef } from '@monodi/core/document';
import { MeiAnnotationDialogComponent, MeiAnnotationResult } from './mei-annotation-dialog.component';

/**
 * The flag section of the dialog "MEI attributes" of a note: the flags of the project can be set or cleared there, a hand-set
 * value that a flag writes can be replaced by the flag, and the dialog returns the attributes and the flags together.
 */
describe('MEI attribute dialog: flags of the note', () => {
  const VIRGA: NoteFlagDef = { key: 'V', label: 'Virga', abbrev: 'V', mei: { tilt: 's' } };
  const EMPTY: NoteFlagDef = { key: 'E', label: 'Empty', abbrev: 'E' };

  async function open(inputs: Partial<MeiAnnotationDialogComponent>): Promise<{ dialog: MeiAnnotationDialogComponent; close: jasmine.Spy }> {
    const close = jasmine.createSpy('close');
    const registry = { ready: async () => undefined, forProfile: () => undefined };
    const dialog = new MeiAnnotationDialogComponent({ close } as any, registry as any);
    Object.assign(dialog, inputs);
    await dialog.ngOnInit();
    return { dialog, close };
  }

  it('offers the flags only for a note, not for an accidental, a neume or a syllable, and only when the project has flags', async () => {
    expect((await open({ target: 'nc', flagDefs: [VIRGA] })).dialog.showFlags).toBeTrue();
    expect((await open({ target: 'nc', flagDefs: [] })).dialog.showFlags).toBeFalse();
    expect((await open({ target: 'nc', elementName: 'accid', flagDefs: [VIRGA] })).dialog.showFlags).toBeFalse();
    expect((await open({ target: 'neume', flagDefs: [VIRGA] })).dialog.showFlags).toBeFalse();
  });

  it('returns the attributes and the flags as chosen in the dialog', async () => {
    const { dialog, close } = await open({ target: 'nc', flagDefs: [VIRGA, EMPTY], flags: ['E'], attrs: { type: 'a' } });
    dialog.toggleFlag('V');
    dialog.toggleFlag('E');
    dialog.apply();
    expect(close).toHaveBeenCalledWith({ attrs: { type: 'a' }, flags: ['V'] } as MeiAnnotationResult);
  });

  it('returns no flags for an element that takes none', async () => {
    const { dialog, close } = await open({ target: 'syllable', flagDefs: [VIRGA], attrs: { label: 'x' } });
    dialog.apply();
    expect(close).toHaveBeenCalledWith({ attrs: { label: 'x' } });
  });

  it('replaces a hand-set value by the flag that writes the same', async () => {
    const { dialog, close } = await open({ target: 'nc', flagDefs: [VIRGA], attrs: { tilt: 's', type: 'a' } });
    const row = dialog.rows.find(r => r.name === 'tilt')!;
    expect(dialog.flagForRow(row)).toBe(VIRGA);
    expect(dialog.flagForRow(dialog.rows.find(r => r.name === 'type')!)).toBeUndefined();
    dialog.useFlag(row, VIRGA);
    dialog.apply();
    expect(close).toHaveBeenCalledWith({ attrs: { type: 'a' }, flags: ['V'] });
  });

  it('describes what a flag writes, and says so when it writes nothing', async () => {
    const { dialog } = await open({ target: 'nc', flagDefs: [VIRGA, EMPTY] });
    expect(dialog.flagWrites(VIRGA)).toBe('tilt="s"');
    expect(dialog.flagWrites(EMPTY)).toBe('nothing (no MEI form chosen)');
  });

  it('leaves the attributes that the flags of the note write out of the generated list', async () => {
    const { dialog } = await open({ target: 'nc', flagDefs: [VIRGA], flags: ['V'], generated: { tilt: 's', con: 'g' } });
    expect(dialog.generatedEntries.map(e => e.name)).toEqual(['con']);
  });
});

/** The scope switch of the dialog: a rule with a scope stored in the document, instead of attributes set by hand. */
describe('MEI attribute dialog: scope', () => {
  const note = (uuid: string, base: 'G' | 'A', octave = 4): any => ({ uuid, base, octave, noteType: 'Normal', liquescent: false, focus: false });
  const root: any = {
    kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1',
    children: [{ kind: 'FormteilContainer', uuid: 'f', data: [], children: [{ kind: 'ZeileContainer', uuid: 'z1', children: [
      { kind: 'Syllable', uuid: 's1', text: 'Glo', syllableType: 'Normal', notes: { spaced: [{ nonSpaced: [{ grouped: [note('n1', 'G'), note('n2', 'A')] }] }] } },
      { kind: 'Syllable', uuid: 's2', text: 'ri', syllableType: 'Normal', notes: { spaced: [{ nonSpaced: [{ grouped: [note('n3', 'G')] }] }] } }
    ] }] }]
  };
  const place = { syllableUuid: 's1', lineUuid: 'z1', syllableText: 'Glo', pitch: 'G4', noteType: 'Normal', pattern: '[*u]' };

  async function open(inputs: Partial<MeiAnnotationDialogComponent>): Promise<{ dialog: MeiAnnotationDialogComponent; close: jasmine.Spy }> {
    const close = jasmine.createSpy('close');
    const registry = { ready: async () => undefined, forProfile: () => undefined };
    const dialog = new MeiAnnotationDialogComponent({ close } as any, registry as any);
    Object.assign(dialog, { root, place, target: 'nc', newRuleId: 'rule-1' }, inputs);
    await dialog.ngOnInit();
    return { dialog, close };
  }

  it('offers a scope only for an element of the open document', async () => {
    expect((await open({})).dialog.canScope).toBeTrue();
    expect((await open({ root: undefined })).dialog.canScope).toBeFalse();
    expect((await open({ elementName: 'accid' })).dialog.canScope).toBeFalse();
    expect((await open({ target: 'syllable' })).dialog.scopes).toEqual(['line', 'document']);
  });

  it('sets the attributes by hand while the scope is "this note only"', async () => {
    const { dialog, close } = await open({ attrs: { tilt: 'n' } });
    dialog.apply();
    expect(close).toHaveBeenCalledWith({ attrs: { tilt: 'n' } });
  });

  it('makes a rule for a wider scope, counts what it reaches and leaves the attributes of the note as they are', async () => {
    const { dialog, close } = await open({ attrs: { tilt: 'n' } });
    dialog.setScope('line');
    dialog.like = 'pitch';
    expect(dialog.rows).toEqual([]);
    expect(dialog.canApply).toBeFalse();
    expect(dialog.draftProblem).toContain('at least one attribute');
    dialog.add('curve');
    dialog.rows[0].value = 'a';
    expect(dialog.draftSentence).toBe('For every note where line id is "z1" and pitch is "G4": set @curve = "a".');
    expect(dialog.draftCount).toBe(2);
    expect(dialog.canApply).toBeTrue();
    dialog.apply();
    const result: MeiAnnotationResult = close.calls.mostRecent().args[0];
    expect(result.attrs).toEqual({ tilt: 'n' });
    expect(result.flags).toBeUndefined();
    expect(result.rule?.id).toBe('rule-1');
    expect(result.rule?.name).toBe('Set @curve on a note with pitch G4 in this line');
    expect(result.rule?.set).toEqual({ curve: 'a' });
    expect(result.rule?.conditions?.map(c => c.field)).toEqual(['line.uuid', 'note.pitch']);
  });

  it('keeps the two sets of rows apart when the scope is switched back and forth', async () => {
    const { dialog } = await open({ attrs: { tilt: 'n' } });
    dialog.setScope('document');
    dialog.add('curve');
    dialog.setScope('this');
    expect(dialog.rows.map(r => r.name)).toEqual(['tilt']);
    dialog.setScope('document');
    expect(dialog.rows.map(r => r.name)).toEqual(['curve']);
  });

  it('accepts a placeholder in the value of a rule', async () => {
    const { dialog } = await open({});
    dialog.setScope('syllable');
    dialog.add('label');
    dialog.rows[0].value = '{syllable.text|slug}-{note.index}';
    expect(dialog.canApply).toBeTrue();
    dialog.rows[0].value = '{syllable.txt}';
    expect(dialog.canApply).toBeFalse();
  });

  it('switches a stored rule off and deletes another, and returns the list', async () => {
    const mk = (id: string): any => ({ id, name: id, enabled: true, target: 'nc', match: {}, set: { a: '1' } });
    const { dialog, close } = await open({ documentRules: [mk('a'), mk('b')] });
    dialog.toggleDocumentRule(dialog.documentRules[0]);
    dialog.deleteDocumentRule(dialog.documentRules[1]);
    dialog.apply();
    const result: MeiAnnotationResult = close.calls.mostRecent().args[0];
    expect(result.rule).toBeUndefined();
    expect(result.documentRules?.map(r => [r.id, r.enabled])).toEqual([['a', false]]);
  });
});

/** The simple form of the dialog: shapes, flags and "Apply to"; everything else is behind "More attributes and options". */
describe('MEI attribute dialog: simple form', () => {
  const catalog: any = {
    format: 1, id: 't', label: 'Test schema', schemaVersion: '5.0', origin: 'user',
    attrDefs: { tilt: { name: 'tilt', type: 'other' }, curve: { name: 'curve', type: 'other' }, label: { name: 'label', type: 'string' } },
    elements: { nc: { attrs: ['tilt', 'curve', 'label'], children: [] }, neume: { attrs: ['label'], children: [] }, syllable: { attrs: ['label'], children: [] } }
  };
  const VIRGA: NoteFlagDef = { key: 'V', label: 'Virga', abbrev: 'V', mei: { tilt: 's' } };
  const place = { syllableUuid: 's1', lineUuid: 'z1', syllableText: 'Glo', pitch: 'G4', noteType: 'Normal', pattern: '[*u]' };
  const root: any = { kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1', children: [] };

  async function open(inputs: Partial<MeiAnnotationDialogComponent>): Promise<MeiAnnotationDialogComponent> {
    const registry = { ready: async () => undefined, forProfile: () => catalog };
    const dialog = new MeiAnnotationDialogComponent({ close: () => undefined } as any, registry as any);
    Object.assign(dialog, { target: 'nc' }, inputs);
    await dialog.ngOnInit();
    return dialog;
  }

  it('starts with "More" closed for a note that has shapes and nothing else set', async () => {
    const d = await open({ attrs: {} });
    expect(d.shapeGroups.length).toBeGreaterThan(0);
    expect(d.moreOpen).toBeFalse();
  });

  it('keeps "More" closed when the only attributes set are shapes, and opens it for any other attribute', async () => {
    expect((await open({ attrs: { tilt: 's', curve: 'a' } })).moreOpen).toBeFalse();
    expect((await open({ attrs: { label: 'x' } })).moreOpen).toBeTrue();
  });

  it('opens "More" when rules are stored in the document', async () => {
    const rule: any = { id: 'a', name: 'a', enabled: true, target: 'nc', match: {}, set: { label: '1' } };
    expect((await open({ documentRules: [rule] })).moreOpen).toBeTrue();
  });

  it('opens "More" when the simple form would be empty: a neume or a syllable has no shapes and no flags', async () => {
    expect((await open({ target: 'neume' })).moreOpen).toBeTrue();
    expect((await open({ target: 'syllable' })).moreOpen).toBeTrue();
  });

  it('a note with flags keeps "More" closed even when it has no shapes', async () => {
    const registry = { ready: async () => undefined, forProfile: () => undefined };
    const dialog = new MeiAnnotationDialogComponent({ close: () => undefined } as any, registry as any);
    Object.assign(dialog, { target: 'nc', flagDefs: [VIRGA] });
    await dialog.ngOnInit();
    expect(dialog.shapeGroups.length).toBe(0);
    expect(dialog.moreOpen).toBeFalse();
  });

  it('offers "Apply to" as buttons: the element itself, then the wider places', async () => {
    const d = await open({ root, place });
    expect(d.scopeButtons.map(b => [b.key, b.label])).toEqual([
      ['this', 'This note'], ['syllable', 'In this syllable'], ['line', 'In this line'], ['document', 'In this document']
    ]);
    const s = await open({ root, place, target: 'syllable' });
    expect(s.scopeButtons.map(b => b.label)).toEqual(['This syllable', 'In this line', 'In this document']);
  });

  it('a shape picked while "More" is closed becomes an attribute of the rule for a wider scope', async () => {
    const d = await open({ root, place, newRuleId: 'r1' });
    d.setScope('line');
    d.setShape('tilt', 's');
    expect(d.moreOpen).toBeFalse();
    expect(d.draftRule?.set).toEqual({ tilt: 's' });
    expect(d.canApply).toBeTrue();
  });
});

