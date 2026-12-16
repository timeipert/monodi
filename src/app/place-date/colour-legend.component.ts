import { Component, Input } from '@angular/core';
import { shapePath, SourceColours } from './source-colours';

/** The key to the coloured manuscript dots, in the upper left corner of a map. */
@Component({
  selector: 'app-colour-legend',
  standalone: true,
  template: `
    @if (colours) {
      <div class="box" data-testid="colour-legend">
        @for (c of colours.legend; track c.label) {
          <div class="line">
            <svg viewBox="0 0 12 12" aria-hidden="true"><path [attr.d]="shape(c.shape)" [attr.fill]="c.colour" /></svg>
            <span>{{ c.label }}</span><span class="n">{{ c.count }}</span>
          </div>
        }
        @if (note) { <div class="note">{{ note }}</div> }
      </div>
    }
  `,
  styles: [`
    :host { position: absolute; top: 8px; left: 8px; max-height: calc(100% - 60px); display: flex; z-index: 2; pointer-events: none; font-size: 0.7rem; line-height: 1.25; }
    .box { background: rgba(255, 255, 255, 0.92); border: 1px solid #000; padding: 2px 6px; max-width: 150px; min-height: 0; overflow: hidden; }
    .line { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
    .line span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; flex: 1; }
    .n { color: #666; }
    svg { flex: none; width: 9px; height: 9px; }
    .note { color: #666; font-size: 0.65rem; line-height: 1.15; margin-top: 1px; }
  `],
})
export class ColourLegendComponent {
  @Input() colours: SourceColours | undefined;
  /** How the categories were found, where that needs saying. */
  @Input() note = '';

  shape(shape: Parameters<typeof shapePath>[0]): string {
    return shapePath(shape, 6, 6, 4.5);
  }
}