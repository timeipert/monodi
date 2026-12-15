import { defaultMeiProfile, MeiMappingProfileV2, StartRowId, StartTarget } from '@monodi/core/mei';
import { MeiStartPanelComponent } from './mei-start-panel.component';

/** The start page of the MEI settings, without a browser view: rows, counts and the two-click reset. */
describe('MeiStartPanelComponent', () => {
  function panel(change: (p: MeiMappingProfileV2) => void = () => undefined): MeiStartPanelComponent {
    const c = new MeiStartPanelComponent();
    c.profile = defaultMeiProfile();
    change(c.profile);
    return c;
  }

  it('lists the sections in three groups and counts the rows that differ from the default', () => {
    const c = panel();
    expect(c.groups).toEqual(['File structure', 'Extra MEI on notes', 'Checks']);
    expect(c.rowsOf('Checks').map(r => r.id)).toEqual(['schema']);
    expect(c.counts).toEqual({ changed: 0, ofRows: 5 });
    expect(c.baseName).toBe('the default');
    c.profile.headerLevel = 2;
    expect(c.counts).toEqual({ changed: 1, ofRows: 5 });
  });

  it('names the preset as the baseline of a built-in profile', () => {
    expect(panel(p => { p.presetId = 'neumes-staves'; }).baseName).toBe('its preset');
  });

  it('opens the section of a row with the target of that row', () => {
    const c = panel();
    const targets: StartTarget[] = [];
    c.open.subscribe(t => targets.push(t));
    c.open.emit(c.rows.find(r => r.id === 'elements')!.opens);
    expect(targets).toEqual([{ section: 'elements', entity: 'note' }]);
  });

  describe('reset', () => {
    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('needs a second click, and the first click is forgotten after a few seconds', () => {
      const c = panel(p => { p.headerLevel = 3; });
      const ids: StartRowId[] = [];
      c.reset.subscribe(id => ids.push(id));
      const row = c.rows.find(r => r.id === 'header')!;
      const click = new Event('click');
      c.resetRow(row, click);
      expect(c.armed).toBe('header');
      expect(ids).toEqual([]);
      jasmine.clock().tick(4100);
      expect(c.armed).toBeNull();
      c.resetRow(row, click);
      c.resetRow(row, click);
      expect(ids).toEqual(['header']);
      expect(c.armed).toBeNull();
    });

    it('arming one row does not confirm another', () => {
      const c = panel(p => { p.headerLevel = 3; p.staff = { lines: 4, clefShape: 'C', clefLine: 3 }; });
      const ids: StartRowId[] = [];
      c.reset.subscribe(id => ids.push(id));
      c.resetRow(c.rows.find(r => r.id === 'header')!, new Event('click'));
      c.resetRow(c.rows.find(r => r.id === 'structure')!, new Event('click'));
      expect(ids).toEqual([]);
      expect(c.armed).toBe('structure');
    });
  });
});
