import { MeiAnnotationRule, defaultMeiProfile } from '@monodi/core/mei';
import { NoteFlagDef } from '@monodi/core/document';
import { MeiLens, MeiLensHost, REVIEW_INTERVAL_MS } from './mei-lens';
import { LensSpec, ReviewPlace } from './mei-review';
import {
  emptyRootContainer, emptyFormteilContainer, emptyZeileContainer, emptySyllable, DocumentType, BaseNote, NoteType, RootContainer
} from '../types/model';

/**
 * The MEI lens without Angular: a fake host supplies the document, the clock and the editor, and records what the lens asks of them
 * (selected places, marks in the staff, undo steps).
 */
describe('MeiLens', () => {
  const VIRGA: NoteFlagDef = { key: 'V', label: 'Virga', abbrev: 'V', mei: { tilt: 's' } };
  const note = (uuid: string, extra: object = {}): any =>
    ({ uuid, base: BaseNote.G, octave: 4, noteType: NoteType.Normal, liquescent: false, focus: false, ...extra });

  /** One syllable "Glo" with the given notes in one neume. */
  function doc(notes: any[]): RootContainer {
    const root = emptyRootContainer();
    const formteil = emptyFormteilContainer(DocumentType.Level1, []);
    const zeile = emptyZeileContainer(1);
    const a = emptySyllable(1);
    a.text = 'Glo';
    a.notes = { spaced: [{ nonSpaced: [{ grouped: notes }] }] };
    zeile.children = [a];
    formteil.children = [zeile];
    root.children = [formteil];
    return root;
  }

  /** Three notes; `tilt="s"` is set by hand on the first two. */
  const handDoc = () => doc([note('n1', { meiAttrs: { tilt: 's' } }), note('n2', { meiAttrs: { tilt: 's' } }), note('n3')]);
  const TILT_S: LensSpec = { kind: 'value', target: 'nc', name: 'tilt', value: 's' };

  class FakeHost implements MeiLensHost {
    root?: RootContainer;
    tab = true;
    clock = 10_000;
    rules: MeiAnnotationRule[] = [];
    flags: NoteFlagDef[] = [VIRGA];
    selected: ReviewPlace[] = [];
    markLog: { found: string[]; current: string[] }[] = [];
    edits: string[] = [];
    said: string[] = [];
    pending: { at: number; callback: () => void }[] = [];
    cancelled = 0;
    constructor(root?: RootContainer) { this.root = root; }
    document() { return this.root; }
    siglum() { return 'X'; }
    profile() { return { ...defaultMeiProfile(), annotationRules: this.rules }; }
    flagDefs() { return this.flags; }
    tabOpen() { return this.tab; }
    now() { return this.clock; }
    later(ms: number, callback: () => void) {
      const entry = { at: this.clock + ms, callback };
      this.pending.push(entry);
      return () => { this.cancelled++; this.pending = this.pending.filter(p => p !== entry); };
    }
    select(place: ReviewPlace) { this.selected.push(place); }
    marks(found: Set<string>, current: Set<string>) { this.markLog.push({ found: [...found], current: [...current] }); }
    edit(action: string, edit: (root: RootContainer) => number, done: (n: number) => void) {
      this.edits.push(action);
      const copy: RootContainer = JSON.parse(JSON.stringify(this.root));
      const n = edit(copy);
      if (n === 0) return;
      this.root = copy;
      done(n);
    }
    say(kind: string, text: string) { this.said.push(`${kind}: ${text}`); }
    get lastMarks() { return this.markLog[this.markLog.length - 1]; }
    advance(ms: number) {
      this.clock += ms;
      const due = this.pending.filter(p => p.at <= this.clock);
      this.pending = this.pending.filter(p => !due.includes(p));
      due.forEach(p => p.callback());
    }
  }

  function setup(root: RootContainer | undefined = handDoc()) {
    const host = new FakeHost(root);
    const lens = new MeiLens(host);
    lens.refresh(true);
    return { host, lens };
  }

  describe('review', () => {
    it('builds the review once the MEI tab is open and the document is loaded', () => {
      const { lens } = setup();
      expect(lens.review).toBeDefined();
      expect(lens.review!.error).toBeUndefined();
    });

    it('builds nothing while the tab is closed or no document is loaded', () => {
      const closed = new FakeHost(handDoc());
      closed.tab = false;
      const lensClosed = new MeiLens(closed);
      lensClosed.refresh(true);
      expect(lensClosed.review).toBeUndefined();

      const empty = new MeiLens(new FakeHost(undefined));
      empty.refresh(true);
      expect(empty.review).toBeUndefined();
    });

    it('rebuilds at most every interval, and asks for one more check so that the last edit is shown', () => {
      const { host, lens } = setup();
      const first = lens.review;
      host.root = doc([note('n1', { meiAttrs: { tilt: 's' } })]);
      host.advance(100);
      lens.refresh();
      expect(lens.review).toBe(first);            // inside the interval: no rebuild
      expect(host.pending.length).toBe(1);        // but one more check is scheduled
      lens.refresh();
      expect(host.pending.length).toBe(1);        // not one per call
      host.advance(REVIEW_INTERVAL_MS);           // the scheduled check fires
      lens.refresh();
      expect(lens.review).not.toBe(first);
      expect(lens.review!.places.filter(p => p.target === 'nc').length).toBe(1);
    });

    it('does not rebuild when nothing changed', () => {
      const { host, lens } = setup();
      const first = lens.review;
      host.advance(REVIEW_INTERVAL_MS + 1);
      lens.refresh();
      expect(lens.review).toBe(first);
    });
  });

  describe('lens', () => {
    it('turns on at the first place, and choosing the same lens again turns it off', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      expect(lens.places.map(p => p.anchor)).toEqual(['n1', 'n2']);
      expect(lens.index).toBe(0);
      expect(host.selected.map(p => p.anchor)).toEqual(['n1']);
      expect(host.lastMarks).toEqual({ found: ['n1', 'n2'], current: ['n1'] });
      lens.set(TILT_S);
      expect(lens.spec).toBeUndefined();
      expect(lens.index).toBe(-1);
      expect(host.lastMarks).toEqual({ found: [], current: [] });
    });

    it('steps through the places and wraps around in both directions', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      lens.step(1);
      expect(lens.index).toBe(1);
      lens.step(1);
      expect(lens.index).toBe(0);
      lens.step(-1);
      expect(lens.index).toBe(1);
      expect(host.selected.map(p => p.anchor)).toEqual(['n1', 'n2', 'n1', 'n2']);
    });

    it('goes to a place of the list and ignores a position that does not exist', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      lens.goTo(1);
      expect(lens.index).toBe(1);
      lens.goTo(7);
      expect(lens.index).toBe(1);
      expect(host.selected.at(-1)!.anchor).toBe('n2');
    });

    it('keeps the index inside the places when the places shrink', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      lens.step(1);                                   // index 1 of 2
      host.root = doc([note('n1', { meiAttrs: { tilt: 's' } }), note('n3')]);
      lens.refresh(true);
      expect(lens.places.length).toBe(1);
      expect(lens.index).toBe(0);
      host.root = doc([note('n3')]);
      lens.refresh(true);
      expect(lens.places.length).toBe(0);
      expect(lens.index).toBe(-1);
      expect(host.lastMarks).toEqual({ found: [], current: [] });
    });

    it('shows no marks while another tab is open, and shows them again when the tab returns', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      host.tab = false;
      lens.check();
      expect(host.lastMarks).toEqual({ found: [], current: [] });
      host.tab = true;
      lens.check();
      expect(host.lastMarks.found).toEqual(['n1', 'n2']);
    });

    it('names the lens and the source of the attribute at a place', () => {
      const { lens } = setup();
      lens.set(TILT_S);
      expect(lens.label).toBe('tilt="s" on <nc>');
      expect(lens.sourceAt(lens.places[0])).toBe('hand');
    });

    it('stops the pending check and removes the marks on dispose', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      host.advance(10);
      lens.refresh();
      expect(host.pending.length).toBe(1);
      lens.dispose();
      expect(host.cancelled).toBe(1);
      expect(host.lastMarks).toEqual({ found: [], current: [] });
    });
  });

  describe('bulk edits', () => {
    it('removes hand-set values from every place as one edit and reports the count', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      expect(lens.handPlaces.length).toBe(2);
      lens.removeHandValues();
      expect(host.edits).toEqual(['Remove tilt="s"']);
      expect(host.said).toEqual(['success: 2 hand-set tilt="s" removed. Undo with Ctrl+Z.']);
      expect(lens.places.length).toBe(0);              // review was rebuilt from the edited document
      expect(lens.index).toBe(-1);
    });

    it('offers the flag that writes the same value and swaps the hand-set values for it', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      expect(lens.flag?.key).toBe('V');
      lens.replaceByFlag();
      expect(host.edits).toEqual(['Use flag V']);
      expect(host.said[0]).toContain('2 note(s) now carry the flag V (Virga)');
      expect(lens.places.every(p => p.attrs['tilt'].source === 'flag')).toBeTrue();
      expect(lens.handPlaces.length).toBe(0);
    });

    it('offers no flag for a value that no flag writes, and does nothing without hand-set places', () => {
      const { host, lens } = setup(doc([note('n1', { flags: ['V'] })]));
      lens.set(TILT_S);
      expect(lens.handPlaces.length).toBe(0);
      lens.removeHandValues();
      lens.replaceByFlag();
      expect(host.edits).toEqual([]);

      const other = setup(doc([note('n1', { meiAttrs: { type: 'mine' } })]));
      other.lens.set({ kind: 'value', target: 'nc', name: 'type', value: 'mine' });
      expect(other.lens.flag).toBeUndefined();
    });

    it('says "Nothing to change" when the edit changes nothing', () => {
      const { host, lens } = setup();
      lens.set(TILT_S);
      host.root = doc([note('n9')]);                    // the places the lens knows are gone from the document
      lens.removeHandValues();
      expect(host.said).toEqual(['info: Nothing to change.']);
    });
  });

  describe('overview', () => {
    it('hides the attributes of a source while its switch is off', () => {
      const { host, lens } = setup();
      host.rules = [{ id: 'r', name: 'rule', enabled: true, target: 'nc', match: {}, set: { label: 'x' } }];
      lens.refresh(true);
      const names = () => lens.overview.flatMap(g => g.attributes.map(a => a.name));
      expect(names()).toContain('label');
      lens.toggleSource('rule');
      expect(names()).not.toContain('label');
      expect(names()).toContain('tilt');               // the attributes set by hand stay
      lens.toggleSource('rule');
      expect(names()).toContain('label');
    });

    it('filters by the search text and recomputes after the review changed', () => {
      const { host, lens } = setup();
      lens.setQuery('tilt');
      expect(lens.overview.length).toBe(1);
      expect(lens.overview[0].label).toBe('Notes');
      lens.setQuery('no such attribute');
      expect(lens.overview).toEqual([]);
      lens.setQuery('tilt');
      expect(lens.overview[0].attributes[0].shown[0].places.length).toBe(2);
      host.root = doc([note('n1', { meiAttrs: { tilt: 's' } })]);
      lens.refresh(true);
      expect(lens.overview[0].attributes[0].shown[0].places.length).toBe(1);
    });

    it('counts the elements that lack an attribute, and builds the lens for it', () => {
      const { lens } = setup();
      lens.setQuery('tilt');
      const attr = lens.overview[0].attributes[0];
      expect(attr.without).toBe(1);                     // n3
      lens.set(lens.withoutLens(attr));
      expect(lens.places.map(p => p.anchor)).toEqual(['n3']);
      expect(lens.label).toBe('<nc> without @tilt');
    });

    it('gives the bar width of a value relative to the most frequent value', () => {
      const { lens } = setup(doc([note('n1', { meiAttrs: { tilt: 's' } }), note('n2', { meiAttrs: { tilt: 's' } }), note('n3', { meiAttrs: { tilt: 'n' } })]));
      lens.setQuery('tilt');
      const attr = lens.overview[0].attributes[0];
      const shares = Object.fromEntries(attr.shown.map(v => [v.value, lens.valueShare(attr, v)]));
      expect(shares).toEqual({ s: 100, n: 50 });
    });

    it('lists the flags of the project filtered by the search text', () => {
      const { lens } = setup(doc([note('n1', { flags: ['V'] })]));
      expect(lens.overviewFlags.map(f => f.def.key)).toEqual(['V']);
      lens.setQuery('virga');
      expect(lens.overviewFlags.map(f => f.def.key)).toEqual(['V']);
      lens.setQuery('zzz');
      expect(lens.overviewFlags).toEqual([]);
    });
  });
});
