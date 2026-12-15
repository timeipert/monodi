import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { MEI_PRESETS, MeiMappingProfileV2, StartRow, StartRowId, StartTarget, changedCount, startRows } from '@monodi/core/mei';
import { getNoteFlagDefs } from '@monodi/core/document';

/**
 * The start page of the MEI settings: every section as one row with its real content (element names, flags, rules …), a mark on
 * the rows that differ from the default, and a click that opens the section. Read-only apart from "Reset", which it only asks
 * for (`reset`): the host changes the profile. The rows come from `startRows` in `packages/core/src/mei/start-rows.ts`.
 */
@Component({
  selector: 'app-mei-start-panel',
  templateUrl: './mei-start-panel.component.html',
  styleUrls: ['./mei-start-panel.component.css'],
  standalone: false
})
export class MeiStartPanelComponent implements OnDestroy {
  @Input() profile!: MeiMappingProfileV2;
  /** A row was clicked: open the section it names. */
  @Output() open = new EventEmitter<StartTarget>();
  /** "Reset to default" was confirmed on a row. */
  @Output() reset = new EventEmitter<StartRowId>();
  /** A preset was chosen in the preset line: the host switches to the built-in profile of that preset. */
  @Output() presetChange = new EventEmitter<string>();
  /** "Preview a note" was clicked. */
  @Output() preview = new EventEmitter<void>();

  /** The row whose reset waits for a second click. */
  armed: StartRowId | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  readonly presets = MEI_PRESETS.map(p => ({ id: p.id, name: p.name, description: p.description }));

  onPreset(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    if (id) this.presetChange.emit(id);
  }

  /** Recomputed on every check: the profile is edited in place by the sections. The rows are cheap to build. */
  get rows(): StartRow[] { return startRows(this.profile, getNoteFlagDefs()); }
  get groups(): string[] { return [...new Set(this.rows.map(r => r.group))]; }
  rowsOf(group: string): StartRow[] { return this.rows.filter(r => r.group === group); }
  get counts(): { changed: number; ofRows: number } { return changedCount(this.rows); }
  /** What "default" means for this profile, for the header line. */
  get baseName(): string { return this.profile.presetId ? 'its preset' : 'the default'; }

  /** Two clicks reset a row: the first arms it for a few seconds. */
  resetRow(row: StartRow, event: Event): void {
    event.stopPropagation();
    if (this.armed !== row.id) {
      this.armed = row.id;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.armed = null; }, 4000);
      return;
    }
    clearTimeout(this.timer);
    this.armed = null;
    this.reset.emit(row.id);
  }

  ngOnDestroy(): void { clearTimeout(this.timer); }
  trackRow(_: number, row: StartRow): string { return row.id; }
}
