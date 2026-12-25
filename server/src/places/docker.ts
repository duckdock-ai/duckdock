import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { startProxy } from '../agents/adapters/duckdock/proxy.js';
import { proxyEnv } from '../agents/adapters/duckdock/shellTool.js';
import type { Program, RunAsk, RunsAt } from '../agents/adapters/types.js';
import { ensureWorktree } from '../platform/git.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { serverPort } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { runBounded } from '../platform/shell.js';
import { readJson } from '../platform/stored.js';
import type { Entered, Entering, PlaceKind, PlaceRef, Probe } from './place.js';
import { RELAY_IDLE } from './relayFrames.js';
import { relayProgram, startRelay, type RelayLibc, type RelaySession, type RelayTarget } from './relay.js';

export const DOCKER_PLACE = 'docker';
const DOCKER = 'docker';
const PROBE_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS = 120_000;
const HASH_CHARS = 12;
const LABEL = { place: 'duckdock.place', task: 'duckdock.task', instance: 'duckdock.instance', mounts: 'duckdock.mounts' } as const;
const ARCHES: Record<string, RelayTarget['arch']> = { aarch64: 'arm64', arm64: 'arm64', x86_64: 'x64', amd64: 'x64' };
const MUSL_MARK = 'musl';

export const dockerSettings = z.object({
  image: z.string().trim().min(1),
  network: z.enum(['proxy', 'open']).default('proxy'),
  cpus: z.number().positive().optional(),
  memory_mb: z.number().int().positive().optional(),
  pids: z.number().int().positive().optional(),
  env_names: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/)).default([]),
  extra_mounts: z.array(z.string().trim().refine(isAbsolute)).default([]),
});
export type DockerSettings = z.infer<typeof dockerSettings>;

export class DockerRefused extends Error {}

export const instanceMark = (): string => createHash('sha256').update(DUCKDOCK_HOME).digest('hex').slice(0, HASH_CHARS);
const containerOf = (taskId: string) => `duckdock-${instanceMark()}-${taskId}`;
export const taskHome = (placeId: string, taskId: string) => join(DUCKDOCK_HOME, 'places', placeId, 'tasks', taskId);

async function docker(args: string[], timeoutMs = PROBE_TIMEOUT_MS): Promise<string> {
  const ran = await runBounded(DOCKER, args, { cwd: tmpdir(), env: process.env, timeoutMs }).catch((e: unknown) => { throw new DockerRefused(m().dockerMissing(e instanceof Error ? e.message : String(e))); });
  if (ran.code !== 0) throw new DockerRefused(m().dockerFailed(args[0] ?? '', (ran.stderr || ran.stdout).trim()));
  return ran.stdout.trim();
}

const settingsOf = (place: PlaceRef): DockerSettings => {
  const parsed = dockerSettings.safeParse(readJson(place.settings, z.unknown(), {}));
  if (!parsed.success) throw new DockerRefused(m().placeSettingsWrong(place.name, parsed.error.issues.map((issue) => issue.message).join('; ')));
  return parsed.data;
};

const targets = new Map<string, Promise<RelayTarget>>();
function targetOf(image: string): Promise<RelayTarget> {
  const known = targets.get(image) ?? (async () => {
    const arch = ARCHES[await docker(['info', '--format', '{{.Architecture}}'])];
    if (!arch) throw new DockerRefused(m().dockerArchUnknown);
    const libc = await docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', image, '-c', 'ls /lib/ld-musl-* >/dev/null 2>&1 && echo musl || echo glibc']).catch(() => 'glibc');
    return { arch, libc: (libc.includes(MUSL_MARK) ? 'musl' : 'glibc') satisfies RelayLibc };
  })();
  targets.set(image, known);
  known.catch(() => targets.delete(image));
  return known;
}

interface Mount { path: string; writable: boolean }
function mountsOf(entering: Entering, home: string, relay: string, settings: DockerSettings): Mount[] {
  const git = entering.git();
  const all: Mount[] = [
    { path: git.store, writable: false },
    ...(entering.readOnly ? [] : git.write.map((path) => ({ path, writable: true }))),
    ...git.denyWrite.map((path) => ({ path, writable: false })),
    { path: entering.worktree, writable: !entering.readOnly },
    { path: home, writable: true },
    { path: relay, writable: false },
    ...settings.extra_mounts.map((path) => ({ path, writable: false })),
  ];
  const seen = new Set<string>();
  return all.filter((one) => existsSync(one.path) && !seen.has(one.path) && seen.add(one.path));
}

const mountsMark = (mounts: Mount[], settings: DockerSettings) => createHash('sha256').update(JSON.stringify({ mounts, settings })).digest('hex').slice(0, HASH_CHARS);
const limitArgs = (settings: DockerSettings): string[] => [
  ...(settings.cpus ? ['--cpus', String(settings.cpus)] : []),
  ...(settings.memory_mb ? ['--memory', `${settings.memory_mb}m`] : []),
  ...(settings.pids ? ['--pids-limit', String(settings.pids)] : []),
];
const userArgs = (): string[] => (process.getuid && process.getgid ? ['--user', `${process.getuid()}:${process.getgid()}`] : []);

async function runningMark(name: string): Promise<string | null> {
  const found = await docker(['ps', '--filter', `name=^${name}$`, '--format', `{{.Label "${LABEL.mounts}"}}`]);
  return found || null;
}

async function containerFor(place: PlaceRef, entering: Entering, relay: string, settings: DockerSettings): Promise<{ name: string; recreated: boolean }> {
  const home = taskHome(place.id, entering.taskId);
  mkdirSync(join(home, 'tmp'), { recursive: true });
  const mounts = mountsOf(entering, home, relay, settings);
  const mark = mountsMark(mounts, settings);
  const name = containerOf(entering.taskId);
  const running = await runningMark(name);
  if (running === mark) return { name, recreated: false };
  await docker(['rm', '-f', name]).catch(() => '');
  await docker([
    'run', '-d', '--name', name,
    '--label', `${LABEL.place}=${place.id}`, '--label', `${LABEL.task}=${entering.taskId}`, '--label', `${LABEL.instance}=${instanceMark()}`, '--label', `${LABEL.mounts}=${mark}`,
    ...(settings.network === 'proxy' ? ['--network', 'none'] : []),
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--tmpfs', '/tmp',
    ...userArgs(), ...limitArgs(settings),
    ...mounts.flatMap((one) => ['-v', `${one.path}:${one.path}${one.writable ? '' : ':ro'}`]),
    '--entrypoint', relay, settings.image, RELAY_IDLE,
  ], START_TIMEOUT_MS);
  return { name, recreated: running !== null };
}

const inside = (file: string) => (isAbsolute(file) ? basename(file) : file);
function dockerAt(name: string, settings: DockerSettings, env: Record<string, string>, reverse: RunsAt['reverse']): RunsAt {
  return {
    here: false, confines: true, env, reverse,
    through: (program: Program, ask: RunAsk): Program => ({
      file: DOCKER,
      args: ['exec', '-i', '-w', ask.cwd, ...[...new Set([...ask.env, ...settings.env_names])].flatMap((one) => ['-e', one]), name, inside(program.file), ...program.args],
    }),
  };
}

interface Shared { session: RelaySession; users: number }
const relays = new Map<string, Shared>();
function relayFor(name: string, relay: string, recreated: boolean): RelaySession {
  const known = relays.get(name);
  const fresh = !known || recreated || known.session.ended();
  if (known && fresh) known.session.close();
  const shared = known && !fresh ? known : { session: startRelay({ file: DOCKER, args: ['exec', '-i', name, relay] }), users: 0 };
  shared.users += 1;
  relays.set(name, shared);
  return {
    reverse: (port) => shared.session.reverse(port),
    ended: () => shared.session.ended(),
    close: () => {
      shared.users -= 1;
      if (shared.users > 0 || relays.get(name) !== shared) return;
      relays.delete(name);
      shared.session.close();
    },
  };
}

async function enter(place: PlaceRef, entering: Entering): Promise<Entered> {
  const settings = settingsOf(place);
  const relay = await relayProgram(await targetOf(settings.image));
  const { name, recreated } = await containerFor(place, entering, relay, settings);
  const session = relayFor(name, relay, recreated);
  const proxy = settings.network === 'proxy' ? await startProxy(entering.check, undefined, { privates: true }) : null;
  try {
    await session.reverse(serverPort());
    if (proxy) await session.reverse(Number(new URL(proxy.url).port));
  } catch (e) { session.close(); proxy?.close(); throw e; }
  const home = taskHome(place.id, entering.taskId);
  const env = { HOME: home, TMPDIR: join(home, 'tmp'), CLAUDE_CONFIG_DIR: join(home, '.claude'), CODEX_HOME: join(home, '.codex'), DUCKDOCK_HOME: join(home, 'duckdock'), ...(proxy ? proxyEnv(proxy.url) : {}) };
  return { at: dockerAt(name, settings, env, session.reverse), env, recreated, close: () => { session.close(); proxy?.close(); } };
}

export const dockerPlace: PlaceKind = {
  id: DOCKER_PLACE,
  usesHostFiles: true,
  sameMachine: true,
  confines: true,
  meets: () => true,
  open: async (place) => ({ place, workspace: { prepare: ensureWorktree }, keepsKeysOut: true, enter: (entering) => enter(place, entering) }),
  release: async (taskId) => {
    const name = containerOf(taskId);
    relays.get(name)?.session.close();
    relays.delete(name);
    await docker(['rm', '-f', name]).catch(() => '');
  },
  settings: dockerSettings,
  probe: (place) => probeDocker(place),
};

export async function reconcileContainers(keep: (taskId: string) => boolean): Promise<void> {
  const listed = await docker(['ps', '-a', '--filter', `label=${LABEL.instance}=${instanceMark()}`, '--format', `{{.Names}} {{.Label "${LABEL.task}"}}`]).catch(() => '');
  for (const line of listed.split('\n').filter(Boolean)) {
    const [name, taskId] = line.split(' ');
    if (name && taskId && !keep(taskId)) await docker(['rm', '-f', name]).catch(() => '');
  }
}

const TOOLS = ['claude --version', 'codex --version', 'git --version', 'curl --version'];
async function probeDocker(place: PlaceRef): Promise<Probe> {
  const settings = settingsOf(place);
  const lines = [`docker ${await docker(['version', '--format', '{{.Server.Version}}'])}`];
  await docker(['image', 'inspect', settings.image]).catch(() => docker(['pull', settings.image], START_TIMEOUT_MS));
  const target = await targetOf(settings.image);
  await relayProgram(target);
  lines.push(`relay ${target.arch} ${target.libc}`);
  for (const tool of TOOLS) {
    const said = await docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', settings.image, '-c', `${tool} 2>/dev/null | head -1`]).catch(() => '');
    lines.push(`${tool.split(' ')[0]} ${said || '✗'}`);
  }
  return { ok: true, lines };
}
