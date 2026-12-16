import { Component, EventEmitter, HostBinding, HostListener, Input, Output } from '@angular/core';

/**
 * A bar between two areas that sets a size: drag it, or focus it and use the arrow keys. `sizeStart` is sent when
 * a drag begins (the owner notes the size then), `sizeBy` with the distance since that start, `sizeReset` on a
 * double click.
 */
@Component({
  selector: 'app-size-handle',
  template: '<span></span>',
  styles: [`
    :host { display: flex; align-items: center; justify-content: center; touch-action: none; }
    :host(.x) { cursor: col-resize; width: 12px; align-self: stretch; }
    :host(.y) { cursor: row-resize; height: 12px; }
    :host:hover, :host:focus-visible { background: #f2f2f2; }
    span { display: block; background: #bdbdbd; }
    :host(.x) span { width: 4px; height: 36px; }
    :host(.y) span { width: 36px; height: 4px; }
  `],
  host: { role: 'separator', tabindex: '0', title: 'Drag to resize; double click to reset' },
})
export class SizeHandleComponent {
  /** `x`: a vertical bar that sets a width. `y`: a horizontal bar that sets a height. */
  @Input() axis: 'x' | 'y' = 'y';
  @Output() sizeStart = new EventEmitter<void>();
  @Output() sizeBy = new EventEmitter<number>();
  @Output() sizeReset = new EventEmitter<void>();

  private from: number | null = null;

  @HostBinding('class.x') get isX(): boolean { return this.axis === 'x'; }
  @HostBinding('class.y') get isY(): boolean { return this.axis === 'y'; }
  @HostBinding('attr.aria-orientation') get orientation(): string { return this.axis === 'x' ? 'vertical' : 'horizontal'; }

  @HostListener('pointerdown', ['$event'])
  down(e: PointerEvent): void {
    e.preventDefault();
    this.from = this.axis === 'x' ? e.clientX : e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.sizeStart.emit();
  }

  @HostListener('pointermove', ['$event'])
  move(e: PointerEvent): void {
    if (this.from !== null) this.sizeBy.emit((this.axis === 'x' ? e.clientX : e.clientY) - this.from);
  }

  @HostListener('pointerup')
  @HostListener('pointercancel')
  up(): void {
    this.from = null;
  }

  @HostListener('dblclick')
  reset(): void {
    this.sizeReset.emit();
  }

  @HostListener('keydown', ['$event'])
  key(e: KeyboardEvent): void {
    const step: Record<string, number> = this.axis === 'x' ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: -24, ArrowDown: 24 };
    const by = step[e.key];
    if (by === undefined) return;
    e.preventDefault();
    this.sizeStart.emit();
    this.sizeBy.emit(by);
  }
}
