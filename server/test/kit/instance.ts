import { copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DATABASE_FILE } from '../../src/db/connection.js';
import { LOOPBACK } from '../../src/platform/http.js';
import { listeningIn } from '../../src/platform/listening.js';
import { dockClient, type DockClient } from './client.js';
import { currentScope, startProcess, stopProcess } from './process.js';
import { TEMPLATE_ENV } from './run.js';
import { scratch } from './temp.js';
import { until } from './wait.js';

const READY_WITHIN_MS = 20_000;
const ANY_PORT = 0;
const SAID_CHARS = 4000;
const ENTRY = join(import.meta.dir, '..', '..', 'src', 'index.ts');

export interface Instance extends DockClient {
  url: string;
  stop: () => Promise<void>;
  restart: () => Promise<void>;
  said: () => string;
}

async function collect(stream: ReadableStream<Uint8Array>, keep: (text: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) keep(decoder.decode(chunk, { stream: true }));
}

export async function startInstance(env: Record<string, string> = {}): Promise<Instance> {
  const home = scratch('home');
  const template = process.env[TEMPLATE_ENV];
  if (template) copyFileSync(template, join(home, DATABASE_FILE));
  const scope = currentScope();
  let said = '';
  let stopping = false;
  const start = async (asked: number) => {
    const made = startProcess([process.execPath, ENTRY], { env: { ...process.env, ...env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(asked), LANG: 'en_US.UTF-8' }, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' }, scope);
    void collect(made.stderr, (text) => { said = `${said}${text}`.slice(-SAID_CHARS); });
    void made.exited.then((code) => { if (!stopping) console.error(`the test server left with ${code}:\n${said}`); });
    const port = await until(() => listeningIn(home, made.pid) ?? undefined, READY_WITHIN_MS, 'the server to say its port');
    await until(() => fetch(`http://${LOOPBACK}:${port}/healthz`).then((r) => (r.ok ? true : undefined), () => undefined), READY_WITHIN_MS, 'the server to answer');
    return { made, port };
  };
  let { made: server, port } = await start(ANY_PORT);
  const base = `http://${LOOPBACK}:${port}`;
  const end = async () => { stopping = true; await stopProcess(server); };
  return {
    ...dockClient(home, (path, init) => fetch(`${base}${path}`, init)),
    url: base,
    stop: async () => { await end(); rmSync(home, { recursive: true, force: true }); },
    restart: async () => { await end(); stopping = false; ({ made: server, port } = await start(port)); },
    said: () => said,
  };
}
