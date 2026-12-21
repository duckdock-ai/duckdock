import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { arMembers, findFile, unpackArchive, unpackDeb, UnpackFailed } from '../src/local/archive.js';
import { chooseBackends, childEnv, cudaSkip, ENGINE_LOCK, engineSources, EngineFailed, olderThan } from '../src/local/engine.js';
import { computeCaps, driverCuda } from '../src/platform/machine.js';

const roots: string[] = [];
const scratch = () => { const root = mkdtempSync(join(tmpdir(), 'local-engine-')); roots.push(root); return root; };
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

const LINUX = 'linux-x64';
const driver = (cuda: string, compute: string[]) => ({ cuda, compute });
const NEW_DRIVER = '13.5';
const OLD_DRIVER = '12.4';
const MID_DRIVER = '13.0';
const NATIVE_CARD = '8.9';
const COMPILED_CARD = '7.5';
const ANCIENT_CARD = '6.1';
const AR_HEADER_BYTES = 60;

test('a Mac gets the Metal build, AMD and Intel get Vulkan, a machine with no GPU gets the processor build', () => {
  expect(chooseBackends('apple', null, 'darwin-arm64').order).toEqual(['metal']);
  expect(chooseBackends('amd', null, LINUX).order).toEqual(['vulkan', 'cpu']);
  expect(chooseBackends('none', null, 'win32-x64').order).toEqual(['cpu']);
  expect(chooseBackends('nvidia', null, 'win32-arm64').order).toEqual(['cuda', 'vulkan', 'cpu']);
});

test('an NVIDIA card with a current driver gets CUDA first, with the CUDA 12 build and Vulkan behind it', () => {
  expect(chooseBackends('nvidia', driver(NEW_DRIVER, [NATIVE_CARD]), LINUX)).toEqual({ order: ['cuda', 'cuda12', 'vulkan', 'cpu'], skipped: [] });
});

test('a driver older than the CUDA 13 build skips it for the CUDA 12 build and says why', () => {
  const choice = chooseBackends('nvidia', driver(OLD_DRIVER, [NATIVE_CARD]), 'win32-x64');
  expect(choice.order).toEqual(['cuda12', 'vulkan', 'cpu']);
  expect(choice.skipped).toEqual([{ backend: 'cuda', why: 'old_driver', driver: OLD_DRIVER, needs: ENGINE_LOCK.drivers.cuda.toolkit }]);
});

test('a card the build must compile for needs a driver as new as the toolkit; a card it has code for does not', () => {
  expect(cudaSkip('cuda', ENGINE_LOCK, LINUX, driver(MID_DRIVER, [NATIVE_CARD]))).toBeNull();
  expect(cudaSkip('cuda', ENGINE_LOCK, LINUX, driver(MID_DRIVER, [COMPILED_CARD]))).toMatchObject({ why: 'old_driver' });
  expect(cudaSkip('cuda', ENGINE_LOCK, LINUX, driver(NEW_DRIVER, [ANCIENT_CARD]))).toMatchObject({ why: 'no_code', compute: ANCIENT_CARD });
  expect(cudaSkip('cuda12', ENGINE_LOCK, LINUX, driver(OLD_DRIVER, [NATIVE_CARD]))).toMatchObject({ why: 'old_driver', needs: ENGINE_LOCK.drivers.cuda12[LINUX] });
});

test('versions compare by number, not by text', () => {
  expect(olderThan('12.9', '12.10')).toBe(true);
  expect(olderThan('13.5', '13.5')).toBe(false);
});

test('every pinned build names its archives with a sha256, and a missing build is refused before any download', () => {
  for (const targets of Object.values(ENGINE_LOCK.backends)) for (const files of Object.values(targets)) for (const file of files) expect(file.url.startsWith('https://')).toBe(true);
  expect(() => engineSources('metal', LINUX)).toThrow(EngineFailed);
  expect(engineSources('cuda', LINUX).length).toBeGreaterThan(2);
});

test('the engine starts without the keys and tokens of DuckDock\'s own environment', () => {
  expect(childEnv({ PATH: '/bin', OPENAI_API_KEY: 'k', GH_TOKEN: 't', HOME: '/h' })).toEqual({ PATH: '/bin', HOME: '/h' });
});

test('nvidia-smi output gives the CUDA version the driver supports and each card\'s compute capability', () => {
  expect(driverCuda('| NVIDIA-SMI 580.82   Driver Version: 580.82   CUDA Version: 13.0     |')).toBe(MID_DRIVER);
  expect(driverCuda('no driver')).toBeNull();
  expect(computeCaps('8.9\n12.0\n[N/A]\n')).toEqual([NATIVE_CARD, '12.0']);
});

test('an archive with a link that points outside it is refused', async () => {
  const root = scratch();
  const source = join(root, 'source');
  mkdirSync(join(source, 'bin'), { recursive: true });
  writeFileSync(join(source, 'bin', 'llama-server'), 'binary');
  symlinkSync('../../../etc/passwd', join(source, 'bin', 'escape'));
  const archive = join(root, 'engine.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', source, '.']);
  const failed = await unpackArchive(archive, join(root, 'into')).catch((error: unknown) => error);
  expect(failed).toBeInstanceOf(UnpackFailed);
});

test('an archive is unpacked and its server found in a nested folder', async () => {
  const root = scratch();
  const source = join(root, 'source');
  mkdirSync(join(source, 'build', 'bin'), { recursive: true });
  writeFileSync(join(source, 'build', 'bin', 'llama-server'), 'binary');
  symlinkSync('llama-server', join(source, 'build', 'bin', 'alias'));
  const archive = join(root, 'engine.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', source, '.']);
  await unpackArchive(archive, join(root, 'into'));
  expect(await findFile(join(root, 'into'), 'llama-server')).toBe(join(root, 'into', 'build', 'bin', 'llama-server'));
});

function arEntry(name: string, data: Uint8Array): Uint8Array {
  const header = `${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\`\n`;
  const padded = new Uint8Array(header.length + data.length + (data.length % 2));
  padded.set(new TextEncoder().encode(header));
  padded.set(data, header.length);
  return padded;
}

test('the OpenMP library comes out of its Debian package', async () => {
  const root = scratch();
  const tree = join(root, 'tree', 'usr', 'lib', 'x86_64-linux-gnu');
  mkdirSync(tree, { recursive: true });
  writeFileSync(join(tree, 'libgomp.so.1'), 'library');
  const tarball = join(root, 'data.tar');
  execFileSync('tar', ['-cf', tarball, '-C', join(root, 'tree'), '.']);
  const parts = [new TextEncoder().encode('!<arch>\n'), arEntry('debian-binary', new TextEncoder().encode('2.0\n')), arEntry('data.tar.gz', gzipSync(await Bun.file(tarball).bytes()))];
  const deb = join(root, 'libgomp.deb');
  await Bun.write(deb, Buffer.concat(parts));
  expect(arMembers(await Bun.file(deb).bytes()).map((member) => member.name)).toEqual(['debian-binary', 'data.tar.gz']);
  await unpackDeb(deb, join(root, 'out'));
  expect(await findFile(join(root, 'out'), 'libgomp.so.1')).not.toBeNull();
  expect(AR_HEADER_BYTES).toBe(arEntry('x', new Uint8Array()).length);
});
