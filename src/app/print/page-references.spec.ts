import { START_LINK, documentStarts, expandPageReferences } from './page-references';

describe('page references in text parts', () => {
  const starts = documentStarts([
    { ids: ['u-1', 'Pa 1235-236-11'], page: 12, index: 0 },
    { ids: ['u-2', 'Pro 12-205v-8'], page: 47, index: 1 },
    { ids: ['u-3', 'Pro 12-205v-8'], page: 50, index: 2 }, // the same dokumenten_id twice: the first start stays
  ]);

  it('replaces a token by the printed page', () => {
    const r = expandPageReferences('Cunctipotens {{page:u-1}}; Hodie {{page:Pro 12-205v-8}}', starts, false);
    expect(r.markdown).toBe('Cunctipotens 12; Hodie 47');
    expect(r.resolved).toBe(2);
    expect(r.missing).toEqual([]);
  });

  it('writes a link to the start of the document with internalLinks', () => {
    const r = expandPageReferences('| Kyrie | {{page:u-2}} |', starts, true);
    expect(r.markdown).toBe('| Kyrie | [47](#start:1) |');
    expect(START_LINK.exec('#start:1')?.[1]).toBe('1');
    expect(START_LINK.test('#start:x')).toBeFalse();
  });

  it('answers a document that is not in the volume with ? and reports it once', () => {
    const r = expandPageReferences('{{page:nope}} {{page:nope}} {{page:u-1}}', starts, false);
    expect(r.markdown).toBe('? ? 12');
    expect(r.resolved).toBe(1);
    expect(r.missing).toEqual(['nope']);
  });

  it('leaves every token unresolved while the edition is not drawn', () => {
    const r = expandPageReferences('{{page:u-1}}', undefined, true);
    expect(r.markdown).toBe('?');
    expect(r.missing).toEqual(['u-1']);
  });

  it('leaves text without tokens as it is', () => {
    const text = 'No token, but {braces} and {{other:u-1}}.';
    expect(expandPageReferences(text, starts, true).markdown).toBe(text);
  });

  it('lists the pages of several documents, each page once', () => {
    const r = expandPageReferences('{{pages:u-1,u-2,Pro 12-205v-8,u-3}}', starts, false);
    expect(r.markdown).toBe('12, 47, 50');                         // u-2 and its dokumenten_id are one page: listed once
    const l = expandPageReferences('{{pages:u-1,u-2,u-3}}', starts, true);
    expect(l.markdown).toBe('[12](#start:0), [47](#start:1), [50](#start:2)');
  });

  it('writes a range from the first to the last document', () => {
    expect(expandPageReferences('{{range:u-1,u-2}}', starts, false).markdown).toBe('12\u201347');
    expect(expandPageReferences('{{range:u-2,u-2}}', starts, false).markdown).toBe('47');
    expect(expandPageReferences('{{range:u-1,u-2}}', starts, true).markdown).toBe('[12](#start:0)\u2013[47](#start:1)');
  });

  it('marks an unknown document inside a list and reports it', () => {
    const r = expandPageReferences('{{pages:u-1,nope}} {{range:u-1,gone}}', starts, false);
    expect(r.markdown).toBe('12, ? ?');
    expect(r.missing).toEqual(['nope', 'gone']);
  });

  it('ignores ids of a document that has none', () => {
    const map = documentStarts([{ ids: [undefined, '', '  '], page: 3, index: 0 }]);
    expect(map.size).toBe(0);
  });
});
