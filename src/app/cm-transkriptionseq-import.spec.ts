import { Source } from './api.service';
import { applyPlan, EXCHANGE_FORMAT, planChangesAnything, planImport } from './annotation-exchange';
import { convertCmTranscriptionFile, isCmTranscriptionFile, parseAnnotationFile, parseAnnotationFileSet, splitRegionKey } from './cm-transkriptionseq-import';
import { buildNotationDoc, notationNotes } from './notation-doc';

const source = (extra: Partial<Source> = {}): Source => ({
  id: 'src-1', quellensigle: 'Ful 62', herkunftsregion: '', herkunftsort: '', herkunftsinstitution: '', ordenstradition: '',
  quellentyp: '', bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung: '', ...extra
});

/** The shape of a Neume Viewer manuscript export, cut down. */
const backup = (extra: any = {}): any => ({
  schemaVersion: 2, type: 'cm-manuscript-export', exportedAt: '2026-10-09T15:09:18.561Z', exportedManuscripts: ['Ful 62'],
  data: {
    personalTables: [{
      id: 't', name: 'Ful 62', source: 'Ful 62', notes: 'Notator A: f. 91.', patterns: [],
      rows: [
        { pattern: '*', customId: '10', notes: '' },
        { pattern: '[*dL]', customId: '10+/20- ', notes: 'seldom' },     // a stray space, as in real files
        { pattern: '*', customId: '99', notes: '' },                      // the same pattern again: the first wins
        { pattern: '', customId: '5', notes: '' },
      ],
    }],
    regions: {
      'Ful 62_91v': [{ id: 'r_1', name: 'Line 1', points: '15,9 94,9 94,18 15,18' }],
      'Ful 62_92r [3]': [],
      'WiSch 4_5_12r': [{ id: 'r_2', name: 'Line 3', points: '10,10 50,10 50,20 10,20' }],
    },
    regionItems: {
      r_1: [
        { id: 17875, pattern: '*', points: '20,10 24,10 24,16 20,16', variant: 'a', linkData: { sysId: 'Ful 62-91-2|91v|1|et|D4' } },
        { id: 17876, pattern: '[*dL]', points: '30,10 34,10 34,16 30,16', variant: '' },
      ],
      r_2: [{ id: 1, pattern: '*', points: '12,12 16,12 16,18 12,18' }],
    },
    iiifLinks: { 'Ful 62': 'https://fuldig.example/manifest/', 'Only Linked': 'https://x/m.json' },
    manualLines: {}, directSnippets: [],
    ...extra,
  },
});

describe('Neume Viewer files', () => {
  describe('recognising', () => {
    it('knows a backup and a manuscript export, and nothing else', () => {
      expect(isCmTranscriptionFile(backup())).toBeTrue();
      expect(isCmTranscriptionFile({ ...backup(), type: 'cm-workspace-backup' })).toBeTrue();
      expect(isCmTranscriptionFile({ format: EXCHANGE_FORMAT, version: 1, sources: [] })).toBeFalse();
      expect(isCmTranscriptionFile(null)).toBeFalse();
      expect(isCmTranscriptionFile({ type: 'cm-manuscript-export' })).toBeFalse();   // no data
    });

    it('splits a region key at its last underscore', () => {
      expect(splitRegionKey('Ful 62_91v')).toEqual({ source: 'Ful 62', folio: '91v' });
      expect(splitRegionKey('WiSch 4_5_12r')).toEqual({ source: 'WiSch 4_5', folio: '12r' });
      expect(splitRegionKey('nounderscore')).toBeNull();
      expect(splitRegionKey('trailing_')).toBeNull();
    });
  });

  describe('convertCmTranscriptionFile', () => {
    const file = convertCmTranscriptionFile(backup());
    const ful = file.sources.find(s => s.quellensigle === 'Ful 62')!;

    it('becomes an annotation exchange file, one source per manuscript', () => {
      expect(file.format).toBe(EXCHANGE_FORMAT);
      expect(file.sources.map(s => s.quellensigle).sort()).toEqual(['Ful 62', 'WiSch 4_5']);   // not the source that only has a link
    });

    it('makes a neume table row of each pattern: the customId is the Reference ID', () => {
      expect(ful.equivalents).toEqual([
        { pattern: '*', refId: '10' },
        { pattern: '[*dL]', refId: '10+/20-', notes: 'seldom' },
      ]);
    });

    it('keeps regions with their page label and ids, and leaves out pages without lines', () => {
      expect(ful.annotationRegions).toEqual([{ id: 'r_1', name: 'Line 1', points: '15,9 94,9 94,18 15,18', folio: '', folioLabel: '91v' }]);
    });

    it('keeps the label of the scan a line was drawn on, and not its index', () => {
      const f = convertCmTranscriptionFile(backup({
        regions: { 'Ful 62_33r': [{ id: 'r_1', name: 'Line 1', points: '1,1 9,1 9,9 1,9', canvas: { index: 70, label: '0071' } }] },
      }));
      expect(f.sources[0].annotationRegions).toEqual([{ id: 'r_1', name: 'Line 1', points: '1,1 9,1 9,9 1,9', folio: '', folioLabel: '33r', canvasLabel: '0071' }]);
    });

    it('keeps the index only for a scan that has no label to go by', () => {
      const f = convertCmTranscriptionFile(backup({
        regions: { 'Dar 868_151v': [{ id: 'r_1', name: 'Line 1', points: '1,1 9,1 9,9 1,9', canvas: { index: 302, label: '-' } }] },
      }));
      expect(f.sources.find(x => x.quellensigle === 'Dar 868')!.annotationRegions).toEqual([{ id: 'r_1', name: 'Line 1', points: '1,1 9,1 9,9 1,9', folio: '302', folioLabel: '151v', canvasLabel: '-' }]);
    });

    it('keeps snippets with their variant and the link to the transcription', () => {
      expect(ful.annotationItems).toEqual([
        { id: '17875', regionId: 'r_1', pattern: '*', points: '20,10 24,10 24,16 20,16', variant: 'a', sysId: 'Ful 62-91-2|91v|1|et|D4' },
        { id: '17876', regionId: 'r_1', pattern: '[*dL]', points: '30,10 34,10 34,16 30,16' },
      ]);
    });

    it('takes the manifest and the notes of the table', () => {
      expect(ful.iiifManifestUrl).toBe('https://fuldig.example/manifest/');
      expect(ful.notationNotes).toBe('Notator A: f. 91.');
    });

    it('refuses a file of a newer schema and a file that is not one', () => {
      expect(() => convertCmTranscriptionFile({ ...backup(), schemaVersion: 3 })).toThrowError(/newer version/);
      expect(() => convertCmTranscriptionFile({})).toThrowError(/not a file from the Neume Viewer/);
    });

    it('survives a file with only tables', () => {
      const f = convertCmTranscriptionFile({ schemaVersion: 2, type: 'cm-workspace-backup', data: { personalTables: [{ name: 'A', rows: [{ pattern: '*', customId: '10' }] }] } });
      expect(f.sources.length).toBe(1);
      expect(f.sources[0].annotationRegions).toEqual([]);
    });
  });

  describe('parseAnnotationFile', () => {
    it('reads either kind of file, as text or as data', () => {
      expect(parseAnnotationFile(JSON.stringify(backup())).sources.length).toBe(2);
      expect(parseAnnotationFile({ format: EXCHANGE_FORMAT, version: 1, sources: [{ id: 'a' }] }).sources.length).toBe(1);
    });

    it('says what it can read when it gets something else, and why a file of the right kind is refused', () => {
      expect(() => parseAnnotationFile({ hello: 1 })).toThrowError(/neither an annotation file.*nor a backup/);
      expect(() => parseAnnotationFile({ format: EXCHANGE_FORMAT, version: 99, sources: [] })).toThrowError(/newer version/);
    });
  });

  describe('imported into a source', () => {
    const plan = (local: Source) => planImport(parseAnnotationFile(backup()), [local]).plans[0];

    it('matches the manuscript by its siglum and adds everything', () => {
      const p = plan(source());
      expect(p.counts).toEqual(jasmine.objectContaining({ regionsNew: 1, itemsNew: 2, equivalentsNew: 2, manifestSet: true, notesSet: true }));
      const out = applyPlan(source(), p);
      expect(out.annotationItems![0].sysId).toBe('Ful 62-91-2|91v|1|et|D4');
      expect(notationNotes(out)).toBe('Notator A: f. 91.');
      expect(out.iiifManifestUrl).toBe('https://fuldig.example/manifest/');
    });

    it('skips what it has no source for, and reports it', () => {
      const preview = planImport(parseAnnotationFile(backup()), [source()]);
      expect(preview.unmatched).toEqual(['WiSch 4_5']);
    });

    it('never replaces notes that are already written, and a second import adds nothing', () => {
      const written = source({ custom: { notationNotes: 'my own notes' } });
      const first = plan(written);
      expect(first.counts.notesSet).toBeFalse();
      expect(notationNotes(applyPlan(written, first))).toBe('my own notes');

      const once = applyPlan(source(), plan(source()));
      const again = plan(once);
      expect(again.counts).toEqual(jasmine.objectContaining({ regionsNew: 0, itemsNew: 0, equivalentsNew: 0, notesSet: false, manifestSet: false }));
    });

    it('feeds the notation documentation: the line, the folio and the ID of each sign', () => {
      const out = applyPlan(source(), plan(source()));
      const doc = buildNotationDoc(out, { standard: [], order: 'id' });   // no standard set: what the manuscript has snippets of
      expect(doc.rows.map(r => r.refId)).toEqual(['10', '10+/20-']);
      expect(doc.strips.length).toBe(1);
      expect(doc.strips[0].place.text).toBe('91v / 1');
      expect(doc.strips[0].boxes.map(b => b.label)).toEqual(['10a', '10+20-']);
    });
  });
  describe('collections of direct snippets (loose screenshots)', () => {
    const PIC = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const collection = (extra: any = {}): any => ({
      schemaVersion: 2, type: 'cm-manuscript-export', exportedAt: '2026-10-26T17:54:45.435Z', exportedManuscripts: ['Civ 41'],
      data: {
        directSnippets: [{
          id: 'dc_1', source: 'Civ 41', name: 'Fleury Playbook', notes: '', isPublished: true,
          patterns: [{ code: '*', label: 'single note', notes: '' }, { code: '[*d]', label: '', notes: '' }, { code: '*u', label: '', notes: '' }],
          snippets: [
            { id: 'ds_1', pattern: '*', image: PIC, caption: '138-1', refId: '10a', variant: '' },
            { id: 'ds_2', pattern: '*', image: PIC, caption: '138-2', refId: '10b', variant: '' },
            { id: 'ds_3', pattern: '[*d]', image: PIC, caption: '467-a-17', refId: '20', variant: '' },
            { id: 'ds_4', pattern: '*u', image: PIC, caption: 'unnumbered', refId: '10+ 20-', variant: 'c' },
            { id: 'ds_5', pattern: '*u', image: PIC, caption: '', refId: '-', variant: '' },
            { id: 'ds_6', pattern: '*u', image: 'https://example.org/x.jpg', caption: '1-1', refId: '30', variant: '' },   // not a picture to keep
            { id: 'ds_1', pattern: '*', image: PIC, caption: '1-2', refId: '99', variant: '' },                            // the same id again
          ],
          ...extra,
        }],
      },
    });
    const only = (f: any) => parseAnnotationFile(f).sources[0];

    it('is recognised, and every snippet becomes a line with its picture and one snippet over it', () => {
      const s = only(collection());
      expect(s.quellensigle).toBe('Civ 41');
      expect(s.annotationRegions!.map(r => r.id)).toEqual(['ds_1_line', 'ds_2_line', 'ds_3_line', 'ds_4_line', 'ds_5_line']);
      expect(s.annotationItems!.map(i => [i.id, i.regionId])).toEqual([
        ['ds_1', 'ds_1_line'], ['ds_2', 'ds_2_line'], ['ds_3', 'ds_3_line'], ['ds_4', 'ds_4_line'], ['ds_5', 'ds_5_line']]);
      expect(s.annotationItems![0].points).toBe('0,0 100,0 100,100 0,100');
      expect(Object.keys(s.regionImages!)).toEqual(['ds_1_line', 'ds_2_line', 'ds_3_line', 'ds_4_line', 'ds_5_line']);
      expect(s.regionImages!['ds_1_line']).toBe(PIC);
    });

    it('reads the caption as folio and line', () => {
      const r = only(collection()).annotationRegions!;
      expect([r[0].folioLabel, r[0].name]).toEqual(['138', 'Line 1']);
      expect([r[2].folioLabel, r[2].name]).toEqual(['467-a', 'Line 17']);
      expect([r[3].folioLabel, r[3].name]).toEqual([undefined, 'unnumbered']);
    });

    it('splits a Reference ID with a letter into the table row and the variant', () => {
      const s = only(collection());
      expect(s.equivalents).toEqual([
        { pattern: '*', refId: '10', notes: 'single note' },   // `10a` and `10b` both give the row 10
        { pattern: '[*d]', refId: '20' },
        { pattern: '*u', refId: '10+ 20-' },                   // not digits and one letter: kept whole
      ]);
      expect(s.annotationItems!.map(i => i.variant)).toEqual(['a', 'b', undefined, 'c', undefined]);
    });

    it('keeps the name and notes of the collection as notation notes', () => {
      expect(only(collection()).notationNotes).toBe('Fleury Playbook');
      expect(only(collection({ notes: 'Fleury, f. 138' })).notationNotes).toBe('Fleury Playbook\nFleury, f. 138');
    });

    it('adds to the source of a table in the same file instead of replacing it', () => {
      const file = backup();
      file.data.directSnippets = collection().data.directSnippets;
      file.data.directSnippets[0].source = 'Ful 62';
      const s = parseAnnotationFile(file).sources.find(x => x.quellensigle === 'Ful 62')!;
      expect(s.equivalents!.find(e => e.pattern === '*')!.refId).toBe('10');         // the table's row, not 10a
      expect(s.equivalents!.find(e => e.pattern === '[*d]')!.refId).toBe('20');
      expect(s.annotationRegions!.length).toBe(1 + 5);   // the file's line `r_1` and the five pictures
    });

    it('imports into a source with the pictures to keep, and a second import adds nothing', () => {
      const file = parseAnnotationFile(collection());
      const local = source({ quellensigle: 'Civ 41' });
      const first = planImport(file, [local]);
      expect(first.unmatched).toEqual([]);
      expect(first.plans[0].counts).toEqual(jasmine.objectContaining({ regionsNew: 5, itemsNew: 5, equivalentsNew: 3, picturesNew: 5, itemsDropped: 0 }));
      const once = applyPlan(local, first.plans[0]);
      expect(planChangesAnything(planImport(file, [once]).plans[0])).toBeFalse();
    });

    it('makes no line of a snippet without a picture', () => {
      const file = collection({ name: '' });
      file.data.directSnippets[0].snippets = [{ id: 'x', pattern: '*', image: '', caption: '1-1', refId: '10' }];
      expect(parseAnnotationFile(file).sources).toEqual([]);
    });
  });

  describe('several files at once (bulk import)', () => {
    const file = (name: string, data: any) => new File([JSON.stringify(data)], name, { type: 'application/json' });
    const exchange = (sigle: string, extra: any = {}) => ({
      format: EXCHANGE_FORMAT, version: 1, sources: [{ quellensigle: sigle, equivalents: [{ pattern: '*', refId: '10' }], annotationRegions: [], annotationItems: [], ...extra }],
    });

    it('reads every file and puts their manuscripts into one preview', async () => {
      const out = await parseAnnotationFileSet([
        file('a.json', backup()),
        file('b.json', exchange('Civ 41')),
        file('c.json', { ...backup(), data: { ...backup().data, personalTables: [], regions: {}, regionItems: {}, iiifLinks: {}, directSnippets: [{ source: 'Ven 4', snippets: [{ id: 's', pattern: '*', image: 'data:image/png;base64,AAAA', caption: '1-1', refId: '10' }] }] } }),
      ]);
      expect(out.sources.map(s => s.quellensigle)).toEqual(['Ful 62', 'WiSch 4_5', 'Civ 41', 'Ven 4']);
      expect(out.warnings).toBeUndefined();
    });

    it('names a file it cannot read and still reads the others', async () => {
      const out = await parseAnnotationFileSet([
        file('a.json', exchange('Civ 41')),
        file('broken.json', { hello: 'world' }),
        new File(['{ not json'], 'text.json'),
        new File(['x'], 'notes.txt'),
      ]);
      expect(out.sources.map(s => s.quellensigle)).toEqual(['Civ 41']);
      expect(out.warnings!.length).toBe(3);
      expect(out.warnings![0]).toContain('broken.json');
      expect(out.warnings![1]).toContain('text.json');
      expect(out.warnings![2]).toContain('not JSON');
    });

    it('joins a manuscript that is in two files instead of dropping the second', async () => {
      const out = await parseAnnotationFileSet([
        file('a.json', exchange('Civ 41', { annotationRegions: [{ id: 'r1', name: 'Line 1', points: '0,0 1,0 1,1', folio: '' }] })),
        file('b.json', exchange('Civ 41', { equivalents: [{ pattern: '*', refId: '99' }, { pattern: '*u', refId: '40' }], annotationRegions: [{ id: 'r1', name: 'x', points: 'x', folio: '' }, { id: 'r2', name: 'Line 2', points: '0,0 1,0 1,1', folio: '' }] })),
      ]);
      expect(out.sources.length).toBe(1);
      expect(out.sources[0].equivalents).toEqual([{ pattern: '*', refId: '10' }, { pattern: '*u', refId: '40' }]);   // the first file's row stays
      expect(out.sources[0].annotationRegions!.map(r => r.id)).toEqual(['r1', 'r2']);
    });

    it('still reads one file, as before', async () => {
      const out = await parseAnnotationFileSet([file('a.json', exchange('Civ 41'))]);
      expect(out.sources.map(s => s.quellensigle)).toEqual(['Civ 41']);
    });
  });
});
