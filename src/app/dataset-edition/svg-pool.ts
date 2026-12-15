/**
 * A pool of Web Workers that draw chants as SVG (`svg.worker.ts`). `draw` returns a promise per chant; at most one chant per worker is drawn at a time,
 * the others wait in a queue, so the page can hand over the whole list and read the results in order.
 */
export interface SvgJob { root: unknown; document: unknown; source: unknown; settings?: Record<string, unknown> | null }

export class SvgPool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: { id: number; job: SvgJob }[] = [];
  private readonly waiting = new Map<number, { resolve: (svg: string | null) => void; worker?: Worker }>();
  private next = 1;
  /** Chants that could not be drawn, with the reason. */
  readonly failures: string[] = [];

  /** `size`: number of workers; defaults to the processor cores minus one for the page, at most 8. */
  constructor(size = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))) {
    const assetBase = new URL('.', document.baseURI).href;
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./svg.worker', import.meta.url), { type: 'module' });
      w.postMessage({ kind: 'init', assetBase });
      w.onmessage = ({ data }: MessageEvent) => {
        const entry = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.kind === 'failed') this.failures.push(data.error);
        entry?.resolve(data.kind === 'drawn' ? data.svg : null);
        this.idle.push(w);
        this.pump();
      };
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  get size(): number { return this.workers.length; }

  /** The SVG of a chant, or null if it could not be drawn. */
  draw(job: SvgJob): Promise<string | null> {
    return new Promise(resolve => {
      const id = this.next++;
      this.waiting.set(id, { resolve });
      this.queue.push({ id, job });
      this.pump();
    });
  }

  private pump(): void {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop()!, { id, job } = this.queue.shift()!;
      w.postMessage({ kind: 'draw', id, job });
    }
  }

  close(): void { this.workers.forEach(w => w.terminate()); }
}
