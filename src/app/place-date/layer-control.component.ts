import { Component, ElementRef, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { dataYear, FIRST_YEAR, LAST_YEAR, MAP_LAYERS } from './map-layers';
import { FIRST_SITE_YEAR, SITE_GROUPS, SiteGroup } from './sites';
import { COLOUR_CHOICES, ColourBy } from './source-colours';

let instances = 0;

/**
 * The layer button in the upper right corner of a map. Closed it is one small square; open it lists the layers of
 * church provinces and, once one is shown, a slider for how strongly it is drawn (and for a layer with years one for the year), switches for the places (with a slider
 * of their own and where they are from), a switch for the borders of today, and the choice of a category that colours
 * the manuscript dots. A press beside it or the Escape key closes it.
 */
@Component({
  selector: 'app-layer-control',
  standalone: true,
  template: `
    <button type="button" class="toggle" [class.on]="!!layer || borders || places.length > 0 || !!colourBy" (click)="open = !open" [attr.aria-expanded]="open"
      title="Layers" aria-label="Layers" data-testid="layers-button"><i class="bi bi-layers"></i></button>
    @if (open) {
      <div class="panel" data-testid="layers-panel">
        <label class="stacked"><span class="name">Colour manuscripts</span>
          <select (change)="colourByChange.emit($any($event.target).value || undefined)" data-testid="colour-by">
            <option value="" [selected]="!colourBy">black</option>
            @for (c of colourChoices; track c.id) { <option [value]="c.id" [selected]="colourBy === c.id">by {{ c.title.toLowerCase() }}</option> }
          </select>
        </label>
        <div class="head apart">Church provinces</div>
        <label><input type="radio" [name]="group" [checked]="!layer" (change)="layerChange.emit(undefined)" data-testid="layer-none" /> None</label>
        @for (l of layers; track l.id) {
          <label><input type="radio" [name]="group" [checked]="layer === l.id" (change)="layerChange.emit(l.id)" [attr.data-testid]="'layer-' + l.id" /> {{ l.title }}</label>
        }
        @if (hasYear) {
          <div class="line"><span class="name" data-testid="layer-year-text">{{ byYear && !hasData ? 'Year ' + year + ': no provinces' : 'Year ' + year }}</span></div>
          <input type="range" [min]="places.length ? firstPlaces : first" [max]="last" step="10" [value]="year" (input)="yearChange.emit(+$any($event.target).value)"
            aria-label="Year shown" title="Year shown" data-testid="layer-year" />
        }
        @if (layer) {
          <label class="line"><span class="name">Strength</span>
            <input type="range" min="15" max="100" step="5" [value]="strength" (input)="strengthChange.emit(+$any($event.target).value)"
              aria-label="Strength of the provinces" title="Strength of the provinces" data-testid="layer-strength" />
            <span class="value">{{ strength }} %</span>
          </label>
        }
        @if (failed) { <div class="failed">The layer could not be loaded.</div> }
        <div class="head apart">Places</div>
        @for (g of groups; track g.id) {
          <label><input type="checkbox" [checked]="places.includes(g.id)" (change)="toggle(g.id, $any($event.target).checked)" [attr.data-testid]="'places-' + g.id" />
            <span class="symbol">{{ g.symbol }}</span> {{ g.title }}</label>
        }
        @if (places.length) {
          <label class="line"><span class="name">Strength</span>
            <input type="range" min="15" max="100" step="5" [value]="placesStrength" (input)="placesStrengthChange.emit(+$any($event.target).value)"
              aria-label="Strength of the places" title="Strength of the places" data-testid="places-strength" />
            <span class="value">{{ placesStrength }} %</span>
          </label>
          <div class="sources" data-testid="places-sources">From Wikidata (anyone can edit it; not checked), Buringh 2021 (town sizes, estimates) and the Stanford atlas. Point at a mark to see its source.</div>
        }
        <label class="apart"><input type="checkbox" [checked]="borders" (change)="bordersChange.emit($any($event.target).checked)" data-testid="layer-borders" /> Modern borders</label>
      </div>
    }
  `,
  styles: [`
    :host { position: absolute; top: 8px; right: 8px; max-height: calc(100% - 16px); z-index: 3; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; cursor: default; user-select: none; font-size: 0.85rem; }
    .toggle { width: 30px; height: 30px; border: 1px solid #000; background: #fff; color: #000; padding: 0; cursor: pointer; }
    .toggle.on { background: #000; color: #fff; }
    .panel { display: flex; flex-direction: column; gap: 3px; padding: 8px 12px 10px; background: #fff; border: 1px solid #000; width: 230px; min-height: 0; overflow-y: auto; }
    .panel > * { flex: none; }
    .head { color: #666; }
    label { display: flex; align-items: center; gap: 6px; margin: 0; cursor: pointer; white-space: nowrap; }
    input[type=radio], input[type=checkbox] { accent-color: #000; }
    .apart { border-top: 1px solid #ddd; padding-top: 6px; margin-top: 3px; }
    select { width: 100%; border: 1px solid #000; background: #fff; font: inherit; padding: 1px 2px; }
    label.stacked { flex-direction: column; align-items: stretch; gap: 2px; }
    .line { display: flex; align-items: center; gap: 8px; }
    .name { color: #666; }
    .value { color: #666; width: 3.4em; text-align: right; font-variant-numeric: tabular-nums; }
    /* a thin line with a round black handle */
    input[type=range] { -webkit-appearance: none; appearance: none; background: transparent; flex: 1; width: 100%; min-width: 0; height: 18px; margin: 0; cursor: pointer; }
    input[type=range]::-webkit-slider-runnable-track { height: 2px; background: #c8c8c8; }
    input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -5px; border: 0; border-radius: 50%; background: #000; }
    input[type=range]::-moz-range-track { height: 2px; background: #c8c8c8; }
    input[type=range]::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: #000; }
    input[type=range]:focus-visible { outline: 1px solid #000; outline-offset: 1px; }
    .symbol { width: 0.8em; text-align: center; color: #555; }
    .sources { color: #666; font-size: 0.75rem; white-space: normal; line-height: 1.25; }
    .failed { color: var(--bs-danger, #b00020); }
  `],
})
export class LayerControlComponent {
  /** Id of the layer shown; absent for none. */
  @Input() layer: string | undefined;
  /** How strongly the layer is drawn, 15 to 100. */
  @Input() strength = 60;
  @Input() failed = false;
  @Input() borders = false;
  /** The year a layer with years stands at; it may lie outside the years of the data. */
  @Input() year = FIRST_YEAR;
  @Output() yearChange = new EventEmitter<number>();
  /** The groups of places shown. */
  @Input() places: readonly SiteGroup[] = [];
  @Output() placesChange = new EventEmitter<SiteGroup[]>();
  @Input() placesStrength = 60;
  @Output() placesStrengthChange = new EventEmitter<number>();
  @Input() colourBy: ColourBy | undefined;
  @Output() colourByChange = new EventEmitter<ColourBy | undefined>();
  @Output() bordersChange = new EventEmitter<boolean>();
  @Output() layerChange = new EventEmitter<string | undefined>();
  @Output() strengthChange = new EventEmitter<number>();

  readonly layers = MAP_LAYERS;
  readonly colourChoices = COLOUR_CHOICES;
  readonly groups = SITE_GROUPS;
  readonly firstPlaces = FIRST_SITE_YEAR;
  readonly first = FIRST_YEAR;
  readonly last = LAST_YEAR;
  readonly group = `map-layer-${++instances}`;
  open = false;

  constructor(private el: ElementRef<HTMLElement>) {}

  toggle(group: SiteGroup, on: boolean): void {
    this.placesChange.emit(SITE_GROUPS.map((g) => g.id).filter((id) => (id === group ? on : this.places.includes(id))));
  }

  /** The year matters for a layer with years and for towns and monasteries, not for the seats alone. */
  get hasYear(): boolean {
    return this.byYear || this.places.some((g) => g !== 'seats');
  }

  get byYear(): boolean {
    return !!MAP_LAYERS.find((l) => l.id === this.layer)?.byYear;
  }

  get hasData(): boolean {
    return dataYear(this.year) !== null;
  }

  /** The map under the button must not be dragged, drawn on or zoomed through it. */
  @HostListener('pointerdown', ['$event'])
  @HostListener('wheel', ['$event'])
  @HostListener('dblclick', ['$event'])
  keepFromMap(e: Event): void {
    e.stopPropagation();
  }

  @HostListener('document:pointerdown', ['$event'])
  closeBeside(e: Event): void {
    if (this.open && !this.el.nativeElement.contains(e.target as Node)) this.open = false;
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.open = false;
  }
}