import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { UPDATE_REPOSITORY } from '../app/feed.js';
import { DESKTOP, ROOT, SERVER_ENTRY, WEB_DIST, buildInterface, bundleApp, run } from './steps.js';

const STAGE = join(DESKTOP, 'out');
const RELEASE = join(DESKTOP, 'release');
const WINDOWS = process.platform === 'win32';
const SERVER_EXECUTABLE = WINDOWS ? 'duckdock-server.exe' : 'duckdock-server';
const AGENT_BINARY = WINDOWS ? 'claude.exe' : 'claude';
const AGENT_SDK = '@anthropic-ai/claude-agent-sdk';
const BROWSER_SERVER = '@playwright/mcp';
const SERVER_SOURCE = join(ROOT, 'server');
const STAGED_MODULES = join(STAGE, 'server', 'node_modules');
const Manifest = z.object({ version: z.string(), dependencies: z.record(z.string(), z.string()).default({}) });
const EXECUTABLE_MODE = 0o755;
const FEED_CHANNEL = process.argv.find((one) => one.startsWith('--feed='))?.slice('--feed='.length);

async function compileServer() {
  await run(process.execPath, ['build', '--compile', SERVER_ENTRY, '--outfile', join(STAGE, 'server', SERVER_EXECUTABLE)], ROOT);
}

const packageFolder = (name: string, from: string) => dirname(Bun.resolveSync(`${name}/package.json`, from));
const manifestOf = (folder: string) => Manifest.parse(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')));

function stageAgentBinary() {
  const sdk = packageFolder(AGENT_SDK, SERVER_SOURCE);
  const name = `${AGENT_SDK}-${process.platform}-${process.arch}`;
  const source = packageFolder(name, sdk);
  const target = join(STAGED_MODULES, name);
  mkdirSync(target, { recursive: true });
  for (const file of ['package.json', AGENT_BINARY]) cpSync(join(source, file), join(target, file));
  chmodSync(join(target, AGENT_BINARY), EXECUTABLE_MODE);
  mkdirSync(join(STAGED_MODULES, AGENT_SDK), { recursive: true });
  cpSync(join(sdk, 'package.json'), join(STAGED_MODULES, AGENT_SDK, 'package.json'));
}

function stagePackageTree(name: string, from: string, staged = new Map<string, string>()) {
  const source = packageFolder(name, from);
  const { version, dependencies } = manifestOf(source);
  const known = staged.get(name);
  if (known === version) return;
  if (known) throw new Error(`${name} is needed both as ${known} and as ${version}; the app's flat node_modules holds one.`);
  staged.set(name, version);
  cpSync(source, join(STAGED_MODULES, name), { recursive: true, dereference: true });
  for (const dependency of Object.keys(dependencies)) stagePackageTree(dependency, source, staged);
}

function stageServerFiles() {
  stageAgentBinary();
  stagePackageTree(BROWSER_SERVER, SERVER_SOURCE);
  cpSync(join(SERVER_SOURCE, 'skills'), join(STAGE, 'server', 'skills'), { recursive: true });
}

function publishFlags(): string[] {
  return FEED_CHANNEL ? ['-c.publish.provider=github', `-c.publish.owner=${UPDATE_REPOSITORY.owner}`, `-c.publish.repo=${UPDATE_REPOSITORY.repo}`, `-c.publish.channel=${FEED_CHANNEL}`] : [];
}

rmSync(STAGE, { recursive: true, force: true });
rmSync(RELEASE, { recursive: true, force: true });
await buildInterface();
await bundleApp();
await compileServer();
stageServerFiles();
cpSync(WEB_DIST, join(STAGE, 'web'), { recursive: true });
await run(join(DESKTOP, 'node_modules', '.bin', 'electron-builder'), ['--config', 'electron-builder.json', '--publish', 'never', ...publishFlags()], DESKTOP);
console.log(`desktop: packages are in ${RELEASE}`);
