import { blockedOrigins, browserOrigins } from './policy.js';
import { privateReach, startProxy } from '../agents/adapters/duckdock/proxy.js';
import type { RunSpec } from '../agents/adapters/types.js';
import type { AgentRun } from './agentRun.js';
import { hostsFor, readsPages } from './agentLimits.js';
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { git } from '../platform/git.js';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { packageFolder } from '../platform/serverFiles.js';

const RUN_AS_BUN = { BUN_BE_BUN: '1' };
const IMAGE = /\.(png|jpe?g)$/i;

export function artifactsDir(taskId: string) {
  const dir = join(DUCKDOCK_HOME, 'artifacts', taskId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function listArtifacts(taskId: string) {
  const dir = artifactsDir(taskId);
  return readdirSync(dir).filter((f) => IMAGE.test(f))
    .map((name) => ({ name, ts: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => a.ts - b.ts);
}

export async function collectScreenshots(taskId: string, worktree: string) {
  const untracked = (await git(worktree, 'ls-files', '--others', '--exclude-standard')).split('\n').filter((f) => IMAGE.test(f));
  const dir = artifactsDir(taskId);
  for (const file of untracked) {
    copyFileSync(join(worktree, file), join(dir, basename(file)));
    rmSync(join(worktree, file));
  }
}

const LOOPBACK_THROUGH_PROXY = '<-loopback>';
export function browserServer(taskId: string, hosts: string[] | null, port: number, through: string | null = null) {
  const reach = through ? ['--proxy-server', through, '--proxy-bypass', LOOPBACK_THROUGH_PROXY] : hosts ? ['--allowed-origins', browserOrigins(hosts, port ? [port] : []).join(';')] : [];
  return {
    command: process.execPath,
    env: RUN_AS_BUN,
    args: [join(packageFolder('@playwright/mcp'), 'cli.js'), '--headless', '--isolated', '--viewport-size', '1440x900', '--output-dir', artifactsDir(taskId), '--blocked-origins', blockedOrigins().join(';'), ...reach],
  };
}

export async function browserFor(run: AgentRun, port: number, guard: RunSpec['guard']): Promise<ReturnType<typeof browserServer> | null> {
  if (!port) return null;
  if (!readsPages(run)) return browserServer(run.task.id, hostsFor(run), port);
  const proxy = await startProxy(privateReach(guard), undefined, { privates: true });
  const before = run.closeBridge;
  run.closeBridge = () => { before(); proxy.close(); };
  return browserServer(run.task.id, hostsFor(run), port, proxy.url);
}
