import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { arch, platform } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import type { GpuVendor, NvidiaDriver } from '../platform/machine.js';
import { readJson } from '../platform/stored.js';
import { filesUnder, findFile, unpackArchive, unpackDeb } from './archive.js';
import { download, type DownloadRun, type Source } from './download.js';
import bundledLock from './engineLock.json' with { type: 'json' };
import type { Backend } from './local.shared.js';
import { enginesDir, partialsDir, runtimesDir, stagingDir } from './localHome.js';

export const VERSION_TIMEOUT_MS = 60_000;
const ENGINE_FACTS = 'engine.json';
const SERVER_POSIX = 'llama-server';
const SERVER_WINDOWS = 'llama-server.exe';
const LIBGOMP = 'libgomp.so.1';
const EXECUTABLE = 0o755;
const VC_DLL = /Contents\/VC\/Redist\/MSVC\/[^/]+\/(x64|arm64)\/Microsoft\.VC\d+\.CRT\/([^/]+\.dll)$/i;
const CREDENTIAL_MARKERS = ['_API_KEY', '_TOKEN', '_SECRET', 'PASSWORD', '_CREDENTIALS'];
const BUILD_LINE = /build (\d+)/;
const OUTPUT_TAIL_CHARS = 2_000;
const ARCHIVE_PREFIX_CHARS = 16;

const fileShape = z.object({ url: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const lockShape = z.object({
  tag: z.string().regex(/^b\d+$/),
  published: z.string(),
  drivers: z.object({ cuda: z.object({ toolkit: z.string(), native: z.array(z.string()), oldest: z.string() }), cuda12: z.record(z.string(), z.string()) }),
  backends: z.record(z.string(), z.record(z.string(), z.array(fileShape).min(1))),
});
const factsShape = z.object({ tag: z.string(), backend: z.string(), target: z.string(), version: z.string(), sha256: z.array(z.string()) });

export type EngineLock = z.infer<typeof lockShape>;
export const ENGINE_LOCK: EngineLock = lockShape.parse(bundledLock);
export interface Engine { tag: string; backend: Backend; folder: string; binary: string; version: string }
export type Skipped = { backend: Backend; why: 'old_driver'; driver: string; needs: string } | { backend: Backend; why: 'no_code'; compute: string };
export class EngineFailed extends Error { constructor(readonly reason: 'no_build' | 'no_server' | 'did_not_start', message: string, readonly detail = '') { super(message); } }

const noFacts = (): string => '';
const notInstalled = (): boolean => false;
const noEngines = (): string[] => [];
const ARCHES: Record<string, string> = { x64: 'x64', arm64: 'arm64' };
export const currentTarget = (): string => `${platform()}-${ARCHES[arch()] ?? arch()}`;
const serverName = (target: string) => (target.startsWith('win32') ? SERVER_WINDOWS : SERVER_POSIX);

const versionParts = (text: string) => text.split('.').map(Number);
export function olderThan(version: string, than: string): boolean {
  const [a = 0, b = 0] = versionParts(version);
  const [c = 0, d = 0] = versionParts(than);
  return a < c || (a === c && b < d);
}

export function cudaSkip(backend: Backend, lock: EngineLock, target: string, driver: NvidiaDriver | null): Skipped | null {
  if (!driver?.cuda) return null;
  if (backend === 'cuda12') {
    const needs = lock.drivers.cuda12[target];
    return needs && olderThan(driver.cuda, needs) ? { backend, why: 'old_driver', driver: driver.cuda, needs } : null;
  }
  const rules = lock.drivers.cuda;
  const tooOld = driver.compute.find((cap) => olderThan(cap, rules.oldest));
  if (tooOld) return { backend, why: 'no_code', compute: tooOld };
  const [major = 0] = versionParts(driver.cuda);
  const [needed = 0] = versionParts(rules.toolkit);
  const compiles = driver.compute.some((cap) => !rules.native.includes(cap));
  if (major < needed || (compiles && olderThan(driver.cuda, rules.toolkit))) return { backend, why: 'old_driver', driver: driver.cuda, needs: rules.toolkit };
  return null;
}

const ORDER: Record<GpuVendor | 'none', Backend[]> = { apple: ['metal'], nvidia: ['cuda', 'cuda12', 'vulkan', 'cpu'], amd: ['vulkan', 'cpu'], intel: ['vulkan', 'cpu'], other: ['cpu'], none: ['cpu'] };

export function chooseBackends(vendor: GpuVendor | 'none', driver: NvidiaDriver | null, target = currentTarget(), lock = ENGINE_LOCK): { order: Backend[]; skipped: Skipped[] } {
  const wanted = target.startsWith('darwin') ? ['metal' as const] : ORDER[vendor];
  const built = wanted.filter((backend) => lock.backends[backend]?.[target]);
  const skipped = built.flatMap((backend) => { const skip = backend.startsWith('cuda') ? cudaSkip(backend, lock, target, driver) : null; return skip ? [skip] : []; });
  return { order: built.filter((backend) => !skipped.some((one) => one.backend === backend)), skipped };
}

export const engineFolder = (backend: Backend, lock = ENGINE_LOCK): string => join(enginesDir(), `${lock.tag}-${backend}`);

export async function installedEngine(backend: Backend, lock = ENGINE_LOCK): Promise<Engine | null> {
  const folder = engineFolder(backend, lock);
  const facts = readJson(await readFile(join(folder, ENGINE_FACTS), 'utf8').catch(noFacts), factsShape);
  if (!facts || facts.tag !== lock.tag || facts.backend !== backend) return null;
  const binary = join(folder, serverName(facts.target));
  return (await stat(binary).then((s) => s.isFile()).catch(notInstalled)) ? { tag: facts.tag, backend, folder, binary, version: facts.version } : null;
}

export const childEnv = (base: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(Object.entries(base).filter((pair): pair is [string, string] => pair[1] !== undefined && !CREDENTIAL_MARKERS.some((marker) => pair[0].toUpperCase().includes(marker))));

export function engineVersion(binary: string): Promise<string> {
  return new Promise((done, fail) => execFile(binary, ['--version'], { cwd: dirname(binary), timeout: VERSION_TIMEOUT_MS, env: childEnv(process.env), windowsHide: true }, (error, out, err) => {
    const text = `${out}\n${err}`;
    if (error) fail(new EngineFailed('did_not_start', `the engine did not start on this computer: ${error.message}`, text.slice(-OUTPUT_TAIL_CHARS)));
    else { const build = BUILD_LINE.exec(text)?.[1]; done(build ? `b${build}` : (text.trim().split('\n')[0] ?? '')); }
  }));
}

const archivePath = (source: { url: string; sha256: string }) => join(runtimesDir(), 'archives', `${source.sha256.slice(0, ARCHIVE_PREFIX_CHARS)}-${basename(new URL(source.url).pathname)}`);
export const engineSources = (backend: Backend, target = currentTarget(), lock = ENGINE_LOCK): Source[] => {
  const files = lock.backends[backend]?.[target];
  if (!files) throw new EngineFailed('no_build', `no ${backend} engine build for ${target}`);
  return files.map((file) => ({ url: file.url, sha256: file.sha256, dest: archivePath(file) }));
};

async function addRuntime(archive: string, server: string, scratch: string): Promise<void> {
  const name = basename(archive);
  if (name.endsWith('.deb')) {
    await unpackDeb(archive, scratch);
    const library = await findFile(scratch, LIBGOMP);
    if (library) await copyFile(library, join(server, LIBGOMP));
    return;
  }
  await unpackArchive(archive, scratch);
  for (const file of await filesUnder(scratch)) {
    if (name.endsWith('.vsix')) {
      const match = VC_DLL.exec(file.replaceAll('\\', '/'));
      if (match?.[2]) await copyFile(file, join(server, match[2].toLowerCase()));
    } else await copyFile(file, join(server, basename(file)));
  }
}

async function stage(backend: Backend, sources: Source[], target: string, lock: EngineLock): Promise<string> {
  const root = join(stagingDir(), `${lock.tag}-${backend}`);
  await rm(root, { recursive: true, force: true });
  const [first, ...extras] = sources;
  if (!first) throw new EngineFailed('no_build', `no ${backend} engine build for ${target}`);
  const tree = join(root, 'tree');
  await unpackArchive(first.dest, tree);
  const binary = await findFile(tree, serverName(target));
  if (!binary) throw new EngineFailed('no_server', 'the engine archive holds no llama-server');
  const server = dirname(binary);
  for (const [index, extra] of extras.entries()) await addRuntime(extra.dest, server, join(root, `extra-${index}`));
  await chmod(binary, EXECUTABLE);
  return server;
}

async function publish(server: string, folder: string): Promise<void> {
  await mkdir(dirname(folder), { recursive: true });
  const previous = `${folder}.previous`;
  await rm(previous, { recursive: true, force: true });
  const had = await stat(folder).then(() => true).catch(notInstalled);
  if (had) await rename(folder, previous);
  try { await rename(server, folder); } catch (error) { if (had) await rename(previous, folder); throw error; }
  await rm(previous, { recursive: true, force: true });
}

export interface InstallRun extends Omit<DownloadRun, 'partials'> { onUnpack?: () => void; onCheck?: () => void }

export async function installEngine(backend: Backend, run: InstallRun, target = currentTarget(), lock = ENGINE_LOCK): Promise<Engine> {
  const sources = engineSources(backend, target, lock);
  await download(sources, { ...run, partials: partialsDir() });
  run.onUnpack?.();
  const server = await stage(backend, sources, target, lock);
  run.onCheck?.();
  const version = await engineVersion(join(server, serverName(target)));
  if (version !== lock.tag) throw new EngineFailed('did_not_start', `the engine reports build ${version}, not the pinned ${lock.tag}`, version);
  await writeFile(join(server, ENGINE_FACTS), JSON.stringify({ tag: lock.tag, backend, target, version, sha256: sources.map((s) => s.sha256) }));
  const folder = engineFolder(backend, lock);
  await publish(server, folder);
  await rm(join(stagingDir(), `${lock.tag}-${backend}`), { recursive: true, force: true });
  for (const source of sources) await rm(source.dest, { force: true });
  return { tag: lock.tag, backend, folder, binary: join(folder, serverName(target)), version };
}

export async function installedBackends(lock = ENGINE_LOCK): Promise<Backend[]> {
  const names = await readdir(enginesDir()).catch(noEngines);
  const prefix = `${lock.tag}-`;
  return names.filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length)).filter((name): name is Backend => Object.hasOwn(lock.backends, name));
}
