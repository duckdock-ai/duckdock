import { existsSync, statSync } from 'node:fs';
import { extname, isAbsolute, resolve, sep } from 'node:path';
import { isNode, textOf, type JsonNode } from '../platform/jsonish.shared.js';

export interface Described {
  author: string; homepage: string; repository: string; license: string; keywords: string[];
  logo: string; brandColor: string; longDescription: string; screenshots: string[];
}

export const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif' };
const ALLOWED_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'user-images.githubusercontent.com', 'avatars.githubusercontent.com']);
const COLOR = /^#[0-9a-f]{3,8}$/i;
const MAX_KEYWORDS = 8;
const MAX_SCREENSHOTS = 6;
export const LOCAL_IMAGE = 'file:';

const text = textOf;
const urlOf = (value: unknown): string => (typeof value === 'string' ? value : isNode(value) ? text(value.url) : '');
const webUrl = (value: string): string => {
  const plain = value.replace(/^git\+/, '').replace(/\.git$/, '');
  try { const url = new URL(plain); return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : ''; } catch { return ''; }
};

function imageOf(value: unknown): string {
  const given = text(value);
  if (!given) return '';
  try {
    const url = new URL(given);
    return url.protocol === 'https:' && ALLOWED_HOSTS.has(url.hostname) ? url.toString() : '';
  } catch {
    return IMAGE_TYPES[extname(given).toLowerCase()] && !isAbsolute(given) ? `${LOCAL_IMAGE}${given.replace(/^\.\//, '')}` : '';
  }
}

export function describedOf(...nodes: (JsonNode | null | undefined)[]): Described {
  const pick = (read: (node: JsonNode) => string): string => nodes.map((node) => (node ? read(node) : '')).find(Boolean) ?? '';
  const face = (node: JsonNode): JsonNode => (isNode(node.interface) ? node.interface : {});
  const author = pick((node) => (isNode(node.author) ? text(node.author.name) : text(node.author)) || text(face(node).developerName));
  const keywords = nodes.flatMap((node) => (node && Array.isArray(node.keywords) ? node.keywords.filter((one): one is string => typeof one === 'string') : node && Array.isArray(node.tags) ? node.tags.filter((one): one is string => typeof one === 'string') : []));
  const screenshots = nodes.flatMap((node) => (node && Array.isArray(face(node).screenshots) ? (face(node).screenshots as unknown[]).map(imageOf).filter(Boolean) : []));
  const brand = pick((node) => text(face(node).brandColor));
  return {
    author,
    homepage: webUrl(pick((node) => text(node.homepage) || text(face(node).websiteURL) || text(node.docs_url))),
    repository: webUrl(pick((node) => urlOf(node.repository) || text(node.repo))),
    license: pick((node) => text(node.license)),
    keywords: [...new Set(keywords)].slice(0, MAX_KEYWORDS),
    logo: pick((node) => imageOf(node.logo) || imageOf(face(node).logo) || imageOf(face(node).composerIcon) || imageOf(node.icon)),
    brandColor: COLOR.test(brand) ? brand : '',
    longDescription: pick((node) => text(face(node).longDescription)),
    screenshots: screenshots.slice(0, MAX_SCREENSHOTS),
  };
}

export function localImage(folder: string, path: string): string | null {
  if (!IMAGE_TYPES[extname(path).toLowerCase()]) return null;
  const root = resolve(folder);
  const wanted = resolve(root, path);
  return wanted.startsWith(root + sep) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : null;
}
