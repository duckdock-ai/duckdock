export const UI_SCHEME = 'ui://';
export const APP_MIME = 'text/html';
export const APP_PROTOCOL = '2026-01-26';
export const LEGACY_RESOURCE_KEY = 'ui/resourceUri';

export interface AppCsp { connectDomains: string[]; resourceDomains: string[]; frameDomains: string[]; baseUriDomains: string[] }
export interface ToolApp { uri: string; html: string; csp: AppCsp; input: unknown; result: unknown }
export interface ShownApp { src: string; uri: string; csp: AppCsp; input: unknown; result: unknown }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const SOURCE = /^(?:https?|wss?):\/\/[a-z0-9.*-]+(?::\d+)?(?:\/[^\s;,'"]*)?$/i;
const sources = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string' && SOURCE.test(one)) : []);

export const NO_CSP: AppCsp = { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] };

export function uiResourceOf(meta: unknown): string | null {
  if (!isRecord(meta)) return null;
  const ui = isRecord(meta.ui) ? meta.ui.resourceUri : undefined;
  const uri = typeof ui === 'string' ? ui : meta[LEGACY_RESOURCE_KEY];
  return typeof uri === 'string' && uri.startsWith(UI_SCHEME) ? uri : null;
}

export function cspOf(meta: unknown): AppCsp {
  const ui = isRecord(meta) && isRecord(meta.ui) ? meta.ui : {};
  const csp = isRecord(ui.csp) ? ui.csp : {};
  return { connectDomains: sources(csp.connectDomains), resourceDomains: sources(csp.resourceDomains), frameDomains: sources(csp.frameDomains), baseUriDomains: sources(csp.baseUriDomains) };
}

const listed = (fixed: string[], domains: string[]): string => [...fixed, ...domains].join(' ') || "'none'";

export function appPolicy(csp: AppCsp): string {
  return [
    "default-src 'none'",
    `script-src ${listed(["'unsafe-inline'"], csp.resourceDomains)}`,
    `style-src ${listed(["'unsafe-inline'"], csp.resourceDomains)}`,
    `img-src ${listed(['data:', 'blob:'], csp.resourceDomains)}`,
    `font-src ${listed(['data:'], csp.resourceDomains)}`,
    `media-src ${listed(['data:', 'blob:'], csp.resourceDomains)}`,
    `connect-src ${listed([], csp.connectDomains)}`,
    `frame-src ${listed([], csp.frameDomains)}`,
    `base-uri ${listed([], csp.baseUriDomains)}`,
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
}

const HEAD = /<head(?:\s[^>]*)?>/i;
const HTML = /<html(?:\s[^>]*)?>/i;
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function withPolicy(html: string, csp: AppCsp): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${escaped(appPolicy(csp))}">`;
  const head = HEAD.exec(html);
  if (head) return `${html.slice(0, head.index + head[0].length)}${meta}${html.slice(head.index + head[0].length)}`;
  const root = HTML.exec(html);
  if (root) return `${html.slice(0, root.index + root[0].length)}<head>${meta}</head>${html.slice(root.index + root[0].length)}`;
  return `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
}

const APP_SRC = /^\/api\/app-views\/[\w-]+\.html$/;
export function shownAppOf(raw: unknown): ShownApp | null {
  if (!isRecord(raw) || typeof raw.src !== 'string' || !APP_SRC.test(raw.src) || typeof raw.uri !== 'string') return null;
  return { src: raw.src, uri: raw.uri, csp: isRecord(raw.csp) ? cspOf({ ui: { csp: raw.csp } }) : NO_CSP, input: raw.input ?? null, result: raw.result ?? null };
}
