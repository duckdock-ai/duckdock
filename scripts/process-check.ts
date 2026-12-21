import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const READY_WITHIN_MS = 120_000;
const POLL_MS = 200;
const ANY_PORT = '0';
const LOOPBACK = '127.0.0.1';
const FAILED = 1;

const folder = resolve(process.argv[2] ?? process.cwd());
const home = mkdtempSync(join(tmpdir(), 'duckdock-process-check-'));
process.env.DUCKDOCK_HOME = home;
const { listeningIn } = await import('../server/src/platform/listening.js');

const itemShape = z.object({ area: z.string(), name: z.string(), act: z.string(), widens: z.array(z.string()), shared: z.array(z.object({ name: z.string() })) });
const planShape = z.object({ items: z.array(itemShape), refused: z.object({ item: itemShape, message: z.string() }).nullable(), unchecked: z.array(z.string()) });
const answerShape = z.object({ output: z.unknown().optional(), error: z.string().optional() });

const server = spawn(process.execPath, [join(import.meta.dir, '..', 'server', 'src', 'index.ts')], { env: { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: ANY_PORT, DUCKDOCK_NO_DIALOGS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let said = '';
server.stderr.on('data', (chunk: Buffer) => { said = `${said}${chunk.toString()}`; });

async function portOf(): Promise<number> {
  for (const end = Date.now() + READY_WITHIN_MS; Date.now() < end; await Bun.sleep(POLL_MS)) {
    const port = listeningIn(home, server.pid ?? 0);
    if (port && (await fetch(`http://${LOOPBACK}:${port}/healthz`).then((r) => r.ok, () => false))) return port;
  }
  throw new Error(`DuckDock did not start for the check:\n${said}`);
}

async function command(port: number, name: string, input: Record<string, unknown>): Promise<unknown> {
  const headers = { 'x-duckdock-local': readFileSync(join(home, 'local.key'), 'utf8').trim(), 'content-type': 'application/json' };
  const response = await fetch(`http://${LOOPBACK}:${port}/api/commands/${name}`, { method: 'POST', headers, body: JSON.stringify(input) });
  const answer = answerShape.parse(await response.json());
  if (!response.ok) throw new Error(answer.error ?? `${name}: HTTP ${response.status}`);
  return answer.output;
}

function report(plan: z.infer<typeof planShape>): boolean {
  for (const one of plan.items) console.log(`${one.act} ${one.area} ${one.name}${one.widens.length ? ` (${one.widens.join('; ')})` : ''}`);
  for (const line of plan.unchecked) console.log(`not checked here: ${line}`);
  if (plan.refused) console.error(`refused: ${plan.refused.item.area} ${plan.refused.item.name}: ${plan.refused.message}`);
  return plan.refused === null;
}

try {
  const port = await portOf();
  const project = z.object({ id: z.string() }).parse(await command(port, 'project.create', { own: true, name: 'process check' }));
  const sound = report(planShape.parse(await command(port, 'process_file.import', { project_id: project.id, folder, dry: true })));
  process.exitCode = sound ? 0 : FAILED;
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = FAILED;
} finally {
  const ended = new Promise((done) => { server.once('exit', done); });
  server.kill('SIGTERM');
  await ended;
  rmSync(home, { recursive: true, force: true });
}
