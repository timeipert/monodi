/** A small map that shows where one place lies. It only displays: editing is done in the map and time view. */

import { AfterViewInit, Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import { FuzzyPlace, MapView, pixelsPerKm, project } from './geo';
import { shownArea } from './coast';
import { drawLand, Land, loadLand } from './map-draw';

/** At least this many kilometres around the place are shown, so that coasts tell where it is. */
const CONTEXT_KM = 300;

@Component({
  selector: 'app-place-mini-map',
  template: `
    <div class="box" #box data-testid="mini-map">
      <canvas #canvas [style.width.px]="width" [style.height.px]="height"></canvas>
      <svg [attr.width]="width" [attr.height]="height" role="img" [attr.aria-label]="'Map: ' + (place?.label ?? '')">
        @if (path) { <path class="area" [attr.d]="path" /> }
        @if (rOuter > 6) { <circle class="halo" [attr.cx]="x" [attr.cy]="y" [attr.r]="rOuter" /> }
        @if (place && place.kind !== 'area') { <circle class="dot" [class.hollow]="place.kind === 'region'" [attr.cx]="x" [attr.cy]="y" r="4" /> }
      </svg>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .box { position: relative; height: 180px; border: 1px solid var(--color-border); overflow: hidden; background: #f0f0f0; }
    canvas, svg { position: absolute; left: 0; top: 0; }
    .halo { fill: #111; fill-opacity: 0.08; stroke: #111; stroke-opacity: 0.3; }
    .area { fill: #111; fill-opacity: 0.08; stroke: #111; stroke-width: 1; stroke-linejoin: round; }
    .dot { fill: #111; stroke: #fff; stroke-width: 1.4; }
    .dot.hollow { fill: #fff; stroke: #111; }
  `],
})
export class PlaceMiniMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() place: FuzzyPlace | null = null;

  @ViewChild('box') private box?: ElementRef<HTMLElement>;
  @ViewChild('canvas') private canvas?: ElementRef<HTMLCanvasElement>;

  width = 0;
  height = 180;
  x = 0;
  y = 0;
  rOuter = 0;
  path = '';

  private land: Land = [];
  private observer?: ResizeObserver;

  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(this.box!.nativeElement);
    void loadLand().then((land) => { this.land = land; this.draw(); });
  }

  ngOnChanges(): void {
    this.draw();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  private draw(): void {
    const p = this.place;
    const c = this.canvas?.nativeElement;
    const width = this.box?.nativeElement.clientWidth ?? 0;
    if (!p || !c || !width) return;
    // after the change detection run that called ngOnChanges or created the view
    queueMicrotask(() => {
      this.width = width;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(width * dpr);
      c.height = Math.round(this.height * dpr);
      const base: MapView = { lat: p.lat, lon: p.lon, worldPx: 1000, width, height: this.height };
      const radius = Math.max(p.outerKm * 1.15, CONTEXT_KM);
      const view: MapView = { ...base, worldPx: (1000 * (this.height / 2)) / (radius * pixelsPerKm(base, p.lat)) };
      const centre = project(view, p.lat, p.lon);
      this.x = centre.x;
      this.y = centre.y;
      this.rOuter = p.kind === 'area' ? 0 : p.outerKm * pixelsPerKm(view, p.lat);
      const outline = p.polygon && p.regionId ? shownArea(p.polygon, this.land) : p.polygon;
      this.path = outline ? 'M' + outline.map((v) => { const q = project(view, v[0], v[1]); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join('L') + 'Z' : '';
      drawLand(c, view, this.land);
    });
  }
}
