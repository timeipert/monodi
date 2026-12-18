import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { padRect } from '../../iiif-crop';
import { compareForTable } from '../../notation-order';
import { manifestCanvases } from '../../notationsdokumentation/manifest-cache';
import { cropView, CropView } from '../../notationsdokumentation/crop-view';
import { pageImageOf } from '../../notationsdokumentation/region-page';
import { loadStripImages } from '../../notation-strip-images';
import { describeDate } from '../date-parse';
import { fitView, MapView, pixelsPerKm, project, unproject } from '../geo';
import { LabLayout, clampSize, loadLayout, saveLayout } from '../lab-layout';
import { drawLand, DrawnPlaces, Land, loadLand } from '../map-draw';
import { PlacedSite, siteAt, SiteGroup } from '../sites';
import { DrawnLayer, outlineAt } from '../map-layers';
import { LayerControlComponent } from '../layer-control.component';
import { ColourLegendComponent } from '../colour-legend.component';
import { SiteNoteComponent } from '../site-note.component';
import { ColourBy, shapePath, SourceColours } from '../source-colours';
import { describePlace } from '../place-parse';
import { SizeHandleComponent } from '../size-handle.component';
import { Box, cluster, columns, middleYear, patternCounts, placeCards, SignRow, SignSample, SignSource, SignSourceData, signSources, squareAround } from './signs-data';

/** How many patterns a node shows at once. */
const MAX_PATTERNS = 4;
/** Pattern chips shown before "more". */
const CHIPS = 14;
/** Manuscripts nearer than this on the map (pixels) share one node. */
const NODE_RADIUS = 34;
/** Side of a picture on the time axis, in pixels, unless set by hand; on the map it is a little smaller. */
const TILE = 46;
const MAP_SMALLER = 6;
const MAP_HEIGHT = 640;
/** Width of the pattern labels left of the time axis. */
const LABEL_W = 62;

interface Node {
  key: string;
  x: number;
  y: number;
  sources: SignSource[];
  /** Map: where the card stands, `null` if there is no room for it. Time: the column. */
  box: Box | null;
}

/**
 * One picture: the sign of a pattern in a manuscript, or nothing if it has none. `unplaced` is a sign that is
 * documented but whose page could not be found in the page list, so that there is no picture to show.
 */
interface Tile { view: CropView | null; sample: SignSample | null; unplaced: boolean }

/**
 * Sign snippets of the notation documentations on a map and on a time axis: every node is a place (or a span of
 * years) and shows, for the chosen patterns, the signs of one of its manuscripts; the others are a click away, and
 * all of them can be laid side by side. Explanation: `documentation/PLACE-DATE-LAB.md`, section "Signs".
 */
@Component({
  selector: 'app-signs-view',
  templateUrl: './signs-view.component.html',
  styleUrls: ['./signs-view.component.css'],
  imports: [RouterLink, SizeHandleComponent, LayerControlComponent, ColourLegendComponent, SiteNoteComponent],
})
export class SignsViewComponent implements OnChanges, AfterViewInit, OnDestroy {
  /** The sources as stored. */
  @Input() sources: readonly SignSourceData[] = [];
  /** The manuscripts to show: those that pass the filters of Map & time. */
  @Input() rows: readonly SignRow[] = [];
  /** The layer drawn on the map, and what its button shows; the choice is held by the surrounding view. */
  @Input() drawnLayer: DrawnLayer | undefined;
  @Input() layer: string | undefined;
  @Input() strength = 60;
  @Input() layerError = false;
  @Input() borders = false;
  @Input() year = 1250;
  @Output() yearChange = new EventEmitter<number>();
  @Input() drawnPlaces: DrawnPlaces | undefined;
  @Input() places: readonly SiteGroup[] = [];
  @Output() placesChange = new EventEmitter<SiteGroup[]>();
  @Input() placesStrength = 60;
  @Output() placesStrengthChange = new EventEmitter<number>();
  @Input() colourBy: ColourBy | undefined;
  @Output() colourByChange = new EventEmitter<ColourBy | undefined>();
  @Input() colours: SourceColours | undefined;
  @Input() colourNote = '';

  /** The category of a node whose manuscripts share one; a mixed node stays black. */
  private categoryOf(node: Node) {
    const all = node.sources.map((s) => this.colours?.of.get(s.id));
    return all[0] && all.every((c) => c?.colour === all[0]!.colour && c.shape === all[0]!.shape) ? all[0] : undefined;
  }

  dotPath(node: Node, x: number, y: number): string {
    return shapePath(this.categoryOf(node)?.shape ?? 'circle', x, y, 5);
  }

  dotColour(node: Node): string | null {
    return this.categoryOf(node)?.colour ?? null;
  }
  private siteMarks: PlacedSite[] = [];
  hoveredSite: PlacedSite | null = null;
  @Output() bordersChange = new EventEmitter<boolean>();
  @Output() layerChange = new EventEmitter<string | undefined>();
  @Output() strengthChange = new EventEmitter<number>();

  @ViewChild('stage') private stage?: ElementRef<HTMLElement>;
  @ViewChild('landCanvas') private canvas?: ElementRef<HTMLCanvasElement>;

  /** The sizes set by hand, remembered in the browser. */
  layoutSizes: LabLayout = loadLayout();
  private sizeFrom = 0;

  get pictureSize(): number {
    return this.layoutSizes.tile ?? TILE;
  }
  get tileSize(): number {
    return this.pictureSize - (this.mode === 'map' ? MAP_SMALLER : 0);
  }
  get columnW(): number {
    return this.pictureSize + 16;
  }
  /** Side of a picture in the side-by-side table. */
  get bigTile(): number {
    return Math.round(this.pictureSize * 1.65);
  }
  readonly labelW = LABEL_W;
  mode: 'map' | 'time' = 'map';

  items: SignSource[] = [];
  chips: { pattern: string; count: number }[] = [];
  allChips = false;
  /** The patterns every node shows, in the order of the neume table. */
  chosen: string[] = [];
  /** The same, in the order they were picked: the oldest makes room for a fifth. */
  private picked: string[] = [];
  private chosenByHand = false;

  width = 900;
  height = this.layoutSizes.signsH ?? MAP_HEIGHT;
  view: MapView = fitView([], 900, this.height);
  private fitted = false;
  private land: Land = [];
  /** The outline of the layer under the pointer, -1 for none. */
  private hovered = -1;

  years = { from: 900, to: 1500 };
  ticks: { x: number; label: string }[] = [];
  spans: { x: number; w: number; y: number }[] = [];
  nodes: Node[] = [];
  /** Which manuscript of a node is shown, by node. */
  private shownIn = new Map<string, number>();

  /** The manuscripts laid side by side, and why they are together. */
  compare: { title: string; sources: SignSource[] } | null = null;
  /** The sign looked at. */
  detail: { source: SignSource; pattern: string; index: number } | null = null;
  detailView: CropView | null = null;
  period: { from: number; to: number } | null = null;

  private canvases = new Map<string, any[]>();
  /** Pictures kept on this computer for regions that have no IIIF page (collections of screenshots), by source id. */
  private strips = new Map<string, { [regionId: string]: string }>();
  /** The manuscripts whose page list (IIIF manifest) could not be loaded. */
  failedSigles: string[] = [];
  get failedManifests(): number {
    return this.failedSigles.length;
  }
  private tiles = new Map<string, Tile>();
  private drag: { kind: 'pan' | 'period'; x: number; y: number; view: MapView; years: { from: number; to: number } } | null = null;
  private resizeObs?: ResizeObserver;

  constructor(private cdr: ChangeDetectorRef, private zone: NgZone) {}

  ngOnChanges(changes?: SimpleChanges): void {
    // another layer only changes the drawing of the map, not what is shown on it
    if (changes?.['drawnLayer']) this.hovered = -1;
    if (changes?.['drawnPlaces']) this.hoveredSite = null;
    if (changes && !changes['sources'] && !changes['rows']) {
      this.drawLand();
      return;
    }
    this.items = signSources(this.rows, this.sources);
    this.tiles.clear();
    this.chips = patternCounts(this.items);
    const available = new Set(this.chips.map((c) => c.pattern));
    this.picked = this.picked.filter((p) => available.has(p));
    if (!this.chosenByHand || !this.picked.length) this.picked = this.chips.slice(0, MAX_PATTERNS).map((c) => c.pattern);
    this.order();
    if (this.compare) this.compare = { ...this.compare, sources: this.compare.sources.filter((s) => this.items.some((i) => i.id === s.id)) };
    this.detail = null;
    if (!this.fitted && this.items.length) this.fit();
    void this.loadManifests();
    this.layout();
  }

  ngAfterViewInit(): void {
    this.resizeObs = new ResizeObserver(() => this.zone.run(() => this.onResize()));
    if (this.stage) this.resizeObs.observe(this.stage.nativeElement);
    void loadLand().then((land) => { this.land = land; this.drawLand(); });
    setTimeout(() => this.onResize());
  }

  ngOnDestroy(): void {
    this.resizeObs?.disconnect();
  }

  // ---------------------------------------------------------------- what is shown

  get placedCount(): number {
    return this.items.filter((s) => (this.mode === 'map' ? s.place : s.date)).length;
  }

  get visibleChips(): { pattern: string; count: number }[] {
    return this.allChips ? this.chips : this.chips.filter((c, i) => i < CHIPS || this.chosen.includes(c.pattern));
  }

  setMode(mode: 'map' | 'time'): void {
    this.mode = mode;
    this.compare = null;
    this.period = null;
    this.detail = null;
    this.layout();
    // the canvas of the map exists again only after this pass
    setTimeout(() => this.onResize());
  }

  togglePattern(pattern: string): void {
    if (this.picked.includes(pattern)) {
      if (this.picked.length === 1) return;
      this.picked = this.picked.filter((p) => p !== pattern);
    } else {
      this.picked = [...this.picked.slice(this.picked.length >= MAX_PATTERNS ? 1 : 0), pattern];
    }
    this.chosenByHand = true;
    this.order();
    this.layout();
  }

  private order(): void {
    this.chosen = [...this.picked].sort((a, b) => compareForTable(a, b));
  }

  shownSource(node: Node): SignSource {
    return node.sources[(this.shownIn.get(node.key) ?? 0) % node.sources.length];
  }

  position(node: Node): number {
    return ((this.shownIn.get(node.key) ?? 0) % node.sources.length) + 1;
  }

  step(node: Node, by: number): void {
    const n = node.sources.length;
    this.shownIn.set(node.key, ((this.shownIn.get(node.key) ?? 0) + by + n) % n);
  }

  yearText(s: SignSource): string {
    if (!s.date) return 'no date';
    return s.date.coreFrom === s.date.coreTo ? String(s.date.coreFrom) : `${s.date.coreFrom}–${s.date.coreTo}`;
  }

  placeText(s: SignSource): string {
    return s.place ? describePlace(s.place) : s.placeText || 'no place';
  }

  dateText(s: SignSource): string {
    return s.date ? describeDate(s.date) : s.dateText || 'no date';
  }

  tile(source: SignSource, pattern: string): Tile {
    const key = `${source.id}\n${pattern}`;
    let t = this.tiles.get(key);
    if (!t) {
      // the first sign of the pattern whose page is known: one whose page cannot be found must not blank the tile
      const list = source.signs.get(pattern) ?? [];
      let sample: SignSample | null = null;
      let view: CropView | null = null;
      for (const candidate of list) {
        const v = this.viewOf(source, candidate);
        if (v) { sample = candidate; view = v; break; }
      }
      t = { sample: sample ?? list[0] ?? null, view, unplaced: !view && list.length > 0 };
      this.tiles.set(key, t);
    }
    return t;
  }

  private viewOf(source: SignSource, sample: SignSample): CropView | null {
    // a line made from a screenshot: the picture is the page; it is shown whole, not cut to a square
    const strip = this.strips.get(source.id)?.[sample.region.id];
    if (strip) return { background: { image: strip, size: 'contain', position: 'center' }, aspect: null, marks: [] };
    const page = pageImageOf(sample.region, this.canvases.get(source.manifestUrl) ?? []);
    if (!page) return null;
    return cropView(page, squareAround(sample.rect, page.w, page.h), 200);
  }

  private async loadManifests(): Promise<void> {
    // pictures kept on this computer (screenshots): no page list needed for those lines
    await Promise.all(this.items.filter((s) => !this.strips.has(s.id)).map(async (s) => {
      this.strips.set(s.id, await loadStripImages(s.id));
    }));
    // a snippet of a region that names its own image, or that has a picture of its own, needs no manifest
    const hasOwnPicture = (s: SignSource, x: SignSample) => !!x.region.imageId || !!this.strips.get(s.id)?.[x.region.id];
    const wanted = this.items.filter((s) => s.manifestUrl && !this.canvases.has(s.manifestUrl)
      && [...s.signs.values()].some((list) => list.some((x) => !hasOwnPicture(s, x))));
    this.failedSigles = [];
    await Promise.all(wanted.map(async (s) => {
      try {
        this.canvases.set(s.manifestUrl, await manifestCanvases(s.manifestUrl));
      } catch {
        this.failedSigles.push(s.sigle);
      }
    }));
    this.tiles.clear();
    if (this.detail) this.openDetail(this.detail.source, this.detail.pattern, this.detail.index);
    this.cdr.markForCheck();
  }

  // ---------------------------------------------------------------- one sign, many manuscripts

  openDetail(source: SignSource, pattern: string, index = 0): void {
    const list = source.signs.get(pattern);
    if (!list?.length) return;
    const i = ((index % list.length) + list.length) % list.length;
    const sample = list[i];
    this.detail = { source, pattern, index: i };
    const strip = this.strips.get(source.id)?.[sample.region.id];
    const page = strip ? null : pageImageOf(sample.region, this.canvases.get(source.manifestUrl) ?? []);
    if (strip) { this.detailView = { background: { image: strip, size: 'contain', position: 'center' }, aspect: null, marks: [] }; return; }
    this.detailView = page
      ? cropView(page, padRect(sample.rect, 2.5, 1, 14, 0), 640, [{ id: sample.itemId, points: sample.points, strong: true }])
      : null;
  }

  detailSample(): SignSample | null {
    return this.detail ? this.detail.source.signs.get(this.detail.pattern)![this.detail.index] : null;
  }

  openNode(node: Node): void {
    const byDate = [...node.sources].sort((a, b) => (a.date ? middleYear(a.date) : 9999) - (b.date ? middleYear(b.date) : 9999) || a.sigle.localeCompare(b.sigle));
    let title: string;
    if (this.mode === 'map') {
      title = [...new Set(byDate.map((s) => this.placeText(s).replace(/ \(.*/, '')))].slice(0, 3).join(', ');
    } else {
      const years = byDate.map((s) => middleYear(s.date!));
      title = Math.min(...years) === Math.max(...years) ? `around ${years[0]}` : `${Math.min(...years)}–${Math.max(...years)}`;
    }
    this.compare = { title, sources: byDate };
  }

  closeCompare(): void {
    this.compare = null;
    this.period = null;
  }

  // ---------------------------------------------------------------- layout

  private onResize(): void {
    const el = this.stage?.nativeElement;
    if (!el || el.clientWidth <= 0) return;
    this.width = el.clientWidth;
    if (this.mode === 'map') {
      this.view = { ...this.view, width: this.width, height: this.height };
      const c = this.canvas?.nativeElement;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.round(this.width * dpr);
        c.height = Math.round(this.height * dpr);
      }
    }
    this.layout();
    this.cdr.markForCheck();
  }

  /** Puts the map around the places and the time axis around the dates of the manuscripts. */
  fit(): void {
    const places = this.items.filter((s) => s.place).map((s) => ({ lat: s.place!.lat, lon: s.place!.lon }));
    this.view = fitView(places, this.width, this.height, 90);
    const years = this.items.filter((s) => s.date).map((s) => middleYear(s.date!));
    if (years.length) this.years = { from: Math.floor((Math.min(...years) - 30) / 50) * 50, to: Math.ceil((Math.max(...years) + 30) / 50) * 50 };
    this.fitted = places.length > 0;
    this.layout();
  }

  layout(): void {
    if (this.mode === 'map') this.layoutMap();
    else this.layoutTime();
  }

  private layoutMap(): void {
    const placed = this.items.filter((s) => s.place);
    const at = new Map(placed.map((s) => [s.id, project(this.view, s.place!.lat, s.place!.lon)]));
    const groups = cluster(placed, (s) => at.get(s.id)!, NODE_RADIUS)
      .filter((g) => g.x >= 0 && g.y >= 0 && g.x <= this.width && g.y <= this.height)
      .sort((a, b) => b.items.length - a.items.length);
    const cols = Math.min(this.chosen.length, 2);
    const rows = Math.ceil(this.chosen.length / 2);
    const tile = this.tileSize;
    const boxes = placeCards(groups.map((g) => ({
      x: g.x, y: g.y, w: Math.max(cols * (tile + 4) + 10, 94), h: rows * (tile + 17) + 30 + (g.items.length > 1 ? 22 : 0),
    })), this.width, this.height);
    this.nodes = groups.map((g, i) => ({ key: g.items.map((s) => s.id).join(' '), x: g.x, y: g.y, sources: g.items, box: boxes[i] }));
    this.drawLand();
  }

  get timeHeight(): number {
    return this.chosen.length * (this.pictureSize + 8) + 58 + 64;
  }

  get axisY(): number {
    return this.timeHeight - 58;
  }

  private xOfYear(year: number): number {
    return LABEL_W + ((year - this.years.from) / (this.years.to - this.years.from)) * (this.width - LABEL_W - 12);
  }

  private yearAt(x: number): number {
    return Math.round(this.years.from + ((x - LABEL_W) / (this.width - LABEL_W - 12)) * (this.years.to - this.years.from));
  }

  private layoutTime(): void {
    const dated = this.items.filter((s) => s.date
      && middleYear(s.date) >= this.years.from && middleYear(s.date) <= this.years.to);
    this.nodes = columns(dated, (s) => this.xOfYear(middleYear(s.date!)), this.columnW).map((c) => ({
      key: c.items.map((s) => s.id).join(' '), x: c.x, y: this.axisY, sources: c.items,
      box: { left: c.left, top: 4, w: this.columnW, h: this.axisY - 14 },
    }));
    const span = this.years.to - this.years.from;
    const stepSize = [10, 25, 50, 100, 200].find((s) => (s / span) * (this.width - LABEL_W) >= 56) ?? 500;
    this.ticks = [];
    for (let y = Math.ceil(this.years.from / stepSize) * stepSize; y <= this.years.to; y += stepSize) this.ticks.push({ x: this.xOfYear(y), label: String(y) });
    // the likely span of every manuscript, stacked in a few lines under the axis
    this.spans = dated.map((s, i) => {
      const x = this.xOfYear(s.date!.coreFrom);
      return { x, w: Math.max(3, this.xOfYear(s.date!.coreTo) - x), y: this.axisY + 24 + (i % 6) * 5 };
    });
  }

  get periodBox(): { x: number; w: number } | null {
    if (!this.period) return null;
    const x = this.xOfYear(this.period.from);
    return { x, w: Math.max(2, this.xOfYear(this.period.to) - x) };
  }

  /** Where the leader line of a card ends: the point of the card nearest to its node. */
  lineEnd(node: Node): { x: number; y: number } {
    const b = node.box!;
    return { x: Math.min(Math.max(node.x, b.left), b.left + b.w), y: Math.min(Math.max(node.y, b.top), b.top + b.h) };
  }

  // ---------------------------------------------------------------- sizes

  private setSizes(change: LabLayout): void {
    this.layoutSizes = saveLayout(change);
  }

  setPictureSize(size: number | undefined): void {
    this.setSizes({ tile: size === undefined ? undefined : clampSize(size, 32, 96) });
    this.layout();
  }

  startSize(area: HTMLElement): void {
    this.sizeFrom = area.getBoundingClientRect().height;
  }

  sizeMap(by: number | undefined): void {
    this.setSizes({ signsH: by === undefined ? undefined : clampSize(this.sizeFrom + by, 320, 1800) });
    this.height = this.layoutSizes.signsH ?? MAP_HEIGHT;
    this.onResize();
  }

  sizeCompare(by: number | undefined): void {
    this.setSizes({ compareH: by === undefined ? undefined : clampSize(this.sizeFrom + by, 140, 2400) });
  }

  // ---------------------------------------------------------------- pointer

  zoom(factor: number, x?: number, y?: number): void {
    if (this.mode === 'map') {
      const cx = x ?? this.width / 2;
      const cy = y ?? this.height / 2;
      const before = unproject(this.view, cx, cy);
      const next = { ...this.view, worldPx: Math.max(300, Math.min(400000, this.view.worldPx * factor)) };
      const moved = project(next, before.lat, before.lon);
      const centre = unproject(next, this.width / 2 + moved.x - cx, this.height / 2 + moved.y - cy);
      this.view = { ...next, lat: centre.lat, lon: centre.lon };
    } else {
      const year = x === undefined ? (this.years.from + this.years.to) / 2 : this.yearAt(x);
      const share = (year - this.years.from) / (this.years.to - this.years.from);
      const span = Math.max(40, Math.min(1500, (this.years.to - this.years.from) / factor));
      const from = Math.round(year - share * span);
      this.years = { from, to: from + Math.round(span) };
    }
    this.layout();
  }

  onWheel(e: WheelEvent): void {
    e.preventDefault();
    const r = this.stage!.nativeElement.getBoundingClientRect();
    this.zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
  }

  onDown(e: PointerEvent): void {
    if ((e.target as HTMLElement).closest('.sv-card, button')) return;
    const r = this.stage!.nativeElement.getBoundingClientRect();
    const period = this.mode === 'time' && e.clientY - r.top >= this.axisY - 8;
    this.drag = { kind: period ? 'period' : 'pan', x: e.clientX, y: e.clientY, view: this.view, years: this.years };
    if (period) this.period = { from: this.yearAt(e.clientX - r.left), to: this.yearAt(e.clientX - r.left) };
    this.stage!.nativeElement.setPointerCapture(e.pointerId);
  }

  /** Names the outline under the pointer; `null` when the pointer has left the map. */
  hover(e: PointerEvent | null): void {
    let found = -1;
    let site: PlacedSite | null = null;
    if (e && this.mode === 'map' && this.stage) {
      const r = this.stage.nativeElement.getBoundingClientRect();
      if (this.drawnPlaces) site = siteAt(this.siteMarks, e.clientX - r.left, e.clientY - r.top);
      if (this.drawnLayer) {
        const g = unproject(this.view, e.clientX - r.left, e.clientY - r.top);
        found = outlineAt(this.drawnLayer.outlines, g.lat, g.lon);
      }
    }
    if (found === this.hovered && site?.site === this.hoveredSite?.site) return;
    this.hovered = found;
    this.hoveredSite = site;
    this.drawLand();
  }

  onMove(e: PointerEvent): void {
    this.hover(e);
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'period') {
      const r = this.stage!.nativeElement.getBoundingClientRect();
      const a = this.yearAt(d.x - r.left);
      const b = this.yearAt(e.clientX - r.left);
      this.period = { from: Math.min(a, b), to: Math.max(a, b) };
      return;
    }
    if (this.mode === 'map') {
      const centre = unproject(d.view, this.width / 2 - (e.clientX - d.x), this.height / 2 - (e.clientY - d.y));
      this.view = { ...d.view, lat: centre.lat, lon: centre.lon };
    } else {
      const dy = ((e.clientX - d.x) / (this.width - LABEL_W - 12)) * (d.years.to - d.years.from);
      this.years = { from: Math.round(d.years.from - dy), to: Math.round(d.years.to - dy) };
    }
    this.layout();
  }

  onUp(): void {
    const d = this.drag;
    this.drag = null;
    if (d?.kind !== 'period' || !this.period) return;
    const { from, to } = this.period;
    if (to - from < 3) { this.period = null; return; }
    const inside = this.items.filter((s) => s.date && s.date.coreFrom <= to && s.date.coreTo >= from)
      .sort((a, b) => middleYear(a.date!) - middleYear(b.date!) || a.sigle.localeCompare(b.sigle));
    this.compare = { title: `${from}–${to}`, sources: inside };
  }

  private drawLand(): void {
    const c = this.canvas?.nativeElement;
    if (c && this.mode === 'map') {
      this.siteMarks = drawLand(c, this.view, this.land, {
        layer: this.drawnLayer, hovered: this.hovered, borders: this.borders, places: this.drawnPlaces,
      });
    }
  }

  /** Kilometres that 100 pixels stand for, in the middle of the map. */
  get scaleKm(): number {
    return Math.round(100 / pixelsPerKm(this.view, this.view.lat));
  }
}