import { z } from 'zod';
import { declared } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';

export const FETCH_TIMEOUT_MS = 30_000;
export const PAGE_CHARS = 50_000;
export const FETCH_BYTES = 5_242_880;
const REDIRECT_FIRST = 300;
const REDIRECT_LAST = 399;
const HEX = 16;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const DROPPED = /<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi;
const KEPT_BLOCK = '\u0000';

const decoded = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
  if (name.startsWith('#x') || name.startsWith('#X')) return String.fromCodePoint(Number.parseInt(name.slice(2), HEX));
  if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)));
  return ENTITIES[name.toLowerCase()] ?? whole;
});
const TAG = /<[^>]+>/g;
function removedFully(text: string, pattern: RegExp): string {
  let before = text;
  let after = text.replace(pattern, '');
  while (after !== before) { before = after; after = after.replace(pattern, ''); }
  return after;
}
const bare = (html: string) => decoded(removedFully(html, TAG));
const linked = (href: string, base: string | undefined) => (base && URL.canParse(href, base) ? new URL(href, base).href : href);

export function pageText(html: string, base?: string): string {
  const blocks: string[] = [];
  const keep = (text: string) => `${KEPT_BLOCK}${blocks.push(text) - 1}${KEPT_BLOCK}`;
  const marked = removedFully(html, DROPPED)
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, code: string) => `\n\n${keep(`\`\`\`\n${bare(code).replace(/^\n+|\n+$/g, '')}\n\`\`\``)}\n\n`)
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => `\n\n${'#'.repeat(Number(level))} ${inner}\n\n`)
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => (bare(inner).trim() ? `[${inner}](${linked(decoded(href), base)})` : ''))
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => `\`${inner}\``)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, inner: string) => `**${inner}**`)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<(br|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<\/?(p|div|ul|ol|table|section|article|header|footer|nav|main|aside|blockquote|figure|form|dl|dt|dd)\b[^>]*>/gi, '\n\n');
  return removedFully(marked, TAG)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity) => decoded(entity))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(new RegExp(`${KEPT_BLOCK}(\\d+)${KEPT_BLOCK}`, 'g'), (_, at: string) => blocks[Number(at)] ?? '')
    .trim();
}

async function bodyOf(response: Response): Promise<{ text: string; cut: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: '', cut: false };
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    chunks.push(read.value);
    bytes += read.value.byteLength;
    if (bytes >= FETCH_BYTES) { await reader.cancel(); return { text: new TextDecoder().decode(Buffer.concat(chunks).subarray(0, FETCH_BYTES)), cut: true }; }
  }
  return { text: new TextDecoder().decode(Buffer.concat(chunks)), cut: false };
}

const fetchInput = z.object({
  url: z.string().url().describe('The full http or https address to read'),
});

async function fetched(url: string, through: string | null, signal: AbortSignal): Promise<ToolAnswer> {
  const response = await fetch(url, { redirect: 'manual', ...(through ? { proxy: through } : {}), signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
  if (response.status >= REDIRECT_FIRST && response.status <= REDIRECT_LAST) {
    const to = response.headers.get('location');
    return { text: to ? `The page moved to ${new URL(to, url).href}. Call WebFetch with that address to read it.` : `The page answered ${response.status} without an address.`, isError: !to };
  }
  const type = response.headers.get('content-type') ?? '';
  const body = await bodyOf(response);
  const text = type.includes('html') ? pageText(body.text, url) : body.text;
  const shown = text.length > PAGE_CHARS ? `${text.slice(0, PAGE_CHARS)}\n\n(The page is ${text.length} characters; the rest is not shown.)` : text;
  const cut = body.cut ? `${shown}\n\n(The download is larger; only the first ${FETCH_BYTES} bytes were read.)` : shown;
  return response.ok ? { text: cut || '(empty page)' } : { text: `The page answered ${response.status}.\n${cut}`, isError: true };
}

export const webFetchTool = (through: string | null = null): LoopTool => ({
  name: 'WebFetch', parallel: true, input: fetchInput, inputSchema: declared(fetchInput),
  description: `Read a web page or a plain text address and get its text (HTML becomes Markdown with headings, links, lists and code; at most ${PAGE_CHARS} characters). Only the addresses the project allows can be reached. A redirect is not followed: you get the new address and decide.`,
  run: (raw, signal) => fetched(fetchInput.parse(raw).url, through, signal),
});
