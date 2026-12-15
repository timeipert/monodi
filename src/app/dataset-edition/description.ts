/**
 * The description of a source for its page: Markdown as XHTML, with the links to corpus-monodicum.de turned into links inside the dataset.
 *
 * What it is for: port of `markdown_html`, `DescriptionLinks` and `description_page_html` of `src/cmhub/dataset.py` (repository CM-hub). It works on the
 * Markdown block tree of the print code (`src/app/print/markdown.ts`), so it needs no DOM and runs in a Web Worker. Descriptions that exist only as
 * HTML on the website (the olyro/data repository) are not available in the browser; the Markdown description (`beschreibung`) is rendered instead.
 */
import { MdBlock, MdInline, parseMarkdown, safeHref } from '../print/markdown';
import { CM_DOCUMENT_PATTERN, esc, folioRange, href, partSlug, searchPart } from './site-pages';

/** A part of a book that the content table of a description names. */
export interface DescriptionPart { slug: string; folios: string; label: string; range: [number, number]; online: string }

/** Turns links of a description to corpus-monodicum.de into links of the dataset. `chantPages`: lower-case document UUID → [source folder, chant folder]. */
export class DescriptionLinks {
  readonly parts = new Map<string, DescriptionPart>();
  rewritten = 0;
  constructor(private sid: string, private siglum: string, private chantPages: Map<string, [string, string]>) {}

  /** The path inside the dataset (relative to the page of the source) or null to keep the link. */
  rewrite(url: string, text: string, context: string): string | null {
    url = url.trim();
    const m = CM_DOCUMENT_PATTERN.exec(url);
    if (m) {
      const target = this.chantPages.get(m[1].toLowerCase());
      if (!target) return null;
      this.rewritten++;
      const [other, dname] = target;
      return other === this.sid ? `documents/${dname}/index.html` : `../${other}/documents/${dname}/index.html`;
    }
    const found = searchPart(url);
    if (!found || normSiglum(found[0]) !== normSiglum(this.siglum)) return null;
    const span = folioRange(found[1]);
    if (!span) return null;
    const slug = partSlug(found[1]);
    if (!this.parts.has(slug)) {
      const label = text && context.startsWith(text) ? context.replace(text, '').trim().replace(/^[ :–-]+|[ :–-]+$/g, '') : context;
      this.parts.set(slug, { slug, folios: found[1].trim().replace(/\s*-\s*/g, '–'), label, range: span, online: url });
    }
    this.rewritten++;
    return `contents/${slug}/index.html`;
  }
}

export function normSiglum(s: string): string { return s.normalize('NFC').replace(/[\s_]+/g, ' ').trim().toLowerCase(); }

type Rewriter = (url: string, text: string, context: string) => string | null;

function plain(ins: MdInline[]): string { return ins.map(i => i.img ? i.img.alt : i.t).join(''); }

function inlines(ins: MdInline[], context: string, rewrite?: Rewriter): string {
  return ins.map(x => {
    if (x.img) return esc(x.img.alt);
    if (x.t === '\n' && !x.bold && !x.italic && !x.code) return '<br/>';
    let h = esc(x.t);
    if (x.sc) h = `<span class="md-sc">${h}</span>`;
    if (x.sup) h = `<sup>${h}</sup>`;
    if (x.code) h = `<code>${h}</code>`;
    if (x.italic) h = `<em>${h}</em>`;
    if (x.bold) h = `<strong>${h}</strong>`;
    const safe = x.href ? safeHref(x.href) : null;
    if (safe) {
      const inside = rewrite?.(safe, x.t, context) ?? null;
      if (inside) return `<a href="${esc(href(inside))}">${h}</a><a class="online" href="${esc(safe)}" aria-label="${esc((x.t || 'link') + ' on corpus-monodicum.de')}" title="on corpus-monodicum.de">↗</a>`;
      return `<a href="${esc(safe)}">${h}</a>`;
    }
    return h;
  }).join('');
}

function blocks(bs: MdBlock[], shift: number, rewrite?: Rewriter): string {
  return bs.map(b => {
    switch (b.kind) {
      case 'heading': { const l = Math.min(6, b.level + shift); return `<h${l}>${inlines(b.inlines, plain(b.inlines), rewrite)}</h${l}>`; }
      case 'paragraph': return `<p>${inlines(b.inlines, plain(b.inlines), rewrite)}</p>`;
      case 'quote': return `<blockquote>${blocks(b.blocks, shift, rewrite)}</blockquote>`;
      case 'code': return `<pre><code>${esc(b.text)}</code></pre>`;
      case 'rule': return '<hr/>';
      case 'image': return `<p><em>[image: ${esc(b.alt || b.src.slice(0, 40))}]</em></p>`;
      case 'table': {
        const cell = (tag: string, c: MdInline[], k: number, row: MdInline[][]) => `<${tag}${b.align[k] ? ` style="text-align:${b.align[k]}"` : ''}>${inlines(c, row.map(plain).join(' '), rewrite)}</${tag}>`;
        return `<table><thead><tr>${b.head.map((c, k) => cell('th', c, k, b.head)).join('')}</tr></thead>`
          + `<tbody>${b.rows.map(r => `<tr>${r.map((c, k) => cell('td', c, k, r)).join('')}</tr>`).join('')}</tbody></table>`;
      }
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        return `<${tag}${b.ordered && b.start !== 1 ? ` start="${b.start}"` : ''}>${b.items.map(it => `<li>${inlines(it.inlines, plain(it.inlines), rewrite)}${blocks(it.blocks, shift, rewrite)}</li>`).join('')}</${tag}>`;
      }
    }
  }).join('');
}

/** The description of a source as the HTML of its page (inside a `div.description`); '' if there is none. The headings sit below the h2 "Description". */
export function descriptionHtml(markdown: string, rewrite?: Rewriter): string {
  if (!markdown.trim()) return '';
  return `<div class="description">${blocks(parseMarkdown(markdown), 2, rewrite)}</div>`;
}
