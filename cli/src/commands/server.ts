import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { RUN_FILE, recordLaunch } from '../../../server/src/admin/startAtLogin.js';
import type { Command } from 'commander';
import { home, hostNames, interfaceUrl, isLoopback, place, placeEnv, root, say, serverUrl, writePlace, LOOPBACK, type Placed } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { EXIT, Expected, hint, label, printJson, theme, wantsJson } from '../lib/output.js';
import { drifted, manager, ownLaunch, serviceLogFiles } from '../lib/service.js';

const READY_WAIT_MS = 120_000;
const STOP_WAIT_MS = 15_000;
const POLL_MS = 500;
const PROBE_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => Promise<boolean> | boolean, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(POLL_MS)) if (await check()) return true;
  return false;
}
export const listening = (port: number) => new Promise<boolean>((resolve) => {
  const socket = createConnection({ port, host: LOOPBACK });
  const done = (taken: boolean) => { socket.destroy(); resolve(taken); };
  socket.setTimeout(PROBE_MS, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

interface Session { mode: string }
async function refuseOpenDoor(at: Placed, force: boolean) {
  if (isLoopback(at.host) || force) return;
  const mode = (await answers(PROBE_MS)) ? (await api<Session>('/session')).mode : null;
  if (mode === 'shared') return;
  throw new Expected(`DuckDock would listen on ${at.host}, but it is not open to people by invite: everyone who reaches it would control it.`, ['open it to people first: Settings → People', say('server run --force   (you accept that)')]);
}

interface PlaceOptions { port?: string; webPort?: string; host?: string; allowedHosts?: string }
function chosen(opts: PlaceOptions): Placed {
  const now = place();
  const int = (raw: string | undefined, name: string) => { if (raw === undefined) return undefined; const n = Number(raw); if (!Number.isInteger(n) || n < 1) throw new Expected(`${name} takes a port number`); return n; };
  return { port: int(opts.port, '--port') ?? now.port, web_port: int(opts.webPort, '--web-port') ?? now.web_port, host: opts.host ?? now.host, allowed_hosts: opts.allowedHosts === undefined ? now.allowed_hosts : hostNames(opts.allowedHosts) };
}
const placing = (cmd: Command) => cmd.option('--port <port>', 'Port of the server').option('--web-port <port>', 'Port of the interface').option('--host <address>', `Address the interface listens on (default ${LOOPBACK})`)
  .option('--allowed-hosts <names>', 'Host names the interface answers to besides its address, separated by commas, for when it is reached under a name of its own');

export function runHere(at: Placed, output: 'inherit' | 'ignore' = 'inherit'): ChildProcess {
  const child = spawn(process.execPath, ['run', 'start'], { cwd: root, stdio: ['inherit', output, 'inherit'], env: { ...process.env, DUCKDOCK_HOME: home(), ...placeEnv(at) } });
  const runFile = join(home(), RUN_FILE);
  recordLaunch(home(), ownLaunch());
  writeFileSync(runFile, JSON.stringify({ pid: process.pid }));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
  child.on('exit', (code) => { rmSync(runFile, { force: true }); process.exit(code ?? EXIT.failed); });
  return child;
}
export const untilReady = () => until(ready, READY_WAIT_MS);

async function run(opts: PlaceOptions & { force?: boolean }) {
  const at = chosen(opts);
  await refuseOpenDoor(at, opts.force === true);
  if (await listening(at.port)) throw new Expected(`Port ${at.port} is taken${(await answers(PROBE_MS)) ? ' by a running DuckDock' : ''}.`, [say('server status')]);
  runHere(at);
}

type Action = 'install' | 'uninstall' | 'start' | 'stop' | 'restart';
function report(json: boolean, action: Action, result: string, message: string, hints: string[] = []) {
  if (json) printJson({ ok: true, action, result, message, hints });
  else { console.log(message); for (const h of hints) hint('Next', h); }
}
const ready = async () => (await answers(PROBE_MS)) && await listening(place().web_port);

async function start(json: boolean, action: Action = 'start') {
  const m = manager();
  if (!m.state().installed) throw new Expected('The DuckDock service is not installed.', [say('server install'), say('server run   (in this terminal)')]);
  if (action === 'start' && await ready()) { report(json, action, 'already-running', `DuckDock already runs: ${interfaceUrl()}`); return; }
  m.start();
  if (await until(ready, READY_WAIT_MS)) { report(json, action, 'started', `DuckDock runs: ${interfaceUrl()}`); return; }
  report(json, action, 'still-starting', 'The service was started, but DuckDock does not answer yet.', [say('logs --follow'), say('server status')]);
  process.exitCode = EXIT.incomplete;
}
async function stop(json: boolean, quietly = false) {
  const m = manager();
  const was = m.state();
  m.stop();
  await until(async () => !m.state().running && !await listening(place().port), STOP_WAIT_MS);
  if (!quietly) report(json, 'stop', was.running ? 'stopped' : 'not-running', was.running ? 'DuckDock stopped.' : 'The DuckDock service was not running.');
}

async function observe(probe: boolean) {
  const at = place();
  const service = (() => { try { const m = manager(); return { ...m.state(), drifted: drifted(m, at) }; } catch { return null; } })();
  const [serverPort, interfacePort, live] = await Promise.all([listening(at.port), listening(at.web_port), probe ? answers(PROBE_MS) : null]);
  const read = live ? await api<Session>('/session').then((s) => s.mode, () => null) : null;
  return { service, server: { url: serverUrl(), listening: serverPort, connectivity: live, access: read }, interface: { url: interfaceUrl(), listening: interfacePort, host: at.host, allowed_hosts: at.allowed_hosts }, home: home(), logs: serviceLogFiles() };
}
type Observed = Awaited<ReturnType<typeof observe>>;
function serviceLine(service: Observed['service']): string {
  if (!service) return 'not available on this system';
  const running = service.running ? ` · running${service.pid ? ` (pid ${service.pid})` : ''}` : service.installed ? ' · not running' : '';
  return `${service.manager} · ${service.installed ? 'installed' : 'not installed'}${running}`;
}
function printStatus({ service, server, interface: web, logs }: Observed, probe: boolean) {
  const live = server.connectivity;
  label('Service', serviceLine(service));
  if (service?.installed) label('Service file', service.file);
  if (service?.drifted) console.log(theme.warn(`The service definition is out of date. Fix: ${say('server install --force')}`));
  label('Server', `${server.url} · ${server.listening ? 'listening' : 'nothing listens'}`);
  label('Interface', `${web.url} · ${web.listening ? 'listening' : 'nothing listens'}`);
  if (web.allowed_hosts) label('Also answers to', web.allowed_hosts);
  if (probe) label('Connectivity check', live ? theme.success('ok') : theme.error('failed'));
  if (server.access) label('Access', server.access === 'shared' ? 'open to people by invite' : 'this machine only');
  label('Data', home());
  label('Logs', `${logs.out}, ${logs.err}`);
  if (service?.running && live === false) console.log(theme.warn('Readiness is not confirmed: a running service process does not prove that DuckDock answers.'));
  if (live === false) hint('Try', say(service?.installed ? 'logs' : 'server install'));
}

async function status(opts: { json?: boolean; requireRpc?: boolean; probe?: boolean }) {
  const probe = opts.probe !== false;
  const result = await observe(probe);
  if (opts.requireRpc && result.server.connectivity !== true) process.exitCode = EXIT.failed;
  if (wantsJson(opts)) { printJson(result); return; }
  printStatus(result, probe);
}

export async function installService(opts: PlaceOptions & { force?: boolean; json?: boolean }) {
  const m = manager();
  const at = chosen(opts);
  if (m.state().installed && !opts.force && !drifted(m, at)) { report(wantsJson(opts), 'install', 'already-installed', `The service is already installed: ${m.file()}`, [say('server start')]); return; }
  await refuseOpenDoor(at, opts.force === true);
  if (m.state().running) await stop(true, true);
  writePlace(at);
  m.install(at);
  await start(wantsJson(opts), 'install');
}
export const startService = () => start(false);
export async function uninstallService(opts: { json?: boolean }) { await stop(true, true); manager().uninstall(); report(wantsJson(opts), 'uninstall', 'removed', `The service is removed. DuckDock's data stays in ${home()}.`); }
export { status as serverStatus, placing };

export function registerServer(program: Command) {
  const server = program.command('server').description('Run DuckDock, and manage it as a service of this system');
  placing(server.command('run').description('Run DuckDock in this terminal until it is stopped')).option('--force', 'Listen beyond this machine even when DuckDock is not open to people by invite').action(run);
  server.command('status').description('The service, the ports and whether DuckDock answers')
    .option('--json', 'Print JSON').option('--no-probe', 'Do not ask the server').option('--require-rpc', 'Exit with an error when the server does not answer').action(status);
  placing(server.command('install').description('Install DuckDock as a service (launchd, systemd or Task Scheduler) and start it'))
    .option('--force', 'Replace an installed service; also: listen beyond this machine when DuckDock is not open to people').option('--json', 'Print JSON')
    .action(installService);
  server.command('uninstall').description('Stop DuckDock and remove its service; the data stays').option('--json', 'Print JSON').action(uninstallService);
  server.command('start').description('Start the installed service').option('--json', 'Print JSON').action((opts: { json?: boolean }) => start(wantsJson(opts)));
  server.command('stop').description('Stop the service').option('--json', 'Print JSON').action((opts: { json?: boolean }) => stop(wantsJson(opts)));
  server.command('restart').description('Stop the service and start it again').option('--json', 'Print JSON')
    .action(async (opts: { json?: boolean }) => { await stop(true, true); await start(wantsJson(opts), 'restart'); });
}
