import type { DocumentParser, ParsedDocument, Skipped } from './documentShapes.shared.js';
import { decodeEntities } from './xmlText.js';

const LEFT_OUT = new Set(['script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'head', 'button', 'select', 'nav']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'blockquote', 'figure', 'figcaption', 'form', 'fieldset', 'details', 'summary', 'dl', 'dt', 'dd', 'ul', 'ol', 'table', 'address', 'hr']);
const HEADINGS: Readonly<Record<string, string>> = { h1: '#', h2: '##', h3: '###', h4: '####', h5: '#####', h6: '######' };
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden/i;
const FENCE = '```';

interface Writer { out: string[]; skip: number; pre: number; row: string[] | null; rows: number; title: string; inTitle: boolean; hidden: number; outside: number }
const newWriter = (): Writer => ({ out: [], skip: 0, pre: 0, row: null, rows: 0, title: '', inTitle: false, hidden: 0, outside: 0 });

const isHidden = (el: HTMLRewriterTypes.Element) => el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || HIDDEN_STYLE.test(el.getAttribute('style') ?? '');
const write = (w: Writer, text: string) => { if (w.row) { const last = w.row.length - 1; w.row[last] = `${w.row[last] ?? ''}${text}`; } else w.out.push(text); };
const ended = (el: HTMLRewriterTypes.Element, then: () => void) => { if (el.canHaveContent) el.onEndTag(then); };

function skipped(w: Writer, el: HTMLRewriterTypes.Element, tag: string): boolean {
  if (w.skip) { ended(el, () => { w.skip--; }); w.skip++; return true; }
  if (!LEFT_OUT.has(tag) && !isHidden(el)) return false;
  if (isHidden(el)) w.hidden++;
  w.skip++;
  ended(el, () => { w.skip--; });
  return true;
}

function tableCell(w: Writer, el: HTMLRewriterTypes.Element, tag: string): boolean {
  if (tag === 'tr') {
    w.row = [];
    ended(el, () => {
      const cells = (w.row ?? []).map((c) => c.replace(/\s+/g, ' ').replaceAll('|', '\\|').trim());
      w.row = null;
      w.out.push(`\n| ${cells.join(' | ')} |${w.rows === 0 ? `\n|${' --- |'.repeat(cells.length)}` : ''}`);
      w.rows++;
    });
    return true;
  }
  if ((tag === 'td' || tag === 'th') && w.row) { w.row.push(''); return true; }
  if (tag === 'table') { w.rows = 0; w.out.push('\n\n'); ended(el, () => { w.out.push('\n\n'); }); return true; }
  return false;
}

function element(w: Writer, el: HTMLRewriterTypes.Element): void {
  const tag = el.tagName.toLowerCase();
  if (tag === 'title') { w.inTitle = true; ended(el, () => { w.inTitle = false; }); return; }
  if (skipped(w, el, tag) || tableCell(w, el, tag)) return;
  const heading = HEADINGS[tag];
  if (heading) { write(w, `\n\n${heading} `); ended(el, () => { write(w, '\n\n'); }); return; }
  if (tag === 'pre') { w.pre++; write(w, `\n\n${FENCE}\n`); ended(el, () => { w.pre--; write(w, `\n${FENCE}\n\n`); }); return; }
  if (tag === 'code' && !w.pre) { write(w, '`'); ended(el, () => { write(w, '`'); }); return; }
  if (tag === 'li') { write(w, '\n- '); return; }
  if (tag === 'br') { write(w, '\n'); return; }
  if (tag === 'img') { const alt = el.getAttribute('alt')?.trim(); w.outside++; if (alt) write(w, ` (picture: ${alt}) `); return; }
  if (BLOCKS.has(tag)) { write(w, '\n\n'); ended(el, () => { write(w, '\n\n'); }); }
}

function text(w: Writer, chunk: string): void {
  if (w.inTitle) { w.title += decodeEntities(chunk); return; }
  if (w.skip || !chunk) return;
  const decoded = decodeEntities(chunk);
  write(w, w.pre ? decoded : decoded.replace(/\s+/g, ' '));
}

const tidy = (markdown: string) => markdown.split('\n').map((line) => line.replace(/[ \t]+$/g, '').replace(/^ +(?=\S)/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

async function htmlText(bytes: Uint8Array, name: string): Promise<ParsedDocument> {
  const w = newWriter();
  await new HTMLRewriter().on('*', { element: (el) => element(w, el) }).onDocument({ text: (t) => text(w, t.text) }).transform(new Response(new Uint8Array(bytes))).arrayBuffer();
  const body = tidy(w.out.join(''));
  const title = w.title.replace(/\s+/g, ' ').trim();
  const where = { at: 'document' as const, n: 0, name };
  const skippedHere: Skipped[] = [...(w.hidden ? [{ where, why: 'hidden' as const }] : []), ...(w.outside ? [{ where, why: 'outside' as const }] : [])];
  return { kind: 'markdown', text: title && !body.startsWith('# ') ? `# ${title}\n\n${body}` : body, skipped: skippedHere };
}
export const htmlParser: DocumentParser = { id: 'html', name: 'HTML pages', extensions: ['.html', '.htm'], mimeTypes: ['text/html'], parse: htmlText };
