import { isNode, textOf, type JsonNode } from '../../platform/jsonish.shared.js';
import { jsonNode, readJson } from '../../platform/stored.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Node = JsonNode;
export type Source =
  | { kind: 'path'; path: string }
  | { kind: 'git'; url: string; ref: string; sha: string; path: string }
  | { kind: 'unsupported'; type: string };
export interface Entry { name: string; description: string; version: string; category: string; source: Source; strict: boolean; manifest: Node }
export interface Marketplace { name: string; owner: string; description: string; root: string; entries: Entry[] }

export const MARKETPLACE_FILES = ['.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json', '.agents/plugins/marketplace.json', '.github/plugin/marketplace.json', '.plugin/marketplace.json'];
const GITHUB = 'https://github.com/';
const OWNER_REPO = /^[\w.-]+\/[\w.-]+$/;

const text = textOf;
export const gitUrl = (repo: string): string => (OWNER_REPO.test(repo) ? `${GITHUB}${repo}.git` : repo);

function sourceOf(raw: unknown, pluginRoot: string): Source {
  if (typeof raw === 'string') {
    const path = raw.startsWith('./') || raw === '.' ? raw : `${pluginRoot ? `${pluginRoot.replace(/\/$/, '')}/` : './'}${raw}`;
    return { kind: 'path', path };
  }
  if (!isNode(raw)) return { kind: 'unsupported', type: 'unknown' };
  const type = text(raw.source) || text(raw.type);
  const pinned = { ref: text(raw.ref), sha: text(raw.sha) };
  if (type === 'github') return { kind: 'git', url: gitUrl(text(raw.repo)), path: text(raw.path), ...pinned };
  if (type === 'url' || type === 'git') return { kind: 'git', url: gitUrl(text(raw.url)), path: text(raw.path), ...pinned };
  if (type === 'git-subdir') return { kind: 'git', url: gitUrl(text(raw.url)), path: text(raw.path), ...pinned };
  if (type === 'local' || type === 'path') return { kind: 'path', path: text(raw.path) };
  return { kind: 'unsupported', type: type || 'unknown' };
}

const MANIFEST_KEYS = new Set(['source', 'strict', 'category', 'tags', 'relevance']);

export function readMarketplace(root: string): Marketplace | null {
  const file = MARKETPLACE_FILES.map((path) => join(root, path)).find((path) => existsSync(path));
  if (!file) return null;
  const raw = readJson(readFileSync(file, 'utf8'), jsonNode);
  if (!raw || !Array.isArray(raw.plugins)) return null;
  const metadata = isNode(raw.metadata) ? raw.metadata : {};
  const pluginRoot = text(metadata.pluginRoot);
  const entries = raw.plugins.filter(isNode).filter((one) => text(one.name)).map((one): Entry => ({
    name: text(one.name), description: text(one.description), version: text(one.version), category: text(one.category),
    source: sourceOf(one.source, pluginRoot), strict: one.strict !== false,
    manifest: Object.fromEntries(Object.entries(one).filter(([key]) => !MANIFEST_KEYS.has(key))),
  }));
  return { name: text(raw.name), owner: isNode(raw.owner) ? text(raw.owner.name) : '', description: text(raw.description) || text(metadata.description), root, entries };
}
