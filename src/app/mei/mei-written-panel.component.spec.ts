import { MeiAnnotationRule, defaultMeiProfile } from '@monodi/core/mei';
import { MeiWrittenPanelComponent, OpenSourceEvent } from './mei-written-panel.component';

/** The panel's logic without a browser view. */
describe('MeiWrittenPanelComponent ("What is written?")', () => {
  const rule = (over: Partial<MeiAnnotationRule>): MeiAnnotationRule =>
    ({ id: 'r', name: 'rule', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over });

  function panel(rules: MeiAnnotationRule[]): MeiWrittenPanelComponent {
    const p = new MeiWrittenPanelComponent();
    p.profile = { ...defaultMeiProfile(), annotationRules: rules };
    return p;
  }

  it('groups the effects: element name first, then the write mode, then the attributes', () => {
    const p = panel([rule({ set: { tilt: 's' }, actions: [{ kind: 'element', name: 'punctum' }] })]);
    const names = p.groups.map(g => g.title);
    expect(names.slice(0, 2)).toEqual(['Element name', 'Written or left out']);
    expect(names).toContain('@tilt');
    expect(p.element).toBe('nc');
  });

  it('shows a rule on the element it targets only, and follows the profile when it is edited in place', () => {
    const p = panel([rule({ target: 'neume', set: { name: 'x' } })]);
    expect(p.groups.some(g => g.title === '@name')).toBeFalse();
    p.target = 'neume';
    expect(p.groups.some(g => g.title === '@name')).toBeTrue();
    p.profile.annotationRules![0].set = { name2: 'y' };
    expect(p.groups.some(g => g.title === '@name2')).toBeTrue();
    expect(p.groups.some(g => g.title === '@name')).toBeFalse();
  });

  it('marks a row that a later unconditional rule hides', () => {
    const p = panel([rule({ id: 'a', name: 'A', set: { tilt: 's' } }), rule({ id: 'b', name: 'B', set: { tilt: 'n' } })]);
    const tilt = p.groups.find(g => g.title === '@tilt')!;
    expect(tilt.rows.map(r => r.origin).filter(o => o.startsWith('Rule'))).toEqual(['Rule "A"', 'Rule "B"']);
    expect(tilt.rows.find(r => r.origin === 'Rule "A"')!.overridden).toEqual({ by: 'Rule "B"', completely: true });
  });

  it('asks the host to open the place where a row is defined', () => {
    const p = panel([rule({ id: 'a', name: 'A', set: { tilt: 's' } })]);
    const events: OpenSourceEvent[] = [];
    p.openSource.subscribe(e => events.push(e));
    p.open(p.groups.find(g => g.title === '@tilt')!.rows.find(r => r.source === 'rule')!);
    expect(events).toEqual([{ source: 'rule', ruleId: 'a', target: 'nc', origin: 'Rule "A"' }]);
  });
});
