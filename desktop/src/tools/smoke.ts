import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DESKTOP, installedForUser, run } from './steps.js';
import { listeningIn } from '../../../server/src/platform/listening.js';
import { browserCredential } from '../app/credential.js';
import { LOCAL_KEY_FILE } from '../app/quitGuard.js';

const STAGE = join(DESKTOP, 'out');
const APP_SMOKE = join(DESKTOP, 'src', 'tools', 'appSmoke.ts');
const RELEASE = join(DESKTOP, 'release');
const PRODUCT = 'DuckDock';
const SERVER_EXECUTABLE = process.platform === 'win32' ? 'duckdock-server.exe' : 'duckdock-server';
const PACKAGES: Record<string, RegExp[]> = {
  darwin: [/\.dmg$/, /\.zip$/],
  win32: [/-Setup\.exe$/],
  linux: [/\.AppImage$/],
};
const FEED_SUFFIX: Record<string, string> = { darwin: '-mac', win32: '', linux: '-linux' };
const HEALTH_PATH = '/healthz';
const PAGE_MARK = '<div id="root">';
const READY_WAIT_MS = 60_000;
const READY_POLL_MS = 500;
const STOP_WAIT_MS = 10_000;
const STOPPED_CLEANLY = 0;
const LOOPBACK = '127.0.0.1';
const EXECUTABLE_MODE = 0o755;
const ANY_PORT = 0;
const feedChannel = process.argv.find((one) => one.startsWith('--feed='))?.slice('--feed='.length);
const installed = process.argv.includes('--installed');

interface Resources { server: string; web: string }

function refuse(message: string): never {
  console.error(`desktop smoke: ${message}`);
  process.exit(1);
}

function packageMatching(pattern: RegExp): string {
  const file = (existsSync(RELEASE) ? readdirSync(RELEASE) : []).find((name) => pattern.test(name));
  if (!file) refuse(`no package matching ${pattern} in ${RELEASE}`);
  return join(RELEASE, file);
}

function checkPackages() {
  const made = existsSync(RELEASE) ? readdirSync(RELEASE) : [];
  for (const pattern of PACKAGES[process.platform] ?? []) if (!made.some((file) => pattern.test(file))) refuse(`no package matching ${pattern} in ${RELEASE}: ${made.join(', ')}`);
  const suffix = FEED_SUFFIX[process.platform];
  const feed = feedChannel && suffix !== undefined ? `${feedChannel}${suffix}.yml` : null;
  if (feed && !made.includes(feed)) refuse(`no update description ${feed} in ${RELEASE}`);
  console.log(`desktop smoke: packages ${made.join(', ')}`);
}

const resourcesIn = (folder: string): Resources => ({ server: join(folder, 'server'), web: join(folder, 'web') });

async function installMac(place: string): Promise<Resources> {
  const mount = join(place, 'volume');
  const applications = join(place, 'Applications');
  mkdirSync(mount);
  mkdirSync(applications);
  await run('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount, packageMatching(/\.dmg$/)], place);
  try { await run('ditto', [join(mount, `${PRODUCT}.app`), join(applications, `${PRODUCT}.app`)], place); }
  finally { await run('hdiutil', ['detach', mount], place); }
  return resourcesIn(join(applications, `${PRODUCT}.app`, 'Contents', 'Resources'));
}

async function installWindows(): Promise<Resources> {
  await run(packageMatching(/-Setup\.exe$/), ['/S'], RELEASE);
  const { programs, folders, found } = installedForUser(join('resources', 'server', SERVER_EXECUTABLE));
  if (!found) refuse(`the installer left no ${SERVER_EXECUTABLE} under ${programs}: ${folders.join(', ')}`);
  return resourcesIn(join(found, 'resources'));
}

async function installLinux(place: string): Promise<Resources> {
  const image = join(place, `${PRODUCT}.AppImage`);
  copyFileSync(packageMatching(/\.AppImage$/), image);
  chmodSync(image, EXECUTABLE_MODE);
  await run(image, ['--appimage-extract'], place);
  return resourcesIn(join(place, 'squashfs-root', 'resources'));
}

function install(place: string): Promise<Resources> {
  if (process.platform === 'darwin') return installMac(place);
  if (process.platform === 'win32') return installWindows();
  if (process.platform === 'linux') return installLinux(place);
  refuse(`no install check for ${process.platform}`);
}

async function text(url: string): Promise<string | undefined> {
  try {
    const answer = await fetch(url);
    return answer.ok ? await answer.text() : undefined;
  } catch { return undefined; }
}

async function checkServer(resources: Resources, label: string) {
  const executable = join(resources.server, SERVER_EXECUTABLE);
  if (!existsSync(executable)) refuse(`no server executable at ${executable}`);
  const home = mkdtempSync(join(tmpdir(), 'duckdock-smoke-home-'));
  const server = Bun.spawn([executable], {
    cwd: resources.server,
    stdin: 'pipe',
    stdout: 'inherit',
    stderr: 'inherit',
    env: { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(ANY_PORT), DUCKDOCK_WEB_DIST: resources.web, DUCKDOCK_SERVER_FILES: resources.server },
  });
  const deadline = Date.now() + READY_WAIT_MS;
  let base = '';
  let healthy = false;
  while (!healthy && server.exitCode === null && Date.now() < deadline) {
    const port = listeningIn(home, server.pid);
    base = `http://${LOOPBACK}:${port}`;
    healthy = port !== null && (await text(`${base}${HEALTH_PATH}`)) !== undefined;
    if (!healthy) await Bun.sleep(READY_POLL_MS);
  }
  const page = healthy ? await text(`${base}/`) : undefined;
  const signedIn = healthy ? await browserCredential(base, readFileSync(join(home, LOCAL_KEY_FILE), 'utf8').trim()).then(() => true, (error: unknown) => { console.error(error); return false; }) : false;
  if (server.exitCode === null) await server.stdin.end();
  const ended = await Promise.race([server.exited, Bun.sleep(STOP_WAIT_MS).then(() => null)]);
  if (ended === null) server.kill();
  await server.exited;
  rmSync(home, { recursive: true, force: true });
  if (!healthy) refuse(`the ${label} server did not answer ${HEALTH_PATH} within ${READY_WAIT_MS} ms`);
  if (!signedIn) refuse(`the ${label} server did not sign a window in with the key of its data folder`);
  if (ended !== STOPPED_CLEANLY) refuse(`the ${label} server did not stop cleanly within ${STOP_WAIT_MS} ms of its input closing: ${ended ?? 'still running'}`);
  if (!page?.includes(PAGE_MARK)) refuse(`the ${label} server answered ${HEALTH_PATH} but did not serve the interface page`);
  console.log(`desktop smoke: the ${label} server answers ${HEALTH_PATH}, serves the interface and signs a window in`);
}

checkPackages();
await checkServer(resourcesIn(STAGE), 'packaged');
if (installed) {
  const place = mkdtempSync(join(tmpdir(), 'duckdock-smoke-install-'));
  try { await checkServer(await install(place), 'installed'); }
  finally { rmSync(place, { recursive: true, force: true }); }
  if (process.platform === 'win32') await run(process.execPath, [APP_SMOKE], DESKTOP);
}
