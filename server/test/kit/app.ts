import type { Hono } from 'hono';
import type { HostingTiming } from '../../src/hosting/timing.js';
import { DUCKDOCK_HOME } from '../../src/platform/home.js';
import { LOOPBACK, listensOn, type Env } from '../../src/platform/http.js';
import { dockClient, type DockClient } from './client.js';

const ANY_PORT = 0;
const PLENTY_OF_MEMORY = 64 * 1024 ** 3;
const ORIGIN = `http://${LOOPBACK}`;

export interface AppOptions { env?: Record<string, string>; hosting?: Partial<HostingTiming> }
export interface App extends DockClient { url: string; stop: () => Promise<void> }

let listener: Bun.Server<undefined> | null = null;

interface Booted { app: Hono<Env>; read: Promise<void>; limits: { idleTimeout: number; maxRequestBodySize: number } }
let booted: Promise<Booted> | null = null;

async function boot(options: AppOptions): Promise<Booted> {
  const { SERVE_LIMITS, buildApp, startServices } = await import('../../src/server.js');
  const { measureMemoryWith } = await import('../../src/flows/machineSlots.js');
  measureMemoryWith(async () => PLENTY_OF_MEMORY);
  const app = buildApp();
  const { read } = await startServices({ hosting: options.hosting ?? {} });
  return { app, read, limits: SERVE_LIMITS };
}

function listen({ app, limits }: Booted): string {
  listener ??= Bun.serve({ fetch: app.fetch, hostname: LOOPBACK, port: ANY_PORT, ...limits });
  const port = listener.port ?? ANY_PORT;
  listensOn(port);
  return `${ORIGIN}:${port}`;
}

export async function startApp(options: AppOptions = {}): Promise<App> {
  if (booted) throw new Error('startApp runs once per test file: the app and its database belong to the file');
  Object.assign(process.env, options.env ?? {});
  booted = boot(options);
  const started = await booted;
  const url = listen(started);
  return {
    ...dockClient(DUCKDOCK_HOME, async (path, init) => started.app.request(`${ORIGIN}${path}`, init)),
    url,
    stop: async () => { await started.read; await listener?.stop(true); listener = null; },
  };
}
