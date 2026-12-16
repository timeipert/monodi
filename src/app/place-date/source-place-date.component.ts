/**
 * The block "Read from place and date" of the metadata panel of a source (`source/source.component.html`).
 *
 * What is it for? Place and date of origin are typed as free text. This block shows at once how Monodi reads the
 * text (the same reading as in the list, the filters and the map), with a small map, and lets that reading be
 * stored as structured fields of the source (which the exports can carry). The free text is never changed.
 */

import { Component, DoCheck, EventEmitter, Input, Output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Source } from '../api.service';
import { describeDate } from './date-parse';
import { describePlace } from './place-parse';
import { buildRows, datePatch, FIELDS, LabRow, placePatch } from './lab-data';
import { PlaceMiniMapComponent } from './place-mini-map.component';

@Component({
  selector: 'app-source-place-date',
  imports: [RouterLink, PlaceMiniMapComponent],
  template: `
    @if (row && (row.placeText || row.dateText || row.place || row.date)) {
      <div class="spd" data-testid="source-place-date">
        <div class="lines">
          <div class="head">Read from place and date</div>
          <div class="line">
            <span class="key">Place</span>
            @if (row.place) {
              <span data-testid="spd-place">{{ describePlace(row.place) }}</span>
              @if (row.placeOrigin === 'stored') {
                <span class="note">stored</span>
                @if (row.placeChanged && row.placeParse) {
                  <span class="note">the text reads {{ describePlace(row.placeParse.place) }}</span>
                  <button type="button" class="btn btn-link btn-sm" (click)="storePlace()">Update</button>
                }
                <button type="button" class="btn btn-link btn-sm" (click)="removePlace()">Remove</button>
              } @else {
                <button type="button" class="btn btn-outline-secondary btn-sm" (click)="storePlace()" data-testid="spd-store-place">Store</button>
              }
            } @else {
              <span class="note">{{ row.placeText ? 'not recognised' : 'no place entered' }}</span>
            }
          </div>
          <div class="line">
            <span class="key">Date</span>
            @if (row.date) {
              <span data-testid="spd-date">{{ describeDate(row.date) }}</span>
              @if (row.dateOrigin === 'stored') {
                <span class="note">stored</span>
                @if (row.dateChanged && row.dateParse) {
                  <span class="note">the text reads {{ describeDate(row.dateParse) }}</span>
                  <button type="button" class="btn btn-link btn-sm" (click)="storeDate()">Update</button>
                }
                <button type="button" class="btn btn-link btn-sm" (click)="removeDate()">Remove</button>
              } @else {
                <button type="button" class="btn btn-outline-secondary btn-sm" (click)="storeDate()" data-testid="spd-store-date">Store</button>
              }
            } @else {
              <span class="note">{{ row.dateText ? 'not recognised' : 'no date entered' }}</span>
            }
          </div>
          @if (source.id) {
            <a class="map-link" routerLink="/sources" [queryParams]="{ view: 'lab', source: source.id }" data-testid="spd-map-link">Correct on the map</a>
          }
        </div>
        @if (row.place) {
          <app-place-mini-map class="map" [place]="row.place"></app-place-mini-map>
        }
      </div>
    }
  `,
  styles: [`
    :host { --radius-sm: 0; --radius-md: 0; --radius-lg: 0; --bs-border-radius: 0; --bs-border-radius-sm: 0; }
    .spd { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
    .lines { flex: 1 1 260px; font-size: 0.85rem; }
    .head { font-size: 0.75rem; color: var(--color-text-muted); margin-bottom: 4px; }
    .line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 4px; min-height: 28px; }
    .key { width: 40px; color: var(--color-text-muted); }
    .note { color: var(--color-text-muted); }
    .btn-link { padding: 0 2px; }
    .map { flex: 1 1 240px; max-width: 420px; }
  `],
})
export class SourcePlaceDateComponent implements DoCheck {
  @Input({ required: true }) source!: Source;
  /** A structured value was stored or removed: the page saves the source. */
  @Output() changed = new EventEmitter<void>();

  row: LabRow | null = null;
  readonly describePlace = describePlace;
  readonly describeDate = describeDate;
  private seen = '';

  /** The page edits the source object in place, so the reading follows the values, not the object. */
  ngDoCheck(): void {
    const s = this.source;
    const key = JSON.stringify([s.id, s.herkunftsort, s.herkunftsregion, s.datierung, Object.values(FIELDS).map((f) => s.custom?.[f] ?? '')]);
    if (key === this.seen) return;
    this.seen = key;
    this.row = buildRows([s])[0];
  }

  storePlace(): void {
    this.apply(placePatch(this.row?.placeParse?.place ?? null, 'parser'));
  }

  removePlace(): void {
    this.apply(placePatch(null, 'hand'));
  }

  storeDate(): void {
    this.apply(datePatch(this.row?.dateParse ?? null, 'parser'));
  }

  removeDate(): void {
    this.apply(datePatch(null, 'hand'));
  }

  private apply(patch: Record<string, string>): void {
    const custom = (this.source.custom ??= {});
    for (const [key, value] of Object.entries(patch)) {
      const field = key.replace(/^custom\./, '');
      if (value) custom[field] = value;
      else delete custom[field];
    }
    this.changed.emit();
  }
}
