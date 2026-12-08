import { paratextRole, paratextSpacing } from './paratext-spacing';

describe('paratext spacing', () => {
  it('feast, celebration and genre label head what follows', () => {
    expect(paratextRole('Festtag', false)).toBe('heading');
    expect(paratextRole('Feier', false)).toBe('heading');
    expect(paratextRole('Gesang', false)).toBe('heading');
  });
  it('a section label belongs to the next line, a retro paratext to the line before', () => {
    expect(paratextRole('Formteil', false)).toBe('forward');
    expect(paratextRole('Formteil', true)).toBe('backward');
    expect(paratextRole('Gesang', true)).toBe('backward');
  });
  it('a stage direction stands on its own', () => {
    expect(paratextRole('Aufführung', false)).toBe('neutral');
    expect(paratextRole(undefined, false)).toBe('neutral');
  });
  it('the distances are subtle and ordered as the roles say', () => {
    const h = paratextSpacing('Festtag', false, 6.5);
    const f = paratextSpacing('Formteil', false, 6.5);
    const b = paratextSpacing('Formteil', true, 6.5);
    const n = paratextSpacing('Aufführung', false, 6.5);
    expect(f.after).toBeLessThan(0);                    // less room below a label of the next line
    expect(f.before).toBeGreaterThan(h.before - 1);     // and more above it
    expect(h.after).toBeGreaterThan(0);
    expect(b.before).toBe(0);
    expect(n.before).toBeGreaterThan(0);
    expect(n.after).toBeGreaterThan(0);
    for (const s of [h, f, b, n]) { expect(Math.abs(s.before)).toBeLessThan(6); expect(Math.abs(s.after)).toBeLessThan(6); }
  });
});
