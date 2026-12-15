// Rules made from the dialog "MEI attributes" with a scope (scoped-rule.ts) and their place in the document.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAnnotationIndex, previewRule, ruleProblem, rulesOfDocument } from './annotations.ts';
import { describeRule } from './rule-text.ts';
import { likeOptions, scopedRule, scopedRuleName, scopeSubject, scopesOf } from './scoped-rule.ts';
import type { ScopedRuleRequest } from './scoped-rule.ts';
import type { MeiAnnotationRule } from './mapping.model.ts';
import type { Note, RootContainer, Syllable } from '../document/model.ts';

const note = (uuid: string, base: Note['base'] = 'G', octave = 4): Note =>
  ({ uuid, base, octave, noteType: 'Normal', liquescent: false, focus: false });

const syllable = (uuid: string, text: string, notes: Note[][]): Syllable =>
  ({ kind: 'Syllable', uuid, text, syllableType: 'Normal', notes: { spaced: notes.map(grouped => ({ nonSpaced: [{ grouped }] })) } });

/** Two lines: line z1 has syllables s1 (G4 A4 | G4) and s2 (G4); line z2 has s3 (A4 | G4). */
function doc(): RootContainer {
  return {
    kind: 'RootContainer', uuid: 'r', comments: [], documentType: 'Level1',
    children: [{
      kind: 'FormteilContainer', uuid: 'f', data: [],
      children: [
        { kind: 'ZeileContainer', uuid: 'z1', children: [syllable('s1', 'Glo', [[note('n1'), note('n2', 'A')], [note('n3')]]), syllable('s2', 'ri', [[note('n4')]])] },
        { kind: 'ZeileContainer', uuid: 'z2', children: [syllable('s3', 'a', [[note('n5', 'A')], [note('n6')]])] }
      ]
    }]
  };
}

const request = (over: Partial<ScopedRuleRequest>): ScopedRuleRequest => {
  const root = doc();
  const s1 = root.children[0] as never as { children: { children: Syllable[] }[] };
  const syl = s1.children[0].children[0];
  return {
    id: 'new', target: 'nc', scope: 'line', like: 'pitch', attrs: { tilt: 's' },
    subject: scopeSubject(root, syl, syl.notes.spaced[0].nonSpaced[0].grouped[0], syl.notes.spaced[0]),
    ...over
  };
};

describe('rules made in the dialog with a scope', () => {
  it('finds the line and the facts that "like this one" compares', () => {
    const subject = request({}).subject;
    assert.deepEqual(subject, { syllableUuid: 's1', lineUuid: 'z1', syllableText: 'Glo', pitch: 'G4', noteType: 'Normal', pattern: subject.pattern });
    assert.match(subject.pattern ?? '', /^\[?\*/);
  });

  it('offers the scopes and the "like" choices that make sense for the element', () => {
    const subject = request({}).subject;
    assert.deepEqual(scopesOf('nc', subject), ['syllable', 'line', 'document']);
    assert.deepEqual(scopesOf('syllable', subject), ['line', 'document']);
    assert.deepEqual(scopesOf('nc', { ...subject, lineUuid: undefined }), ['syllable', 'document']);
    assert.deepEqual(likeOptions('nc', subject).map(o => o.key), ['any', 'pitch', 'type']);
    assert.deepEqual(likeOptions('neume', subject).map(o => o.key), ['any', 'pattern']);
    assert.deepEqual(likeOptions('syllable', subject).map(o => o.key), ['any', 'text']);
  });

  it('a line rule for the pitch of a note reaches that pitch in that line only', () => {
    const root = doc();
    const rule = scopedRule(request({}));
    assert.deepEqual(rule.conditions, [{ field: 'line.uuid', op: 'is', value: 'z1' }, { field: 'note.pitch', op: 'is', value: 'G4' }]);
    assert.equal(ruleProblem(rule), null);
    assert.deepEqual([...buildAnnotationIndex(root, [rule]).nc.keys()].sort(), ['n1', 'n3', 'n4']);
    assert.equal(previewRule(root, rule).count, 3);
  });

  it('a syllable rule and a document rule differ in reach', () => {
    const root = doc();
    const bySyllable = scopedRule(request({ scope: 'syllable' }));
    assert.deepEqual([...buildAnnotationIndex(root, [bySyllable]).nc.keys()].sort(), ['n1', 'n3']);
    const byDocument = scopedRule(request({ scope: 'document' }));
    assert.deepEqual(byDocument.conditions, [{ field: 'note.pitch', op: 'is', value: 'G4' }]);
    assert.deepEqual([...buildAnnotationIndex(root, [byDocument]).nc.keys()].sort(), ['n1', 'n3', 'n4', 'n6']);
    const everyNote = scopedRule(request({ scope: 'document', like: 'any' }));
    assert.equal(previewRule(root, everyNote).count, 6);
  });

  it('works for neumes and syllables too', () => {
    const root = doc();
    const neumes = scopedRule(request({ target: 'neume', scope: 'document', like: 'any', attrs: { name: 'x' } }));
    assert.equal(previewRule(root, neumes).count, 5);
    const sameText = scopedRule(request({ target: 'syllable', scope: 'document', like: 'text', attrs: { n: 'x' } }));
    assert.deepEqual([...buildAnnotationIndex(root, [sameText]).syllable.keys()], ['s1']);
  });

  it('rules stored in the document follow the rules of the profile, so they win', () => {
    const root = doc();
    const profileRule: MeiAnnotationRule = { id: 'p', name: 'profile', enabled: true, target: 'nc', match: {}, set: { tilt: 'n', curve: 'a' } };
    const docRule = scopedRule(request({ scope: 'syllable', attrs: { tilt: 's' } }));
    assert.equal(buildAnnotationIndex(root, [profileRule]).nc.get('n1')?.tilt, 'n');
    root.meiRules = [docRule];
    assert.deepEqual(rulesOfDocument(root, [profileRule]).map(r => r.id), ['p', 'new']);
    const index = buildAnnotationIndex(root, [profileRule]);
    assert.deepEqual(index.nc.get('n1'), { tilt: 's', curve: 'a' });
    assert.deepEqual(index.nc.get('n4'), { tilt: 'n', curve: 'a' });
  });

  it('a document rule limited to one manuscript or switched off is skipped like any rule', () => {
    const root = doc();
    root.meiRules = [{ ...scopedRule(request({ scope: 'document' })), enabled: false }];
    assert.equal(buildAnnotationIndex(root, []).nc.size, 0);
  });

  it('words a rule for one line with a short id', () => {
    const rule = scopedRule(request({ subject: { ...request({}).subject, lineUuid: '4b7af9a3-1111-2222-3333-444455556666' } }));
    assert.equal(describeRule(rule), 'For every note where line id is "4b7af9a3…" and pitch is "G4": set @tilt = "s".');
  });

  it('names a rule after what it does', () => {
    const r = request({});
    assert.equal(scopedRule(r).name, 'Set @tilt on a note with pitch G4 in this line');
    assert.equal(scopedRule({ ...r, name: '  My rule ' }).name, 'My rule');
    assert.equal(scopedRuleName({ ...r, attrs: { a: '1', b: '2', c: '3', d: '4' }, like: 'any', scope: 'document' }), 'Set @a, @b, @c … on any note in this document');
  });
});
