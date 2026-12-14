import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const LOOPBACK = '127.0.0.1';
const POLL_MS = 50;
const READY_WITHIN_MS = 20_000;
const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');

const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, LOOPBACK, () => {
    const address = probe.address();
    probe.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))));
  });
});

export async function until<T>(read: () => Promise<T | undefined>, withinMs: number, what: string): Promise<T> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    const got = await read();
    if (got !== undefined) return got;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`timed out waiting for ${what}`);
}

export function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (ran.status !== 0) throw new Error(`git ${args.join(' ')}: ${ran.stderr}`);
  return ran.stdout.trim();
}

export function repository(files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-repo-'));
  git(folder, 'init', '-q', '-b', 'main');
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  git(folder, 'add', '-A');
  git(folder, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Start');
  return folder;
}

const SAID_CHARS = 4000;
export interface Instance {
  home: string;
  url: string;
  call: <T>(command: string, input: Record<string, unknown>, shape: z.ZodType<T>) => Promise<T>;
  get: <T>(path: string, shape: z.ZodType<T>) => Promise<T>;
  raw: (path: string) => Promise<Response>;
  upload: (projectId: string, name: string, bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
  stop: () => Promise<void>;
  restart: () => Promise<void>;
}

export async function startInstance(env: Record<string, string> = {}): Promise<Instance> {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-home-'));
  const port = await freePort();
  const base = `http://${LOOPBACK}:${port}`;
  let said = '';
  let stopping = false;
  const start = async () => {
    const made = spawn(process.execPath, [ENTRY], { env: { ...process.env, ...env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), LANG: 'en_US.UTF-8' }, stdio: ['ignore', 'ignore', 'pipe'] });
    made.stderr?.on('data', (chunk: Buffer) => { said = `${said}${chunk.toString()}`.slice(-SAID_CHARS); });
    made.once('exit', (code, signal) => { if (!stopping) console.error(`the test server left with ${code ?? signal}:\n${said}`); });
    await until(() => fetch(`${base}/healthz`).then((r) => (r.ok ? true : undefined), () => undefined), READY_WITHIN_MS, 'the server to answer');
    return made;
  };
  const end = async (one: ReturnType<typeof spawn>) => { stopping = true; one.kill('SIGTERM'); await new Promise((resolve) => { one.once('exit', resolve); }); };
  let server = await start();
  const headers = { 'x-duckdock-local': readFileSync(join(home, 'local.key'), 'utf8').trim(), 'content-type': 'application/json' };
  const read = async <T>(response: Response, shape: z.ZodType<T>): Promise<T> => {
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${text}`);
    return shape.parse(JSON.parse(text));
  };
  return {
    home,
    url: base,
    call: async <T>(command: string, input: Record<string, unknown>, shape: z.ZodType<T>) => (await read(await fetch(`${base}/api/commands/${command}`, { method: 'POST', headers, body: JSON.stringify(input) }), z.object({ output: shape }))).output,
    get: async <T>(path: string, shape: z.ZodType<T>) => read(await fetch(`${base}${path}`, { headers }), shape),
    raw: (path: string) => fetch(`${base}${path}`, { headers }),
    upload: async (projectId: string, name: string, bytes: Uint8Array<ArrayBuffer>) => {
      const form = new FormData();
      form.set('file', new File([bytes], name));
      return (await read(await fetch(`${base}/api/projects/${projectId}/files`, { method: 'POST', headers: { 'x-duckdock-local': headers['x-duckdock-local'] }, body: form }), z.object({ id: z.string() }))).id;
    },
    stop: async () => { await end(server); rmSync(home, { recursive: true, force: true }); },
    restart: async () => { await end(server); stopping = false; server = await start(); },
  };
}
