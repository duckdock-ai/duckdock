import { blockedOrigins, browserOrigins } from './policy.js';
import { privateReach, startProxy } from '../agents/adapters/duckdock/proxy.js';
import type { RunSpec } from '../agents/adapters/types.js';
import type { AgentRun } from './agentRun.js';
import { hostsFor, readsPages } from './agentLimits.js';
import { copyFileSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { fileInside } from '../platform/fileInside.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { packageFolder } from '../platform/serverFiles.js';

const RUN_AS_BUN = { BUN_BE_BUN: '1' };
const IMAGE = /\.(png|jpe?g)$/i;
export const BROWSER_TOOLS = 'playwright';
const BROWSER_PREFIX = `mcp__${BROWSER_TOOLS}__`;
const savedFile = z.object({ filename: z.string().min(1) });
const realOf = (path: string): string => { try { return realpathSync(path); } catch { return path; } };
const within = (root: string, path: string): string | null => { const inner = relative(root, path); return inner && !inner.startsWith('..') && !isAbsolute(inner) ? inner : null; };

export function browserWrote(tool: string, input: unknown, worktree: string): string | null {
  const asked = tool.startsWith(BROWSER_PREFIX) ? savedFile.safeParse(input).data?.filename : undefined;
  if (!asked) return null;
  const target = resolve(worktree, asked);
  return within(resolve(worktree), target) ?? within(realOf(worktree), target);
}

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

export function collectScreenshots(taskId: string, worktree: string, wrote: readonly string[]): void {
  const dir = artifactsDir(taskId);
  for (const inner of wrote.filter((path) => IMAGE.test(path))) {
    const file = fileInside(worktree, join(worktree, inner));
    if (!file) continue;
    copyFileSync(file, join(dir, basename(file)));
    rmSync(file);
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
