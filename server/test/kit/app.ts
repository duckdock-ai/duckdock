import type { Hono } from 'hono';
import type { HostingTiming } from '../../src/hosting/timing.js';
import { DUCKDOCK_HOME } from '../../src/platform/home.js';
import { LOOPBACK, listensOn, type Env } from '../../src/platform/http.js';
import { dockClient, type DockClient } from './client.js';

const ANY_PORT = 0;
const ORIGIN = `http://${LOOPBACK}`;

export interface AppOptions { env?: Record<string, string>; hosting?: Partial<HostingTiming> }
export interface App extends DockClient { url: string; stop: () => Promise<void> }

let booted: Promise<Hono<Env>> | null = null;
let listener: Bun.Server<undefined> | null = null;

async function boot(options: AppOptions): Promise<Hono<Env>> {
  const { buildApp, startServices } = await import('../../src/server.js');
  const app = buildApp();
  await startServices({ hosting: options.hosting ?? {} });
  return app;
}

function listen(app: Hono<Env>): string {
  listener ??= Bun.serve({ fetch: app.fetch, hostname: LOOPBACK, port: ANY_PORT, idleTimeout: 0 });
  const port = listener.port ?? ANY_PORT;
  listensOn(port);
  return `${ORIGIN}:${port}`;
}

export async function startApp(options: AppOptions = {}): Promise<App> {
  if (booted) throw new Error('startApp runs once per test file: the app and its database belong to the file');
  Object.assign(process.env, options.env ?? {});
  booted = boot(options);
  const app = await booted;
  const url = listen(app);
  return {
    ...dockClient(DUCKDOCK_HOME, async (path, init) => app.request(`${ORIGIN}${path}`, init)),
    url,
    stop: async () => { await listener?.stop(true); listener = null; },
  };
}
