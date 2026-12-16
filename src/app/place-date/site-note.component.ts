import { Component, Input, OnChanges } from '@angular/core';
import { describeSite, PlacedSite } from './sites';

/**
 * The box beside the mark of a place under the pointer: every place at that spot with what it is and where that is from.
 * A sibling of the map's canvas and marks, so that it lies over the dots of the sources.
 */
@Component({
  selector: 'app-site-note',
  standalone: true,
  template: `
    @if (mark) {
      <div class="box" data-testid="site-note" [style.left.px]="left" [style.top.px]="top" [style.width.px]="width">
        @for (e of entries; track $index) { <div class="title">{{ e.title }}</div><div class="source">{{ e.source }}</div> }
        @if (rest) { <div class="source">and {{ rest }} more here; zoom in</div> }
      </div>
    }
  `,
  styles: [`
    :host { position: absolute; inset: 0; pointer-events: none; z-index: 4; }
    .box { position: absolute; background: #fff; border: 1px solid #000; padding: 4px 8px; font-size: 0.75rem; line-height: 1.3; }
    .title { font-weight: 600; }
    .source { color: #666; font-size: 0.7rem; }
  `],
})
export class SiteNoteComponent implements OnChanges {
  @Input() mark: PlacedSite | null = null;
  @Input() year = 1250;
  /** Size of the map, to keep the box inside it. */
  @Input() mapWidth = 0;
  @Input() mapHeight = 0;

  entries: { title: string; source: string }[] = [];
  rest = 0;
  left = 0;
  top = 0;
  readonly width = 250;

  ngOnChanges(): void {
    if (!this.mark) return;
    const here = [this.mark.site, ...this.mark.more];
    this.entries = here.slice(0, 4).map((s) => describeSite(s, this.year));
    this.rest = here.length - this.entries.length;
    this.left = Math.max(2, Math.min(this.mapWidth - this.width - 2, this.mark.x + 10));
    // below the mark, above it in the lower half of the map (a title can take two lines)
    const height = 10 + 52 * this.entries.length;
    this.top = this.mark.y < this.mapHeight / 2 ? this.mark.y + 10 : Math.max(2, this.mark.y - height);
  }
}