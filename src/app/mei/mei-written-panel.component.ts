import { Component, EventEmitter, Input, Output } from '@angular/core';
import { AnnotationTarget, EFFECT_SOURCES, Effect, EffectSource, MeiMappingProfileV2, effectsOf } from '@monodi/core/mei';
import { getNoteFlagDefs } from '@monodi/core/document';

export interface WrittenGroup {
  /** `element`, `mode`, or the attribute name. */
  name: string;
  kind: Effect['kind'];
  title: string;
  rows: Effect[];
}

/** A request to open the place where an effect is defined (the host switches the tab). */
export interface OpenSourceEvent { source: EffectSource; ruleId?: string; target: AnnotationTarget; origin: string }

/**
 * The view "What is written?" of the MEI settings: for the note, the neume or the syllable, every effect of the export
 * profile on that element (element name, write mode, each attribute), in the order the export applies them, with its
 * source. An effect that a later one hides is struck through. Read-only: it changes nothing; a row opens the place
 * where its source is edited. The logic is `effectsOf` in `packages/core/src/mei/effects.ts`.
 */
@Component({
  selector: 'app-mei-written-panel',
  templateUrl: './mei-written-panel.component.html',
  standalone: false
})
export class MeiWrittenPanelComponent {
  @Input() profile!: MeiMappingProfileV2;
  @Output() openSource = new EventEmitter<OpenSourceEvent>();

  target: AnnotationTarget = 'nc';
  readonly targets: { key: AnnotationTarget; label: string }[] = [
    { key: 'nc', label: 'Note (nc)' }, { key: 'neume', label: 'Neume' }, { key: 'syllable', label: 'Syllable' }
  ];
  readonly sources = EFFECT_SOURCES;

  /** Recomputed when the profile or the target changes (the profile is edited in place by the other tabs). */
  private cache?: { key: string; groups: WrittenGroup[]; element: string; byHand: string };

  private compute() {
    const key = this.target + '|' + JSON.stringify(this.profile.entities) + JSON.stringify(this.profile.annotationRules) + JSON.stringify(this.profile.patternRules)
      + JSON.stringify(this.profile.structure) + JSON.stringify(getNoteFlagDefs());
    if (this.cache?.key === key) return this.cache;
    const view = effectsOf(this.profile, this.target, getNoteFlagDefs());
    const groups: WrittenGroup[] = [];
    const index = new Map<string, WrittenGroup>();
    for (const e of view.effects) {
      const k = `${e.kind}|${e.name}`;
      let g = index.get(k);
      if (!g) {
        g = { name: e.name, kind: e.kind, title: e.kind === 'element' ? 'Element name' : e.kind === 'mode' ? 'Written or left out' : '@' + e.name, rows: [] };
        index.set(k, g);
        groups.push(g);
      }
      g.rows.push(e);
    }
    // Element name and write mode first, then the attributes in the order of their first appearance.
    groups.sort((a, b) => rank(a) - rank(b));
    return (this.cache = { key, groups, element: view.element, byHand: view.byHandNote });
  }

  get groups(): WrittenGroup[] { return this.compute().groups; }
  get element(): string { return this.compute().element; }
  get byHandNote(): string { return this.compute().byHand; }

  sourceLabel(s: EffectSource): string { return this.sources.find(x => x.key === s)!.label; }
  sourceColour(s: EffectSource): string {
    return s === 'mapping' ? 'var(--mei-mapping)' : s === 'flag' ? 'var(--mei-flag)' : s === 'rule' ? 'var(--mei-rule)' : '#b45309';
  }

  open(e: Effect): void { this.openSource.emit({ source: e.source, ruleId: e.ruleId, target: this.target, origin: e.origin }); }
  trackRow(_: number, e: Effect): string { return e.id; }
}

function rank(g: WrittenGroup): number { return g.kind === 'element' ? 0 : g.kind === 'mode' ? 1 : 2; }
