import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, HostListener, NgZone, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { WikidataPlace, keepWikidata, searchWikidataPlaces, wikidataQuery } from './wikidata';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import * as localforage from 'localforage';

import { APIService, Source } from '../api.service';
import { StatusLineService } from '../status-line.service';
import { User, UserService } from '../user.service';
import { MetadataPatch } from '../metadata-patch';
import { DateCertainty, FuzzyDate, PART_LABELS, describeDate, manualDate, parseDate, partYears, toEdtf, toTei } from './date-parse';
import { GAZETTEER, norm } from './gazetteer';
import { FuzzyPlace, LatLon, MapView, PlaceCertainty, areaFromRing, circlePolygon, distanceKm, fitView, parseCoordinates, pixelsPerKm, project, unproject } from './geo';
import { LabFilter, LabRow, NO_FILTER, buildRows, datePatch, filterActive, hasProposal, histogram, matchRow, placePatch, yearRange } from './lab-data';
import { shownArea } from './coast';
import { drawLand, DrawnPlaces, Land, loadLand } from './map-draw';
import { DEFAULT_PLACES_STRENGTH, loadSites, PlacedSite, siteAt, SiteGroup, sitesFor, usedSeats } from './sites';
import { DEFAULT_STRENGTH, DEFAULT_YEAR, DrawnLayer, MAP_LAYERS, dataYear, loadMapLayer, outlineAt } from './map-layers';
import { middleYear } from './signs/signs-data';
import { LayerControlComponent } from './layer-control.component';
import { ColourLegendComponent } from './colour-legend.component';
import { SiteNoteComponent } from './site-note.component';
import { colourByCentury, colourByValue, ColourBy, DotShape, shapePath, SourceColours } from './source-colours';
import { describePlace, parsePlace } from './place-parse';
import { SignsViewComponent } from './signs/signs-view.component';
import { ATLAS_PACKS, AtlasPack, RegionDef, expandPackAliases, libraryFromGeoJson, libraryToGeoJson, regionId, removeRegion, upsertRegion } from './region-library';
import { downloadBlob } from '../download';
import { LabLayout, clampSize, loadLayout, saveLayout } from './lab-layout';
import { SizeHandleComponent } from './size-handle.component';

/** Tools of the map. `pan` moves the map; the others draw. */
export type MapTool = 'pan' | 'filter' | 'point' | 'region' | 'area';

/** Browser storage key of the region library. */
const LIBRARY_KEY = 'monodi_place_regions';
/** Browser storage key of the ids of the atlas packs that are switched on. */
const PACKS_KEY = 'monodi_place_region_packs';

interface Pending {
  /** `undefined`: untouched. `null`: clear. */
  place?: FuzzyPlace | null;
  placeBy?: 'parser' | 'hand';
  date?: FuzzyDate | null;
  dateBy?: 'parser' | 'hand';
}

/** What the map draws for one source. */
interface Mark {
  /** Colour and outline of the dot when the manuscripts are coloured by a category. */
  colour?: string;
  shaped?: string;
  id: string;
  sigle: string;
  x: number;
  y: number;
  /** Pixel radii; at least a few pixels so that a point is visible when the map shows all of Europe. */
  rOuter: number;
  rCore: number;
  coreFrac: number;
  kind: 'point' | 'region' | 'area';
  /** SVG path of an area's outline. */
  path?: string;
  /** Radius of the dot and width of its white edge, in pixels: smaller when the map is zoomed out. */
  dotR: number;
  dotEdge: number;
  state: 'core' | 'outer' | 'none';
  selected: boolean;
  /** Opacity at the centre of the soft fill: the larger the circle, the fainter, so that the map stays readable. */
  peak: number;
  /** Marks at the very same spot share one fill; without this, ten sources of "Italy" would paint it solid. */
  halo: boolean;
  certainty: PlaceCertainty;
  title: string;
}

interface TimeBar { x: number; w: number; h: number; y: number }
interface TimeRow { colour?: string; id: string; sigle: string; y: number; coreX: number; coreW: number; outerX: number; outerW: number; openLeft: boolean; openRight: boolean; state: 'core' | 'outer' | 'none'; selected: boolean; certainty: DateCertainty }

type TimeDrag = 'coreFrom' | 'coreTo' | 'earliest' | 'latest';
type MapDrag = 'centre' | 'core' | 'outer' | 'vertex';

const HIST_H = 54;
const ROW_H = 7;
const AXIS_H = 20;
const TL_PAD = 14;

/**
 * Experimental view of the sources on a map and a time axis, with filters drawn on both, and an editor that sets the
 * place of a source on the map (an exact point, or a region with a soft edge) and its date on the time axis, in the
 * standard forms of the metadata (Geo URI for places, EDTF and TEI for dates). Free-text places and dates are read
 * automatically (`place-parse.ts`, `date-parse.ts`); the reading is shown and written only when accepted.
 * Explanation: `documentation/PLACE-DATE-LAB.md`.
 */
@Component({
  selector: 'app-place-date-lab',
  templateUrl: './place-date-lab.component.html',
  styleUrls: ['./place-date-lab.component.css'],
  imports: [FormsModule, DecimalPipe, SignsViewComponent, SizeHandleComponent, LayerControlComponent, ColourLegendComponent, SiteNoteComponent],
})
export class PlaceDateLabComponent implements OnInit, AfterViewInit, OnDestroy {
  /** The stored data changed (a save): the page around reloads its list. */
  @Output() changed = new EventEmitter<void>();

  @ViewChild('mapBox') private mapBox?: ElementRef<HTMLElement>;
  @ViewChild('landCanvas') private canvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('tlBox') private tlBox?: ElementRef<HTMLElement>;

  readonly Math = Math;
  loading = true;
  loadError = '';
  saveBusy = false;

  private user: User | null = null;
  private sources: Source[] = [];
  private baseRows: LabRow[] = [];
  pending = new Map<string, Pending>();
  /** The rows as the map and the time axis show them: stored or parsed values with the pending edits on top. */
  rows: LabRow[] = [];
  matches = new Map<string, 'core' | 'outer' | 'none'>();

  /** The sizes set by hand, remembered in the browser. */
  layout: LabLayout = loadLayout();
  /** The layer on the maps, once its file is read. */
  drawnLayer: DrawnLayer | undefined;
  /** The outline of the layer under the pointer, -1 for none. */
  private hovered = -1;
  drawnPlaces: DrawnPlaces | undefined;
  private siteMarks: PlacedSite[] = [];
  colours: SourceColours | undefined;
  colourNote = '';
  private colourSignature = '';
  hoveredSite: PlacedSite | null = null;
  private followed: number | null = null;
  private followedBy = '';
  private wantedLayer = '';
  layerError = false;
  /** The size of an area when its handle was taken. */
  private sizeFrom = 0;
  /** What the view shows: where and when the sources are, or the signs of their notation documentations. */
  show: 'places' | 'signs' = 'places';
  /** The sources as the signs view takes them, and the rows that pass the filters. */
  signSources: Source[] = [];
  filteredRows: LabRow[] = [];
  selectedId = '';
  tool: MapTool = 'pan';
  /** Blur of a region drawn on the map: the soft edge is this share of the core radius. */
  drawBlur = 0.6;
  filter: LabFilter = { ...NO_FILTER };
  hint = '';
  tableQuery = '';

  // map
  view: MapView = fitView([], 800, 520);
  marks: Mark[] = [];
  /** Prefix of the ids of the soft fills; a source id may hold spaces or brackets, which break `url(#…)`. */
  readonly fillId = 'lab-fill';
  filterCircle: { x: number; y: number; r: number } | null = null;
  private land: number[][][][] = [];
  private mapDrag: { kind: 'pan' | 'draw' | MapDrag; startX: number; startY: number; view: MapView; cx?: number; cy?: number; lat?: number; lon?: number; index?: number } | null = null;
  /** Corners of the area being drawn (tool "Place: area"), and where the pointer is. */
  draft: LatLon[] = [];
  draftPath = '';
  private draftCursor: { x: number; y: number } | null = null;
  /** Corner handles and edge-middle handles of the selected area. */
  vertexHandles: { x: number; y: number; i: number }[] = [];
  midHandles: { x: number; y: number; i: number }[] = [];

  // region library
  /** The areas drawn or imported by the user; stored in the browser. */
  library: RegionDef[] = [];
  /** `library` plus the entries of the packs that are switched on: what the parser reads against. */
  fullLibrary: RegionDef[] = [];
  readonly packs = ATLAS_PACKS;
  packState: Record<string, { on: boolean; loading: boolean; error: boolean; count: number }> = {};
  private packDefs = new Map<string, RegionDef[]>();
  /** Text of the search box above the library list. */
  libSearch = '';
  libName = '';
  libAliases = '';
  libFrom: number | null = null;
  libTo: number | null = null;
  libNote = '';
  showLibrary = false;
  private resizeObs?: ResizeObserver;

  // time axis
  tlWidth = 800;
  range = { from: 1000, to: 1500 };
  bars: TimeBar[] = [];
  timeRows: TimeRow[] = [];
  ticks: { x: number; label: string; major: boolean }[] = [];
  windowRect: { x: number; w: number } | null = null;
  tlHeight = HIST_H + AXIS_H;
  readonly histH = HIST_H;
  readonly axisH = AXIS_H;
  readonly tlPad = TL_PAD;
  private tlDrag: { kind: 'brush' | TimeDrag; startYear: number } | null = null;

  // editor
  placeInput = '';
  /** Answer of the last Wikidata search for the selected source; `null` before a search. */
  wdResults: WikidataPlace[] | null = null;
  wdBusy = false;
  wdError = '';
  dateInput = '';
  readonly centuries = [8, 9, 10, 11, 12, 13, 14, 15, 16];
  readonly parts = PART_LABELS;
  edCentury = 13;
  edPart = 'whole';

  constructor(
    private api: APIService,
    private userService: UserService,
    private statusLine: StatusLineService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    private route: ActivatedRoute,
  ) {
    this.wanted = route.snapshot.queryParamMap.get('source');
  }

  /** The source named in the address (`?source=<id>`, the link of the source page), opened after the first load. */
  private wanted: string | null = null;

  ngOnInit(): void {
    this.userService.user.subscribe((u) => {
      this.user = u;
      if (u) void this.load();
    });
    void this.loadOutlines();
    void this.showLayer(this.layout.layer);
    void this.loadPlaces();
    void this.loadLibrary();
  }

  ngAfterViewInit(): void {
    this.resizeObs = new ResizeObserver(() => this.zone.run(() => this.onResize()));
    if (this.mapBox) this.resizeObs.observe(this.mapBox.nativeElement);
    if (this.tlBox) this.resizeObs.observe(this.tlBox.nativeElement);
    // measured after this change-detection pass: the sizes feed bindings that were already checked
    setTimeout(() => this.onResize());
  }

  ngOnDestroy(): void {
    this.resizeObs?.disconnect();
  }

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  // ---------------------------------------------------------------- loading and saving

  async load(): Promise<void> {
    if (!this.user) return;
    this.loading = true;
    this.loadError = '';
    try {
      const res = await firstValueFrom(this.api.listSources(this.user.token));
      if (res.kind !== 'SourcesRetrieved') { this.loadError = 'The sources could not be read.'; return; }
      this.sources = res.sources;
      this.pending.clear();
      this.rebuild(true);
      this.openWanted();
    } catch (e) {
      this.loadError = String((e as Error)?.message ?? e);
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  /** Selects the source that the address asks for and shows its place in the middle of the map. */
  private openWanted(): void {
    const id = this.wanted;
    this.wanted = null;
    if (!id || !this.rows.some((r) => r.id === id)) return;
    this.selectedId = '';
    this.select(id);
    const place = this.selected?.place;
    if (!place) return;
    const base = { ...this.view, lat: place.lat, lon: place.lon };
    const radius = Math.max(place.outerKm * 1.5, 250);
    this.view = { ...base, worldPx: Math.max(300, Math.min(200000, (base.worldPx * base.height) / 2 / (radius * pixelsPerKm(base, place.lat)))) };
    this.recompute();
  }

  async save(): Promise<void> {
    if (!this.user || this.pending.size === 0) return;
    const patches: MetadataPatch[] = [];
    for (const [id, p] of this.pending) {
      const fields: Record<string, string> = {};
      if (p.place !== undefined) Object.assign(fields, placePatch(p.place, p.placeBy ?? 'hand'));
      if (p.date !== undefined) Object.assign(fields, datePatch(p.date, p.dateBy ?? 'hand'));
      patches.push({ id, fields });
    }
    this.saveBusy = true;
    try {
      const res = await firstValueFrom(this.api.updateSourcesMetadata(this.user.token, patches));
      if (res.kind === 'MetadataUpdated') {
        this.statusLine.success(`Saved place and date of ${res.updated} ${res.updated === 1 ? 'source' : 'sources'}.`);
        this.changed.emit();
        await this.load();
      } else {
        this.statusLine.error('Saving failed. The edits are still here.');
      }
    } finally {
      this.saveBusy = false;
    }
  }

  discard(): void {
    this.pending.clear();
    this.rebuild(false);
  }

  // ---------------------------------------------------------------- derived data

  private rebuild(refit: boolean): void {
    this.baseRows = buildRows(this.sources, this.fullLibrary);
    this.applyPending();
    if (refit) this.fitMap();
    this.recompute();
  }

  private applyPending(): void {
    this.rows = this.baseRows.map((r) => {
      const p = this.pending.get(r.id);
      if (!p) return r;
      return {
        ...r,
        place: p.place !== undefined ? p.place : r.place,
        placeOrigin: p.place !== undefined ? (p.place ? 'stored' : 'none') : r.placeOrigin,
        date: p.date !== undefined ? p.date : r.date,
        dateOrigin: p.date !== undefined ? (p.date ? 'stored' : 'none') : r.dateOrigin,
      };
    });
  }

  private edit(id: string, change: Partial<Pending>): void {
    this.pending.set(id, { ...(this.pending.get(id) ?? {}), ...change });
    this.applyPending();
    this.recompute();
  }

  recompute(): void {
    this.followTime();
    void this.loadColours();
    this.matches = new Map(this.rows.map((r) => [r.id, matchRow(r, this.filter)]));
    this.filteredRows = filterActive(this.filter) ? this.rows.filter((r) => this.matches.get(r.id) !== 'none') : this.rows;
    this.signSources = this.sources;
    this.buildMarks();
    this.buildTimeline();
    this.drawLand();
    this.cdr.markForCheck();
  }

  get shownRows(): LabRow[] {
    const q = this.tableQuery.trim().toLowerCase();
    return this.rows.filter((r) => {
      if (filterActive(this.filter) && this.matches.get(r.id) === 'none') return false;
      return !q || r.sigle.toLowerCase().includes(q) || r.placeText.toLowerCase().includes(q) || r.dateText.toLowerCase().includes(q);
    });
  }

  get matchCount(): number {
    return this.rows.filter((r) => this.matches.get(r.id) !== 'none').length;
  }

  get readCounts(): { places: number; dates: number; total: number } {
    return {
      total: this.rows.length,
      places: this.rows.filter((r) => r.place).length,
      dates: this.rows.filter((r) => r.date).length,
    };
  }

  /** Rows with a reading of the text that is neither stored nor pending. */
  get acceptable(): LabRow[] {
    return this.rows.filter((r) => hasProposal(r) && !this.isPending(r.id));
  }

  get selected(): LabRow | undefined {
    return this.rows.find((r) => r.id === this.selectedId);
  }

  select(id: string): void {
    this.selectedId = this.selectedId === id ? '' : id;
    const r = this.selected;
    this.placeInput = r?.placeText ?? '';
    this.wdResults = null;
    this.wdError = '';
    this.dateInput = r?.dateText ?? '';
    this.hint = '';
    if (r?.date) {
      const c = Math.ceil(r.date.coreFrom / 100);
      if (this.centuries.includes(c)) this.edCentury = c;
    }
    this.recompute();
  }

  // ---------------------------------------------------------------- accept readings

  /** What to write for a row: the reading of a text with nothing stored, or the newer reading of a stored one. */
  private proposalOf(r: LabRow): Partial<Pending> {
    const change: Partial<Pending> = {};
    if (r.placeOrigin === 'parsed' && r.place) { change.place = r.place; change.placeBy = 'parser'; }
    else if (r.placeChanged && r.placeParse) { change.place = r.placeParse.place; change.placeBy = 'parser'; }
    if (r.dateOrigin === 'parsed' && r.date) { change.date = r.date; change.dateBy = 'parser'; }
    else if (r.dateChanged && r.dateParse) { change.date = r.dateParse; change.dateBy = 'parser'; }
    return change;
  }

  acceptRow(r: LabRow): void {
    const change = this.proposalOf(r);
    if (Object.keys(change).length) this.edit(r.id, change);
  }

  acceptAll(): void {
    for (const r of this.acceptable) this.pending.set(r.id, { ...(this.pending.get(r.id) ?? {}), ...this.proposalOf(r) });
    this.applyPending();
    this.recompute();
  }

  isPending(id: string): boolean {
    return this.pending.has(id);
  }

  describePlace = describePlace;
  describeDate = describeDate;

  // ---------------------------------------------------------------- map

  private async loadOutlines(): Promise<void> {
    this.land = await loadLand();
    this.buildMarks(); // the areas of the atlas are fitted to the coast, which is known from here on
    this.drawLand();
    this.cdr.markForCheck();
  }

  showView(show: 'places' | 'signs'): void {
    this.show = show;
    // the map and the time axis have no size while hidden: measure them again when they come back
    if (show === 'places') setTimeout(() => this.onResize());
  }

  setLayout(change: LabLayout): void {
    this.layout = saveLayout(change);
  }

  startSize(area: HTMLElement, side: 'width' | 'height'): void {
    this.sizeFrom = area.getBoundingClientRect()[side];
  }

  /** The list stands right of the map: its handle moves to the left to widen it. */
  sizeList(by: number, grid: HTMLElement): void {
    this.setLayout({ listW: clampSize(this.sizeFrom - by, 260, Math.max(260, grid.clientWidth - 260)) });
  }

  sizeRow(by: number): void {
    this.setLayout({ rowH: clampSize(this.sizeFrom + by, 240, 1600) });
  }

  sizeTime(by: number): void {
    this.setLayout({ timeH: clampSize(this.sizeFrom + by, 90, 1600) });
  }

  private onResize(): void {
    const mb = this.mapBox?.nativeElement;
    if (mb && mb.clientWidth > 0) {
      const w = mb.clientWidth;
      const h = mb.clientHeight;
      if (w !== this.view.width || h !== this.view.height) {
        this.view = { ...this.view, width: w, height: h };
        const c = this.canvas?.nativeElement;
        if (c) {
          const dpr = window.devicePixelRatio || 1;
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
      }
    }
    const tb = this.tlBox?.nativeElement;
    if (tb && tb.clientWidth > 0) this.tlWidth = tb.clientWidth;
    this.recompute();
  }

  fitMap(): void {
    const pts = this.rows.filter((r) => r.place).map((r) => ({ lat: r.place!.lat, lon: r.place!.lon }));
    this.view = fitView(pts, this.view.width, this.view.height, 50);
    this.recompute();
  }

  zoom(factor: number, cx = this.view.width / 2, cy = this.view.height / 2): void {
    const before = unproject(this.view, cx, cy);
    const next: MapView = { ...this.view, worldPx: Math.max(300, Math.min(200000, this.view.worldPx * factor)) };
    const p = project(next, before.lat, before.lon);
    const centre = unproject(next, next.width / 2 - (cx - p.x), next.height / 2 - (cy - p.y));
    this.view = { ...next, lat: centre.lat, lon: centre.lon };
    this.recompute();
  }

  private drawLand(): void {
    this.siteMarks = drawLand(this.canvas?.nativeElement, this.view, this.land, {
      layer: this.drawnLayer, hovered: this.hovered, borders: this.layout.borders, places: this.drawnPlaces,
    });
  }

  get strength(): number {
    return this.layout.layerStrength ?? DEFAULT_STRENGTH;
  }

  /**
   * The year of a layer with years: that of the selected source, else the middle of the time filter, else the one set by
   * hand. Moving the year slider overrides the first two until another source or time is chosen.
   */
  get layerYear(): number {
    return this.followed ?? this.layout.layerYear ?? DEFAULT_YEAR;
  }

  setLayerYear(year: number): void {
    this.followed = null;
    this.setLayout({ layerYear: year });
    void this.loadLayer();
    void this.loadPlaces();
  }

  setColourBy(by: ColourBy | undefined): void {
    this.setLayout({ colourBy: by });
    this.colourSignature = '';
    void this.loadColours();
  }

  /** The categories of the manuscripts; worked out again only when the choice, the places or the dates changed. */
  private async loadColours(): Promise<void> {
    const by = this.layout.colourBy;
    const signature = by ? `${by} ${this.rows.map((r) => `${r.id}:${r.place?.lat},${r.place?.lon}:${r.date?.coreFrom},${r.date?.coreTo}`).join(';')}` : '';
    if (signature === this.colourSignature) return;
    this.colourSignature = signature;
    const rows = [...this.rows];
    let colours: SourceColours | undefined;
    let note = '';
    if (by === 'century') {
      colours = colourByCentury(new Map(rows.map((r) => [r.id, r.date ? middleYear(r.date) : null])));
    } else if (by === 'order' || by === 'type') {
      const field = by === 'order' ? 'ordenstradition' : 'quellentyp';
      const value = new Map(this.sources.map((s: any) => [s.id, String(s[field] ?? '').trim()]));
      colours = colourByValue(new Map(rows.map((r) => [r.id, value.get(r.id) || null])));
    } else if (by === 'province') {
      const def = MAP_LAYERS.find((l) => l.id === 'stanford')!;
      const provinces = new Map<string, string | null>();
      try {
        const land = await loadLand();
        for (const r of rows) {
          if (!r.place) { provinces.set(r.id, null); continue; }
          // the atlas begins in 1200: earlier sources are placed by its state of that year
          const year = Math.min(1500, Math.max(1200, r.date ? middleYear(r.date) : DEFAULT_YEAR));
          const outlines = await loadMapLayer(def, land, year);
          const i = outlineAt(outlines, r.place.lat, r.place.lon);
          provinces.set(r.id, i < 0 ? null : outlines[i].label);
        }
        colours = colourByValue(provinces);
        note = 'Stanford atlas; before 1200 its state of 1200.';
      } catch {
        this.layerError = true;
      }
    }
    if (signature !== this.colourSignature) return; // something changed while the outlines loaded
    this.colours = colours;
    this.colourNote = note;
    this.applyColours();
    this.cdr.markForCheck();
  }

  private applyColours(): void {
    this.buildMarks();
    this.buildTimeline();
  }

  get places(): SiteGroup[] {
    return this.layout.places ?? [];
  }

  /** Shows groups of places on both maps; the choice is remembered in the browser. */
  async setPlaces(places: SiteGroup[]): Promise<void> {
    this.setLayout({ places: places.length ? places : undefined });
    await this.loadPlaces();
  }

  get placesStrength(): number {
    return this.layout.placesStrength ?? DEFAULT_PLACES_STRENGTH;
  }

  setPlacesStrength(strength: number): void {
    this.setLayout({ placesStrength: strength });
    if (this.drawnPlaces) this.drawnPlaces = { ...this.drawnPlaces, strength };
    this.drawLand();
  }

  private async loadPlaces(): Promise<void> {
    let drawn: DrawnPlaces | undefined;
    if (this.places.length) {
      try {
        const all = await loadSites();
        // read after the wait: the groups and the year may have changed meanwhile
        const sites = sitesFor(all, this.places, this.layerYear);
        // a place that covers one spot only: a source from a wide region is not from one seat
        const used = usedSeats(sites, this.rows.flatMap((r) => (r.place && r.place.kind === 'point' ? [r.place] : [])));
        sites.sort((a, b) => Number(used.has(b)) - Number(used.has(a))); // used seats keep their mark when marks overlap
        drawn = { sites, used, year: this.layerYear, strength: this.placesStrength };
      } catch {
        this.layerError = true;
      }
    }
    this.drawnPlaces = drawn;
    this.hoveredSite = null;
    this.drawLand();
    this.cdr.markForCheck();
  }

  private followTime(): void {
    const date = this.selected?.date ?? this.selected?.dateParse;
    const span = this.filter.window;
    const year = date ? middleYear(date) : span ? Math.round((span.from + span.to) / 2) : null;
    const by = date ? `${this.selectedId} ${year}` : span ? `window ${year}` : '';
    if (by === this.followedBy) return;
    this.followedBy = by;
    this.followed = year;
    if (MAP_LAYERS.find((l) => l.id === this.layout.layer)?.byYear) void this.loadLayer();
    if (this.places.length) void this.loadPlaces();
  }

  /** Draws a layer on both maps, or none; the choice is remembered in the browser. */
  async showLayer(id: string | undefined): Promise<void> {
    this.setLayout({ layer: MAP_LAYERS.find((l) => l.id === id)?.id });
    await this.loadLayer();
  }

  private async loadLayer(): Promise<void> {
    const def = MAP_LAYERS.find((l) => l.id === this.layout.layer);
    const year = def?.byYear ? dataYear(this.layerYear) : undefined;
    const wanted = `${def?.id} ${def?.byYear ? this.layerYear : ''}`;
    this.wantedLayer = wanted;
    this.layerError = false;
    let drawn: DrawnLayer | undefined;
    if (def) {
      const credit = year === undefined ? def.credit
        : year === null ? `No church provinces for ${this.layerYear}: the data cover 1200 to 1500`
        : `Provinces in ${year}. ${def.credit}`;
      try {
        const outlines = year === null ? [] : await loadMapLayer(def, await loadLand(), year);
        drawn = { outlines, credit, strength: this.strength };
      } catch {
        this.layerError = true;
      }
      if (this.wantedLayer !== wanted) return; // another layer or year was chosen while this one loaded
    }
    this.drawnLayer = drawn;
    this.hovered = -1;
    this.drawLand();
    this.cdr.markForCheck();
  }

  setBorders(borders: boolean): void {
    this.setLayout({ borders: borders || undefined });
    this.drawLand();
  }

  setStrength(strength: number): void {
    this.setLayout({ layerStrength: strength });
    if (this.drawnLayer) this.drawnLayer = { ...this.drawnLayer, strength };
    this.drawLand();
  }

  private buildMarks(): void {
    const marks: Mark[] = [];
    // 1 from about 30 map widths per world (a region of a country) upwards, 0.6 for a map of Europe (7 widths per world),
    // 0.35 at the smallest; counted in map widths so that a narrow and a wide pane behave alike
    const dotScale = Math.min(1, Math.max(0.35, 0.45 + (0.55 * (Math.log2(this.view.worldPx / Math.max(this.view.width, 1)) - 2)) / 3));
    for (const r of this.rows) {
      if (!r.place) continue;
      const p = r.place;
      const c = project(this.view, p.lat, p.lon);
      const ppk = pixelsPerKm(this.view, p.lat);
      const rOuter = p.kind === 'area' ? 0 : Math.max(p.outerKm * ppk, 4 * dotScale);
      const rCore = p.kind === 'region' ? Math.min(p.coreKm * ppk, rOuter) : 0;
      const selected = r.id === this.selectedId;
      // an area of the atlas is drawn with its coasts on the coastline; the selected one as stored, under its handles
      const outline = p.polygon && p.regionId && !selected ? shownArea(p.polygon, this.land) : p.polygon;
      const path = outline ? 'M' + outline.map((v) => { const q = project(this.view, v[0], v[1]); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join('L') + 'Z' : undefined;
      // dots shrink with the zoom so that many places stay readable; the selected one stays a little larger
      const dotR = Math.max((p.kind === 'point' ? 4 : 2.5) * dotScale * (selected ? 1.3 : 1), selected ? 3 : 1.3);
      const category = this.colours?.of.get(r.id);
      marks.push({
        // a coloured dot is a little larger, so that colour and shape can be seen
        colour: category?.colour,
        shaped: category ? shapePath(category.shape as DotShape, c.x, c.y, Math.max(dotR, 4.5)) : undefined,
        id: r.id, sigle: r.sigle, x: c.x, y: c.y, rOuter, rCore, path, dotR, dotEdge: Math.max(0.5, 1.2 * dotScale),
        coreFrac: rOuter > 0 ? rCore / rOuter : 0,
        peak: p.kind === 'point' ? 0.3 : Math.max(0.07, Math.min(0.22, 0.22 * Math.sqrt(50 / Math.max(rOuter, 1)))),
        halo: false,
        kind: p.kind, state: this.matches.get(r.id) ?? 'core', selected, certainty: p.certainty,
        title: `${r.sigle}: ${describePlace(p)}${r.placeText ? ` (text: ${r.placeText})` : ''}${category ? ` – ${category.label}` : ''}`,
      });
    }
    // large circles first, so that the dots of smaller ones lie on top; the selected mark is drawn last
    marks.sort((a, b) => Number(a.selected) - Number(b.selected) || b.rOuter - a.rOuter);
    const rank = (m: Mark) => (m.selected ? 3 : m.state === 'core' ? 2 : m.state === 'outer' ? 1 : 0);
    const spot = (m: Mark) => m.path ?? [m.x, m.y, m.rOuter].map(Math.round).join(' ');
    const owners = new Map<string, Mark>();
    for (const m of marks) {
      const owner = owners.get(spot(m));
      if (!owner || rank(m) > rank(owner)) owners.set(spot(m), m);
    }
    for (const m of owners.values()) m.halo = true;
    this.marks = marks;
    this.buildAreaHandles();
    this.buildDraft();
    const f = this.filter.circle;
    if (f) {
      const c = project(this.view, f.lat, f.lon);
      this.filterCircle = { x: c.x, y: c.y, r: f.radiusKm * pixelsPerKm(this.view, f.lat) };
    } else {
      this.filterCircle = null;
    }
  }

  get selectedMark(): Mark | undefined {
    return this.marks.find((m) => m.selected);
  }

  private pointer(ev: PointerEvent): { x: number; y: number } {
    const rect = (ev.currentTarget as Element).closest('.lab-map')!.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  onMapDown(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    const { x, y } = this.pointer(ev);
    // a press on a mark in the move tool is a click that selects the source, not the start of a drag
    if (this.tool === 'pan' && (ev.target as Element).closest('.mark')) return;
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    const g = unproject(this.view, x, y);
    if (this.tool === 'pan') {
      this.mapDrag = { kind: 'pan', startX: x, startY: y, view: this.view };
    } else if (this.tool === 'filter') {
      this.mapDrag = { kind: 'draw', startX: x, startY: y, view: this.view, lat: g.lat, lon: g.lon };
    } else if (!this.selected) {
      this.hint = 'Select a source in the table first; then draw its place here.';
    } else if (this.tool === 'area') {
      this.addCorner(x, y, g);
    } else if (this.tool === 'point') {
      this.setPlace({ lat: g.lat, lon: g.lon, coreKm: 0, outerKm: 5, kind: 'point', certainty: 'high', label: this.nameNear(g.lat, g.lon) }, 'hand');
    } else {
      this.mapDrag = { kind: 'draw', startX: x, startY: y, view: this.view, lat: g.lat, lon: g.lon };
    }
    ev.preventDefault();
  }

  /** Names the outline under the pointer; `null` when the pointer has left the map. */
  hover(at: { x: number; y: number } | null): void {
    let found = -1;
    if (at && this.drawnLayer) {
      const g = unproject(this.view, at.x, at.y);
      found = outlineAt(this.drawnLayer.outlines, g.lat, g.lon);
    }
    const site = at && this.drawnPlaces ? siteAt(this.siteMarks, at.x, at.y) : null;
    if (found === this.hovered && site?.site === this.hoveredSite?.site) return;
    this.hovered = found;
    this.hoveredSite = site;
    this.drawLand();
    this.cdr.markForCheck();
  }

  onMapMove(ev: PointerEvent): void {
    const d = this.mapDrag;
    const { x, y } = this.pointer(ev);
    this.hover({ x, y });
    if (this.tool === 'area' && this.draft.length) { this.draftCursor = { x, y }; this.buildDraft(); this.cdr.markForCheck(); }
    if (!d) return;
    if (d.kind === 'vertex') {
      const sel = this.selected?.place;
      if (!sel?.polygon || d.index === undefined) return;
      const g = unproject(this.view, x, y);
      const ring = sel.polygon.map((v, i) => (i === d.index ? [g.lat, g.lon] as LatLon : v));
      this.setPlace(areaFromRing(ring, sel.label, sel.certainty), 'hand');
      return;
    }
    if (d.kind === 'pan') {
      const c = unproject(d.view, d.view.width / 2 - (x - d.startX), d.view.height / 2 - (y - d.startY));
      this.view = { ...d.view, lat: c.lat, lon: c.lon };
      this.recompute();
      return;
    }
    const g = unproject(this.view, x, y);
    if (d.kind === 'draw') {
      const km = distanceKm(d.lat!, d.lon!, g.lat, g.lon);
      if (this.tool === 'filter') {
        this.filter = { ...this.filter, circle: { lat: d.lat!, lon: d.lon!, radiusKm: Math.max(km, 3) } };
        this.recompute();
      } else if (this.tool === 'region') {
        const core = Math.max(km, 2);
        const base = this.selected?.place;
        this.setPlace({ lat: d.lat!, lon: d.lon!, coreKm: core, outerKm: core * (1 + this.drawBlur) + 2, kind: 'region', certainty: base?.certainty ?? 'medium', label: this.nameNear(d.lat!, d.lon!, 'region around ') }, 'hand');
      }
      return;
    }
    // dragging a handle of the selected place
    const sel = this.selected?.place;
    if (!sel) return;
    if (d.kind === 'centre' && sel.polygon) {
      // move the whole outline
      const dLat = g.lat - sel.lat;
      const dLon = g.lon - sel.lon;
      this.setPlace({ ...sel, lat: g.lat, lon: g.lon, polygon: sel.polygon.map((v) => [v[0] + dLat, v[1] + dLon] as LatLon), regionId: undefined }, 'hand');
    } else if (d.kind === 'centre') {
      this.setPlace({ ...sel, lat: g.lat, lon: g.lon }, 'hand', false);
    } else {
      const km = distanceKm(sel.lat, sel.lon, g.lat, g.lon);
      if (d.kind === 'core') {
        const core = Math.min(km, sel.outerKm);
        this.setPlace({ ...sel, coreKm: core, kind: core > 0.5 ? 'region' : sel.kind }, 'hand', false);
      } else {
        const outer = Math.max(km, 1);
        this.setPlace({ ...sel, outerKm: outer, coreKm: Math.min(sel.coreKm, outer), kind: outer > 25 ? 'region' : sel.kind }, 'hand', false);
      }
    }
  }

  onMapUp(): void {
    this.mapDrag = null;
  }

  // ---------------------------------------------------------------- areas (polygons with a sharp edge)

  /** One click of the area tool: a new corner; a click at the first corner or twice at the same spot closes the outline. */
  private addCorner(x: number, y: number, g: { lat: number; lon: number }): void {
    if (this.draft.length >= 3) {
      const first = project(this.view, this.draft[0][0], this.draft[0][1]);
      if (Math.hypot(first.x - x, first.y - y) <= 10) { this.closeDraft(); return; }
    }
    if (this.draft.length) {
      const last = project(this.view, this.draft[this.draft.length - 1][0], this.draft[this.draft.length - 1][1]);
      if (Math.hypot(last.x - x, last.y - y) <= 6) {
        if (this.draft.length >= 3) this.closeDraft();   // a double click ends the outline
        return;
      }
    }
    this.draft = [...this.draft, [g.lat, g.lon]];
    this.hint = this.draft.length < 3 ? 'Click the next corner.' : 'Click more corners. Enter, a double click or a click on the first corner closes the outline; Escape cancels.';
    this.buildDraft();
  }

  closeDraft(): void {
    if (this.draft.length < 3) { this.cancelDraft(); return; }
    const base = this.selected?.place;
    const label = this.selected?.placeText || 'area';
    this.setPlace(areaFromRing(this.draft, label, base?.certainty ?? 'high'), 'hand');
    this.draft = [];
    this.draftCursor = null;
    this.hint = '';
    this.buildDraft();
    this.tool = 'pan';
  }

  cancelDraft(): void {
    this.draft = [];
    this.draftCursor = null;
    this.hint = '';
    this.buildDraft();
    this.cdr.markForCheck();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(ev: KeyboardEvent): void {
    if (!this.draft.length) return;
    if (ev.key === 'Enter') { ev.preventDefault(); this.closeDraft(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); this.cancelDraft(); }
  }

  private buildDraft(): void {
    if (!this.draft.length) { this.draftPath = ''; return; }
    const pts = this.draft.map((v) => project(this.view, v[0], v[1]));
    if (this.draftCursor) pts.push(this.draftCursor);
    this.draftPath = 'M' + pts.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join('L');
  }

  get draftPoints(): { x: number; y: number }[] {
    return this.draft.map((v) => project(this.view, v[0], v[1]));
  }

  private buildAreaHandles(): void {
    const ring = this.selected?.place?.polygon;
    if (!ring) { this.vertexHandles = []; this.midHandles = []; return; }
    const pts = ring.map((v) => project(this.view, v[0], v[1]));
    this.vertexHandles = pts.map((q, i) => ({ x: q.x, y: q.y, i }));
    this.midHandles = pts.map((q, i) => { const n = pts[(i + 1) % pts.length]; return { x: (q.x + n.x) / 2, y: (q.y + n.y) / 2, i }; });
  }

  startVertex(ev: PointerEvent, i: number): void {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    this.mapDrag = { kind: 'vertex', startX: 0, startY: 0, view: this.view, index: i };
  }

  /** Dragging the middle of an edge makes a new corner there. */
  startMid(ev: PointerEvent, i: number): void {
    const sel = this.selected?.place;
    if (!sel?.polygon) return;
    ev.stopPropagation();
    ev.preventDefault();
    const a = sel.polygon[i];
    const b = sel.polygon[(i + 1) % sel.polygon.length];
    const ring = [...sel.polygon.slice(0, i + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as LatLon, ...sel.polygon.slice(i + 1)];
    this.setPlace(areaFromRing(ring, sel.label, sel.certainty), 'hand');
    // the handle of the new corner takes over the drag
    this.mapDrag = { kind: 'vertex', startX: 0, startY: 0, view: this.view, index: i + 1 };
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
  }

  /** Right click on a corner removes it (an outline keeps at least three). */
  removeVertex(ev: MouseEvent, i: number): void {
    ev.preventDefault();
    const sel = this.selected?.place;
    if (!sel?.polygon || sel.polygon.length <= 3) return;
    this.setPlace(areaFromRing(sel.polygon.filter((_, k) => k !== i), sel.label, sel.certainty), 'hand');
  }

  /** A rough circle or a point becomes an outline with 32 corners that can be reshaped to the real extent. */
  makeAreaFromCircle(): void {
    const p = this.selected?.place;
    if (!p || p.polygon) return;
    const r = p.kind === 'region' ? Math.max(p.coreKm, p.outerKm * 0.6) : Math.max(p.outerKm, 5);
    this.setPlace(areaFromRing(circlePolygon(p.lat, p.lon, r, 32), p.label, p.certainty), 'hand');
    this.hint = 'Drag the corners to the real extent. Drag the middle of an edge to add a corner; right click a corner removes it.';
    this.cdr.markForCheck();
  }

  // ---------------------------------------------------------------- region library

  private async loadLibrary(): Promise<void> {
    try {
      const stored = await localforage.getItem<RegionDef[]>(LIBRARY_KEY);
      if (Array.isArray(stored)) this.library = stored;
      const on = (await localforage.getItem<string[]>(PACKS_KEY)) ?? [];
      this.fullLibrary = this.library;
      await Promise.all(this.packs.filter((p) => on.includes(p.id)).map((p) => this.loadPack(p)));
    } catch {
      // without storage the library lives only while the page is open
    }
    this.refreshLibrary();
  }

  /** The parser's library is a new array whenever an entry or a pack changes (its index is cached per array). */
  private refreshLibrary(): void {
    this.fullLibrary = [...this.library, ...[...this.packDefs.values()].flat()];
    this.searchLibrary();
    if (this.sources.length) this.rebuild(false);
    this.cdr.markForCheck();
  }

  private async loadPack(pack: AtlasPack): Promise<void> {
    this.packState[pack.id] = { on: true, loading: true, error: false, count: 0 };
    this.cdr.markForCheck();
    try {
      const res = await fetch(pack.file);
      if (!res.ok) throw new Error(String(res.status));
      const defs = libraryFromGeoJson(await res.text()).regions.map((d) => ({ ...expandPackAliases(d, pack.kind), pack: pack.id }));
      this.packDefs.set(pack.id, defs);
      this.packState[pack.id] = { on: true, loading: false, error: false, count: defs.length };
    } catch {
      this.packState[pack.id] = { on: false, loading: false, error: true, count: 0 };
    }
  }

  async togglePack(pack: AtlasPack): Promise<void> {
    if (this.packState[pack.id]?.on) {
      this.packDefs.delete(pack.id);
      this.packState[pack.id] = { on: false, loading: false, error: false, count: 0 };
    } else {
      await this.loadPack(pack);
    }
    try { await localforage.setItem(PACKS_KEY, this.packs.filter((p) => this.packState[p.id]?.on).map((p) => p.id)); } catch { /* see loadLibrary */ }
    this.refreshLibrary();
  }

  /** Entries that match the search box (at most 40 are shown): without a search the user's own, with one also the packs'. */
  libraryMatches: { defs: RegionDef[]; total: number } = { defs: [], total: 0 };
  private searchKeys = new WeakMap<RegionDef, string>();

  searchLibrary(): void {
    const q = norm(this.libSearch);
    const key = (d: RegionDef): string => {
      let k = this.searchKeys.get(d);
      if (k === undefined) { k = norm([d.name, ...d.aliases].join(' | ')); this.searchKeys.set(d, k); }
      return k;
    };
    const hit = q ? this.fullLibrary.filter((d) => key(d).includes(q)) : this.library;
    this.libraryMatches = { defs: hit.slice(0, 40), total: hit.length };
  }

  private async persistLibrary(): Promise<void> {
    try { await localforage.setItem(LIBRARY_KEY, this.library); } catch { /* see loadLibrary */ }
    this.refreshLibrary();
  }

  /** The selected source's outline, with a name, becomes an entry of the library that every source can use by name. */
  saveToLibrary(): void {
    const p = this.selected?.place;
    const name = this.libName.trim();
    if (!p?.polygon || !name) { this.hint = 'Draw an area and give it a name first.'; return; }
    const from = this.libFrom ?? undefined;
    const to = this.libTo ?? undefined;
    const def: RegionDef = {
      id: regionId(name, from, to), name,
      aliases: this.libAliases.split(',').map((a) => a.trim()).filter(Boolean),
      polygon: p.polygon, from, to, note: this.libNote.trim() || undefined, source: 'drawn in the place-and-date lab',
    };
    this.library = upsertRegion(this.library, def);
    this.hint = '';
    this.statusLine.success(`"${name}" is in the region library. Every source whose place text says "${name}" now reads it as this area.`);
    void this.persistLibrary();
  }

  useRegion(def: RegionDef): void {
    if (!this.selectedId) { this.hint = 'Select a source first.'; return; }
    // an outline of an atlas is a scholar's reading of the boundaries, not a certainty
    this.setPlace(areaFromRing(def.polygon, def.name, def.pack ? 'medium' : 'high', def.id), 'hand');
  }

  deleteRegion(id: string): void {
    this.library = removeRegion(this.library, id);
    void this.persistLibrary();
  }

  exportLibrary(): void {
    downloadBlob(new Blob([libraryToGeoJson(this.library)], { type: 'application/geo+json' }), 'monodi-regions.geojson');
  }

  async importLibrary(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const { regions, skipped } = libraryFromGeoJson(await file.text(), file.name.replace(/\.[^.]+$/, ''));
    if (!regions.length) { this.statusLine.warning('No area with a name and an outline found in this file.'); return; }
    for (const r of regions) this.library = upsertRegion(this.library, r);
    this.statusLine.success(`Imported ${regions.length} ${regions.length === 1 ? 'area' : 'areas'}${skipped ? `, ${skipped} skipped (no name or no outline)` : ''}.`);
    await this.persistLibrary();
  }

  get selectedIsArea(): boolean {
    return !!this.selected?.place?.polygon;
  }

  startHandle(ev: PointerEvent, kind: MapDrag): void {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    this.mapDrag = { kind, startX: 0, startY: 0, view: this.view };
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const rect = (ev.currentTarget as Element).getBoundingClientRect();
    this.zoom(ev.deltaY < 0 ? 1.2 : 1 / 1.2, ev.clientX - rect.left, ev.clientY - rect.top);
  }

  clickMark(ev: MouseEvent, id: string): void {
    if (this.tool !== 'pan') return;
    ev.stopPropagation();
    this.select(id);
  }

  clearFilterCircle(): void {
    this.filter = { ...this.filter, circle: null };
    this.recompute();
  }

  /** The name of the nearest gazetteer city within 25 km, else the coordinates. */
  private nameNear(lat: number, lon: number, prefix = ''): string {
    let best: { name: string; d: number } | null = null;
    for (const e of GAZETTEER) {
      if (e.kind !== 'point') continue;
      const d = distanceKm(lat, lon, e.lat, e.lon);
      if (d < 25 && (!best || d < best.d)) best = { name: e.name, d };
    }
    return best ? prefix + best.name : `${prefix}${lat.toFixed(3)}, ${lon.toFixed(3)}`;
  }

  setTool(t: MapTool): void {
    if (this.tool === 'area' && t !== 'area') this.cancelDraft();
    this.tool = t;
    const needsSource = t === 'point' || t === 'region' || t === 'area';
    this.hint = needsSource && !this.selected ? 'Select a source in the table first; then draw its place here.'
      : t === 'area' ? 'Click the corners of the area. Enter, a double click or a click on the first corner closes it.' : '';
  }

  // ---------------------------------------------------------------- place editor

  private setPlace(place: FuzzyPlace | null, by: 'parser' | 'hand', _refreshInput = false): void {
    // the text field keeps the catalogue text; the name of the place has its own field
    const id = this.selectedId;
    if (!id) return;
    this.edit(id, { place: place && keepWikidata(this.selected?.place, place), placeBy: by });
  }

  /** Year of the selected source's date, to choose among outlines that hold in different centuries. */
  private get selectedYear(): number | undefined {
    const d = this.selected?.date ?? this.selected?.dateParse;
    return d ? Math.round((d.coreFrom + d.coreTo) / 2) : undefined;
  }

  readPlaceText(): void {
    const parsed = parsePlace(this.placeInput, { library: this.fullLibrary, year: this.selectedYear });
    if (!parsed) { this.hint = 'No place found in this text.'; return; }
    this.hint = '';
    this.setPlace(parsed.place, 'hand', false);
    this.view = { ...this.view, lat: parsed.place.lat, lon: parsed.place.lon };
    this.recompute();
  }

  /** Asks www.wikidata.org for places named like the place field. Only this button sends text out of the browser. */
  async searchWikidata(): Promise<void> {
    const name = wikidataQuery(this.placeInput);
    if (!name || this.wdBusy) return;
    const source = this.selectedId;
    this.wdBusy = true;
    this.wdError = '';
    this.wdResults = null;
    this.cdr.markForCheck();
    try {
      const found = (await searchWikidataPlaces(name)).slice(0, 5);
      // the editor may show another source by now
      if (source === this.selectedId) this.wdResults = found;
    } catch {
      if (source === this.selectedId) this.wdError = 'Wikidata did not answer. It limits how often it can be asked; try again in a minute.';
    } finally {
      this.wdBusy = false;
      this.cdr.markForCheck();
    }
  }

  useWikidata(p: WikidataPlace): void {
    this.hint = '';
    this.setPlace({ lat: p.lat, lon: p.lon, coreKm: 0, outerKm: 6, kind: 'point', certainty: 'high', label: p.label, wikidata: p.id }, 'hand', false);
    this.view = { ...this.view, lat: p.lat, lon: p.lon };
    this.wdResults = null;
    this.recompute();
  }

  get placeReading(): string {
    const p = parsePlace(this.placeInput, { library: this.fullLibrary, year: this.selectedYear });
    return p ? describePlace(p.place) : this.placeInput.trim() ? 'no place found' : '';
  }

  setPlaceField(field: 'coreKm' | 'outerKm' | 'certainty' | 'label', value: string | number): void {
    const p = this.selected?.place;
    if (!p) return;
    if (p.polygon && field !== 'certainty' && field !== 'label') return;
    const next = { ...p };
    if (field === 'coreKm') next.coreKm = Math.min(+value, p.outerKm);
    else if (field === 'outerKm') { next.outerKm = Math.max(+value, 1); next.coreKm = Math.min(next.coreKm, next.outerKm); }
    else if (field === 'certainty') next.certainty = value as PlaceCertainty;
    else next.label = String(value);
    if (!p.polygon) next.kind = next.outerKm > 25 || next.coreKm > 0.5 ? 'region' : 'point';
    this.setPlace(next, 'hand', false);
  }

  clearPlace(): void {
    this.setPlace(null, 'hand', false);
  }

  get coordinatesText(): string {
    const p = this.selected?.place;
    return p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}` : '';
  }

  setCoordinates(text: string): void {
    const c = parseCoordinates(text);
    const p = this.selected?.place;
    if (!c) { this.hint = 'Coordinates not understood. Try 47.4235, 9.3748.'; return; }
    this.hint = '';
    this.setPlace(p ? { ...p, ...c } : { ...c, coreKm: 0, outerKm: 5, kind: 'point', certainty: 'high', label: this.nameNear(c.lat, c.lon) }, 'hand', false);
  }

  // ---------------------------------------------------------------- date editor

  get dateReading(): string {
    const d = parseDate(this.dateInput);
    return d ? describeDate(d) : this.dateInput.trim() ? 'no date found' : '';
  }

  readDateText(): void {
    const d = parseDate(this.dateInput);
    if (!d) { this.hint = 'No date found in this text.'; return; }
    this.hint = '';
    this.setDate(d, 'hand');
  }

  private setDate(d: FuzzyDate | null, by: 'parser' | 'hand'): void {
    if (!this.selectedId) return;
    this.edit(this.selectedId, { date: d, dateBy: by });
  }

  applyCenturyPreset(circa: boolean): void {
    const p = partYears(this.edCentury, this.edPart as never);
    const blur = this.edPart === 'whole' ? 0 : 5;
    const d = manualDate({ coreFrom: p.coreFrom, coreTo: p.coreTo, blurBefore: circa ? 10 : blur, blurAfter: circa ? 10 : blur, precision: p.precision, certainty: 'medium', circa, text: this.selected?.dateText });
    this.setDate(d, 'hand');
  }

  setDateField(field: 'coreFrom' | 'coreTo' | 'blurBefore' | 'blurAfter' | 'certainty', value: string | number): void {
    const d = this.selected?.date;
    if (!d) return;
    const blurBefore = d.earliest === null ? 0 : d.coreFrom - d.earliest;
    const blurAfter = d.latest === null ? 0 : d.latest - d.coreTo;
    const next = {
      coreFrom: d.coreFrom, coreTo: d.coreTo, blurBefore, blurAfter,
      openBefore: d.earliest === null, openAfter: d.latest === null,
      circa: d.circa, precision: d.precision, certainty: d.certainty, text: d.text,
    };
    if (field === 'certainty') next.certainty = value as DateCertainty;
    else next[field] = Math.max(0, +value);
    if (next.coreTo < next.coreFrom) { if (field === 'coreFrom') next.coreTo = next.coreFrom; else next.coreFrom = next.coreTo; }
    next.precision = 'span';
    this.setDate(manualDate(next), 'hand');
  }

  setDateOpen(side: 'before' | 'after', open: boolean): void {
    const d = this.selected?.date;
    if (!d) return;
    this.setDate({ ...d, earliest: side === 'before' ? (open ? null : d.coreFrom - 5) : d.earliest, latest: side === 'after' ? (open ? null : d.coreTo + 5) : d.latest, precision: 'span', rule: 'manual' }, 'hand');
  }

  clearDate(): void {
    this.setDate(null, 'hand');
  }

  get selBlurBefore(): number {
    const d = this.selected?.date;
    return d && d.earliest !== null ? d.coreFrom - d.earliest : 0;
  }

  get selBlurAfter(): number {
    const d = this.selected?.date;
    return d && d.latest !== null ? d.latest - d.coreTo : 0;
  }

  get edtf(): string {
    const d = this.selected?.date;
    return d ? toEdtf(d) : '';
  }

  get tei(): string {
    const d = this.selected?.date;
    return d ? toTei(d) : '';
  }

  // ---------------------------------------------------------------- time axis

  private x(year: number): number {
    return TL_PAD + ((year - this.range.from) / (this.range.to - this.range.from)) * (this.tlWidth - 2 * TL_PAD);
  }

  private year(x: number): number {
    return Math.round(this.range.from + ((x - TL_PAD) / (this.tlWidth - 2 * TL_PAD)) * (this.range.to - this.range.from));
  }

  private buildTimeline(): void {
    const dated = this.rows.filter((r) => r.date);
    const base = yearRange(dated.map((r) => r.date!));
    // the axis keeps the brush window and the filter inside the picture
    this.range = {
      from: Math.min(base.from, this.filter.window?.from ?? base.from),
      to: Math.max(base.to, this.filter.window?.to ?? base.to),
    };
    const span = this.range.to - this.range.from;
    const bin = span > 600 ? 25 : 10;
    const hist = histogram(dated.map((r) => r.date!), this.range.from, this.range.to, bin);
    const maxH = Math.max(1, ...hist);
    const binW = (this.x(this.range.from + bin) - this.x(this.range.from));
    this.bars = hist.map((v, i) => {
      const h = (v / maxH) * (HIST_H - 8);
      return { x: this.x(this.range.from + i * bin), w: Math.max(binW - 1, 1), h, y: AXIS_H + HIST_H - h };
    });
    const step = span > 500 ? 100 : 50;
    this.ticks = [];
    for (let y = Math.ceil(this.range.from / step) * step; y <= this.range.to; y += step) {
      this.ticks.push({ x: this.x(y), label: String(y), major: y % 100 === 0 });
    }
    const ordered = [...dated].sort((a, b) => a.date!.coreFrom - b.date!.coreFrom);
    this.timeRows = ordered.map((r, i) => {
      const d = r.date!;
      const e = d.earliest ?? d.coreFrom - 40;
      const l = d.latest ?? d.coreTo + 40;
      return {
        colour: this.colours?.of.get(r.id)?.colour, id: r.id, sigle: r.sigle, y: AXIS_H + HIST_H + 6 + i * ROW_H,
        coreX: this.x(d.coreFrom), coreW: Math.max(this.x(d.coreTo) - this.x(d.coreFrom), 2),
        outerX: this.x(e), outerW: Math.max(this.x(l) - this.x(e), 2),
        openLeft: d.earliest === null, openRight: d.latest === null,
        state: this.matches.get(r.id) ?? 'core', selected: r.id === this.selectedId, certainty: d.certainty,
      };
    });
    this.tlHeight = AXIS_H + HIST_H + 10 + ordered.length * ROW_H;
    const w = this.filter.window;
    this.windowRect = w ? { x: this.x(w.from), w: Math.max(this.x(w.to) - this.x(w.from), 2) } : null;
  }

  get selectedTimeRow(): TimeRow | undefined {
    return this.timeRows.find((r) => r.selected);
  }

  private tlPointerYear(ev: PointerEvent): number {
    const rect = (ev.currentTarget as Element).closest('.lab-time-svg')!.getBoundingClientRect();
    return this.year(ev.clientX - rect.left);
  }

  onTimeDown(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    const y = this.tlPointerYear(ev);
    this.tlDrag = { kind: 'brush', startYear: y };
    this.filter = { ...this.filter, window: { from: y, to: y } };
    this.recompute();
    ev.preventDefault();
  }

  startTimeHandle(ev: PointerEvent, kind: TimeDrag): void {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    this.tlDrag = { kind, startYear: 0 };
  }

  onTimeMove(ev: PointerEvent): void {
    const d = this.tlDrag;
    if (!d) return;
    const y = this.tlPointerYear(ev);
    if (d.kind === 'brush') {
      this.filter = { ...this.filter, window: { from: Math.min(d.startYear, y), to: Math.max(d.startYear, y) } };
      this.recompute();
      return;
    }
    const sel = this.selected?.date;
    if (!sel) return;
    let { coreFrom, coreTo } = sel;
    let earliest = sel.earliest ?? coreFrom;
    let latest = sel.latest ?? coreTo;
    if (d.kind === 'coreFrom') coreFrom = Math.min(y, coreTo);
    else if (d.kind === 'coreTo') coreTo = Math.max(y, coreFrom);
    else if (d.kind === 'earliest') earliest = Math.min(y, coreFrom);
    else latest = Math.max(y, coreTo);
    if (d.kind === 'coreFrom') earliest = Math.min(earliest, coreFrom);
    if (d.kind === 'coreTo') latest = Math.max(latest, coreTo);
    this.setDate({ ...sel, coreFrom, coreTo, earliest: sel.earliest === null && d.kind !== 'earliest' ? null : earliest, latest: sel.latest === null && d.kind !== 'latest' ? null : latest, precision: 'span', rule: 'manual' }, 'hand');
  }

  onTimeUp(): void {
    const d = this.tlDrag;
    this.tlDrag = null;
    const w = this.filter.window;
    if (d?.kind === 'brush' && w && w.to - w.from < 2) {
      this.filter = { ...this.filter, window: null };   // a click without a drag clears the window
      this.recompute();
    }
  }

  clearWindow(): void {
    this.filter = { ...this.filter, window: null };
    this.recompute();
  }

  setReach(reach: 'core' | 'outer'): void {
    this.filter = { ...this.filter, reach };
    this.recompute();
  }

  clearFilters(): void {
    this.filter = { ...NO_FILTER, reach: this.filter.reach };
    this.recompute();
  }

  get filterActive(): boolean {
    return filterActive(this.filter);
  }

  get filterText(): string {
    const parts: string[] = [];
    if (this.filter.circle) parts.push(`within ${Math.round(this.filter.circle.radiusKm)} km of ${this.filter.circle.lat.toFixed(2)}, ${this.filter.circle.lon.toFixed(2)}`);
    if (this.filter.window) parts.push(`dated ${this.filter.window.from}–${this.filter.window.to}`);
    return parts.join(' and ');
  }

  trackId(_: number, x: { id: string }): string {
    return x.id;
  }
}