/// <reference lib="webworker" />

/**
 * Draws chants as SVG pictures off the main thread. The dataset edition starts one of these workers per processor core and feeds each with chants;
 * the drawing is the one of the PDF export (`renderChantSvg`, `src/app/print/chant-svg.ts`), which needs no DOM.
 *
 * Messages in:  `{ kind: 'init', assetBase }` once, then `{ kind: 'draw', id, job }` with `job` = { root, document, source, settings }.
 * Messages out: `{ kind: 'drawn', id, svg }` or `{ kind: 'failed', id, error }`.
 */
import { renderChantSvg } from '../print/chant-svg';

let assetBase = '';
const nativeFetch = self.fetch.bind(self);
// The fonts are fetched by a relative URL ("assets/font/…"); a worker resolves it against its own script, so the page's base is added here.
(self as any).fetch = (input: any, init?: any) => nativeFetch(typeof input === 'string' && !/^[a-z]+:/i.test(input) ? assetBase + input : input, init);

addEventListener('message', async ({ data }: MessageEvent) => {
  if (data.kind === 'init') { assetBase = data.assetBase; return; }
  if (data.kind !== 'draw') return;
  const { id, job } = data;
  try {
    const out = await renderChantSvg({ document: job.document, cont: job.root, source: job.source, sigle: job.source?.quellensigle || '' }, { settings: job.settings });
    postMessage({ kind: 'drawn', id, svg: out.svg });
  } catch (e: any) {
    postMessage({ kind: 'failed', id, error: String(e?.message ?? e) });
  }
});
