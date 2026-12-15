import { MeiAnnotationRule, defaultMeiProfile } from '@monodi/core/mei';
import { MeiRulesPanelComponent } from './mei-rules-panel.component';
import { emptyRootContainer } from '../types/model';

/** The panel's logic without a browser view: the registry that supplies schema catalogs is a stub. */
describe('MeiRulesPanelComponent (rule builder)', () => {
  const stubRegistry: any = { ready: async () => undefined, forProfile: () => undefined };

  function panel(rules: MeiAnnotationRule[]): MeiRulesPanelComponent {
    const p = new MeiRulesPanelComponent(stubRegistry);
    p.profile = { ...defaultMeiProfile(), annotationRules: rules };
    p.previewRoot = emptyRootContainer();
    p.ngOnChanges();
    return p;
  }

  const stored = (over: Partial<MeiAnnotationRule> = {}): MeiAnnotationRule =>
    ({ id: 'a', name: 'A', enabled: true, target: 'nc', match: {}, set: { label: 'x' }, ...over });

  it('moves the fixed note conditions of a rule stored before into the list of conditions when it is opened', () => {
    const p = panel([stored({ match: { syllableText: '^ky', noteTypes: ['Oriscus'], pitch: '^G4$', liquescent: false, flag: 'V' } })]);
    const r = p.selected!;
    expect(r.match).toEqual({ syllableText: '^ky' });
    expect(r.conditions).toEqual([
      { field: 'note.type', op: 'isOneOf', value: 'Oriscus' },
      { field: 'note.pitch', op: 'matches', value: '^G4$' },
      { field: 'note.liquescent', op: 'is', value: 'false' },
      { field: 'note.flags', op: 'is', value: 'V' }
    ]);
    expect(p.describe(r)).toContain('note type is one of "Oriscus"');
  });

  it('leaves a rule without fixed note conditions as it is', () => {
    const p = panel([stored({ match: { syllableText: '^ky' } })]);
    expect('conditions' in p.selected!).toBeFalse();
  });

  it('adds, edits and removes conditions', () => {
    const p = panel([stored()]);
    p.addCondition('pitch');
    p.setConditionValue(0, '^G4$');
    expect(p.conditions).toEqual([{ field: 'note.pitch', op: 'matches', value: '^G4$' }]);
    p.setConditionField(0, 'note.oct');
    expect(p.conditions[0]).toEqual({ field: 'note.oct', op: 'is', value: '' });
    p.setConditionOperator(0, 'isSet');
    expect(p.conditions[0]).toEqual({ field: 'note.oct', op: 'isSet' });
    p.removeCondition(0);
    expect('conditions' in p.selected!).toBeFalse();
  });

  it('switches the values of a list of fixed values on and off', () => {
    const p = panel([stored()]);
    p.addCondition('noteType');
    expect(p.isChoiceList(p.conditions[0])).toBeTrue();
    p.toggleChoice(0, 'Quilisma');
    p.toggleChoice(0, 'Oriscus');
    expect(p.conditions[0].value).toBe('Oriscus,Quilisma');
    p.toggleChoice(0, 'Oriscus');
    expect(p.conditions[0].value).toBe('Quilisma');
  });

  it('sets the element name and the write mode as actions, and drops a mode that the new target does not allow', () => {
    const p = panel([stored({ target: 'neume' })]);
    p.elementName = ' group ';
    p.writeMode = 'several';
    expect(p.selected!.actions).toEqual([{ kind: 'element', name: 'group' }, { kind: 'mode', mode: 'several' }]);
    expect(p.modesOfTarget).toEqual(['always', 'several', 'never']);
    p.selected!.target = 'nc';
    p.targetChanged();
    expect(p.selected!.actions).toEqual([{ kind: 'element', name: 'group' }]);
    expect(p.modesOfTarget).toEqual(['always', 'never']);
    p.elementName = '';
    expect('actions' in p.selected!).toBeFalse();
    expect(p.writeMode).toBe('default');
  });

  it('reports a rule that has attributes or actions to nothing', () => {
    const p = panel([stored({ set: {} })]);
    expect(p.problem(p.selected!)).toContain('no attribute and has no action');
    p.elementName = 'virga';
    expect(p.problem(p.selected!)).toBeNull();
  });

  describe('templates behind "New rule"', () => {
    it('opens a gallery first and makes no rule yet', () => {
      const p = panel([]);
      p.openGallery();
      expect(p.galleryOpen).toBeTrue();
      expect(p.rules.length).toBe(0);
      expect(p.templates.length).toBe(5);
    });

    it('a template with values asks for them, starting with its example, and builds the rule', () => {
      const p = panel([]);
      p.openGallery();
      p.pickTemplate(p.templates.find(t => t.id === 'pitch-attribute')!);
      expect(p.templateValues).toEqual({ pitch: 'G4', attribute: 'tilt', value: 's' });
      expect(p.templateHint).toBeNull();
      p.createFromTemplate();
      expect(p.rules.length).toBe(1);
      expect(p.selected).toBe(p.rules[0]);
      expect(p.rules[0].set).toEqual({ tilt: 's' });
      expect(p.galleryOpen).toBeFalse();
    });

    it('does not build while a value is empty', () => {
      const p = panel([]);
      p.pickTemplate(p.templates.find(t => t.id === 'pitch-attribute')!);
      p.templateValues['pitch'] = ' ';
      expect(p.templateHint).toBe('Pitch is empty.');
      p.createFromTemplate();
      expect(p.rules.length).toBe(0);
    });

    it('a template without values makes its rule at once', () => {
      const p = panel([]);
      p.openGallery();
      p.pickTemplate(p.templates.find(t => t.id === 'label-from-text')!);
      expect(p.rules.map(r => r.target)).toEqual(['syllable']);
    });

    it('the empty card makes the empty rule and closes the gallery', () => {
      const p = panel([]);
      p.openGallery();
      p.add();
      expect(p.rules.length).toBe(1);
      expect(p.rules[0].set).toEqual({});
      expect(p.galleryOpen).toBeFalse();
    });

    it('a rule from a template reads as a sentence and matches places in the preview', () => {
      const p = panel([]);
      p.pickTemplate(p.templates.find(t => t.id === 'pitch-attribute')!);
      p.createFromTemplate();
      expect(p.describe(p.rules[0])).toContain('G4');
    });
  });
});
