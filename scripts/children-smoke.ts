import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const SERVER = join(ROOT, 'server', 'src', 'index.ts');
const STARTED_WITHIN_MS = 60_000;
const GONE_WITHIN_MS = 15_000;
const POLL_MS = 250;
const SLEEP_MS = 600_000;
const ANY_PORT = 0;
const PID_FILE_VARIABLE = 'DUCKDOCK_SMOKE_PID_FILE';

function fail(message: string): never { throw new Error(message); }

async function freePort(): Promise<number> {
  const probe = Bun.serve({ hostname: '127.0.0.1', port: ANY_PORT, fetch: () => new Response() });
  const port = probe.port ?? fail('no free port');
  await probe.stop(true);
  return port;
}

async function until(what: string, withinMs: number, check: () => boolean): Promise<void> {
  const deadline = Date.now() + withinMs;
  while (!check()) {
    if (Date.now() > deadline) fail(`${what} did not happen within ${withinMs} ms`);
    await Bun.sleep(POLL_MS);
  }
}

const alive = (pid: number): boolean => Bun.spawnSync(['tasklist', '/FI', `PID eq ${pid}`, '/NH']).stdout.toString().includes(` ${pid} `);
const killHard = (pid: number) => Bun.spawnSync(['taskkill', '/F', '/PID', String(pid)]);

if (process.platform !== 'win32') fail('the children smoke runs on Windows, where a hard-killed process does not take its children with it');

const work = mkdtempSync(join(tmpdir(), 'duckdock-children-'));
const home = join(work, 'home');
const bin = join(work, 'bin');
const pidFile = join(work, 'docker.pid');
mkdirSync(bin);
const sleeper = join(work, 'sleeper.ts');
writeFileSync(sleeper, `require('node:fs').writeFileSync(process.env.${PID_FILE_VARIABLE}, String(process.pid));\nsetTimeout(() => {}, ${SLEEP_MS});\n`);
const built = Bun.spawnSync([process.execPath, 'build', '--compile', sleeper, '--outfile', join(bin, 'docker.exe')], { stdout: 'inherit', stderr: 'inherit' });
if (built.exitCode !== 0) fail('the stand-in docker.exe was not built');

const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
const env = { ...process.env, [pathKey]: `${bin}${delimiter}${process.env[pathKey] ?? ''}`, [PID_FILE_VARIABLE]: pidFile, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(await freePort()), DUCKDOCK_WEB_PORT: String(await freePort()), DUCKDOCK_NO_DIALOGS: '1', NO_COLOR: '1' };

console.log('children smoke: the server starts and its start-up check runs docker, which here never ends');
const server = Bun.spawn([process.execPath, SERVER], { cwd: join(ROOT, 'server'), env, stdout: 'inherit', stderr: 'inherit' });
let leftPid: number | null = null;
let failure: unknown = null;
try {
  await until('the server starting docker', STARTED_WITHIN_MS, () => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '');
  const dockerPid = Number(readFileSync(pidFile, 'utf8').trim());
  leftPid = dockerPid;
  console.log(`children smoke: docker runs as ${dockerPid}; the server ${server.pid} is killed with taskkill /F`);
  killHard(server.pid);
  await server.exited;
  await until(`docker ${dockerPid} ending with the killed server`, GONE_WITHIN_MS, () => !alive(dockerPid));
  leftPid = null;
  rmSync(home, { recursive: true, force: true });
  console.log('children smoke: passed: the child ended with the server and the data folder is free');
} catch (e) {
  failure = e;
  console.error(e);
} finally {
  if (server.exitCode === null) killHard(server.pid);
  if (leftPid !== null && alive(leftPid)) killHard(leftPid);
  try { rmSync(work, { recursive: true, force: true }); } catch (e) { console.error(`children smoke: ${work} stays: ${e instanceof Error ? e.message : String(e)}`); }
}
if (failure !== null) process.exit(1);
