import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../platform/http.js';

const Settings = z.object({ DUCKDOCK_WEB_DIST: z.string().min(1).optional() });
const SERVER_PATHS = ['/api', '/mcp', '/hooks', '/v1'];
const PAGE = 'index.html';

const toServer = (path: string) => SERVER_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

export function interfaceRoutes(app: Hono<Env>): void {
  const dist = Settings.parse(process.env).DUCKDOCK_WEB_DIST;
  if (!dist) return;
  const page = serveStatic({ root: dist, path: PAGE });
  app.use('*', serveStatic({ root: dist }));
  app.use('*', async (c, next) => (toServer(c.req.path) ? c.notFound() : page(c, next)));
}
