import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { Hono } from 'hono';
import { HTTP, type Env } from '../platform/http.js';
import { pluginFolder, pluginUiFile } from '../plugins/folder.js';
import { IMAGE_TYPES, localImage } from '../plugins/described.js';
import { standardImageFolder } from '../plugins/standard/library.js';

const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const PREFIX = /^\/api\/plugins\/[^/]+\//;

const IMAGE_KINDS = ['duckdock', 'standard', 'market'] as const;
const IMAGE_PREFIX = /^\/api\/plugin-images\/[^/]+\/[^/]+\//;
const imageFolder = (kind: string, id: string): string | null => (kind === 'duckdock' ? pluginFolder(id) : kind === 'standard' || kind === 'market' ? standardImageFolder(kind, id) : null);

export function pluginFileRoutes(app: Hono<Env>): void {
  app.get('/api/plugin-images/:kind/:id/*', async (c) => {
    const kind = IMAGE_KINDS.find((one) => one === c.req.param('kind'));
    const folder = kind ? imageFolder(kind, decodeURIComponent(c.req.param('id'))) : null;
    const file = folder ? localImage(folder, decodeURIComponent(c.req.path.replace(IMAGE_PREFIX, ''))) : null;
    if (!file) return c.notFound();
    return c.body(await readFile(file), HTTP.ok, { 'content-type': IMAGE_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
  });
  app.get('/api/plugins/:id/*', async (c) => {
    const file = pluginUiFile(c.req.param('id'), decodeURIComponent(c.req.path.replace(PREFIX, '')));
    if (!file) return c.notFound();
    return c.body(await readFile(file), HTTP.ok, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  });
}
