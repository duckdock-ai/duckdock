import { z } from 'zod';
import { declared } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';

export const FETCH_TIMEOUT_MS = 30_000;
export const PAGE_CHARS = 50_000;
const REDIRECT_FIRST = 300;
const REDIRECT_LAST = 399;
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e] ?? e)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

const fetchInput = z.object({
  url: z.string().url().describe('The full http or https address to read'),
});

async function fetched(url: string, signal: AbortSignal): Promise<ToolAnswer> {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
  if (response.status >= REDIRECT_FIRST && response.status <= REDIRECT_LAST) {
    const to = response.headers.get('location');
    return { text: to ? `The page moved to ${new URL(to, url).href}. Call WebFetch with that address to read it.` : `The page answered ${response.status} without an address.`, isError: !to };
  }
  const type = response.headers.get('content-type') ?? '';
  const body = await response.text();
  const text = type.includes('html') ? pageText(body) : body;
  const cut = text.length > PAGE_CHARS ? `${text.slice(0, PAGE_CHARS)}\n\n(The page is ${text.length} characters; the rest is not shown.)` : text;
  return response.ok ? { text: cut || '(empty page)' } : { text: `The page answered ${response.status}.\n${cut}`, isError: true };
}

export const webFetchTool = (): LoopTool => ({
  name: 'WebFetch', parallel: true, input: fetchInput, inputSchema: declared(fetchInput),
  description: `Read a web page or a plain text address and get its text (HTML is reduced to text, at most ${PAGE_CHARS} characters). Only the addresses the project allows can be reached. A redirect is not followed: you get the new address and decide.`,
  run: (raw, signal) => fetched(fetchInput.parse(raw).url, signal),
});
