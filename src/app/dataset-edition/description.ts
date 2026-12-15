/**
 * The description of a source for its page: Markdown as XHTML.
 *
 * What it is for: port of `markdown_html` and `description_page_html` of `src/cmhub/dataset.py` (repository CM-hub). It works on the Markdown block tree of
 * the print code (`src/app/print/markdown.ts`), so it needs no DOM and runs in a Web Worker. Links are kept as they are; nothing is rewritten to a website.
 */
import { MdBlock, MdInline, parseMarkdown, safeHref } from '../print/markdown';
import { esc } from './site-pages';


function inlines(ins: MdInline[]): string {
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
    if (safe) return `<a href="${esc(safe)}">${h}</a>`;
    return h;
  }).join('');
}

function blocks(bs: MdBlock[], shift: number): string {
  return bs.map(b => {
    switch (b.kind) {
      case 'heading': { const l = Math.min(6, b.level + shift); return `<h${l}>${inlines(b.inlines)}</h${l}>`; }
      case 'paragraph': return `<p>${inlines(b.inlines)}</p>`;
      case 'quote': return `<blockquote>${blocks(b.blocks, shift)}</blockquote>`;
      case 'code': return `<pre><code>${esc(b.text)}</code></pre>`;
      case 'rule': return '<hr/>';
      case 'image': return `<p><em>[image: ${esc(b.alt || b.src.slice(0, 40))}]</em></p>`;
      case 'table': {
        const cell = (tag: string, c: MdInline[], k: number, row: MdInline[][]) => `<${tag}${b.align[k] ? ` style="text-align:${b.align[k]}"` : ''}>${inlines(c)}</${tag}>`;
        return `<table><thead><tr>${b.head.map((c, k) => cell('th', c, k, b.head)).join('')}</tr></thead>`
          + `<tbody>${b.rows.map(r => `<tr>${r.map((c, k) => cell('td', c, k, r)).join('')}</tr>`).join('')}</tbody></table>`;
      }
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        return `<${tag}${b.ordered && b.start !== 1 ? ` start="${b.start}"` : ''}>${b.items.map(it => `<li>${inlines(it.inlines)}${blocks(it.blocks, shift)}</li>`).join('')}</${tag}>`;
      }
    }
  }).join('');
}

/** The description of a source as the HTML of its page (inside a `div.description`); '' if there is none. The headings sit below the h2 "Description". */
export function descriptionHtml(markdown: string): string {
  if (!markdown.trim()) return '';
  return `<div class="description">${blocks(parseMarkdown(markdown), 2)}</div>`;
}
