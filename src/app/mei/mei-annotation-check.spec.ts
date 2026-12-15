import { MeiAnnotationRule, MeiSchemaCatalog, defaultMeiProfile } from '@monodi/core/mei';
import { checkAnnotations } from './mei-annotation-check';

describe('checkAnnotations: element name of a rule', () => {
  const catalog: MeiSchemaCatalog = {
    format: 1, id: 't', label: 'Test schema', schemaVersion: '5.0', origin: 'user', attrDefs: {},
    elements: { nc: { attrs: [], children: [] }, virga: { attrs: [], children: [] } }
  };
  const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule =>
    ({ id: 'r', name: 'R', enabled: true, target: 'nc', match: {}, set: {}, ...over });
  const check = (rules: MeiAnnotationRule[], policy?: 'strict') =>
    checkAnnotations(undefined, { ...defaultMeiProfile(), annotationRules: rules, ...(policy ? { attributePolicy: policy } : {}) }, catalog);

  it('accepts a name the schema has, and warns about one it has not (an error under strict)', () => {
    expect(check([rule({ actions: [{ kind: 'element', name: 'virga' }] })])).toEqual([]);
    const warn = check([rule({ actions: [{ kind: 'element', name: 'punctum' }] })]);
    expect(warn.length).toBe(1);
    expect(warn[0].level).toBe('warning');
    expect(warn[0].message).toContain('"punctum" is not an element of the schema "Test schema"');
    expect(check([rule({ actions: [{ kind: 'element', name: 'punctum' }] })], 'strict')[0].level).toBe('error');
  });

  it('does not check a name that a template fills in at export, and reports an action that cannot run', () => {
    expect(check([rule({ actions: [{ kind: 'element', name: 'x{note.type}' }] })])).toEqual([]);
    const bad = check([rule({ actions: [{ kind: 'element', name: 'a:b' }] })]);
    expect(bad.length).toBe(1);
    expect(bad[0].level).toBe('error');
    expect(bad[0].message).toContain('not an element name');
  });
});
