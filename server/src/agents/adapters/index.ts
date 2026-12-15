import { claudeCode } from './claude.js';
import { codex } from './codex.js';
import { duckdock } from './duckdock/runtime.js';
import type { AgentRuntime } from './types.js';
import { runtimeInstall } from '../connections.js';

export const runtimes: Record<string, AgentRuntime> = { [claudeCode.id]: claudeCode, [codex.id]: codex, [duckdock.id]: duckdock };

export async function runtimeInfo() {
  return Promise.all(Object.values(runtimes).map(async (r) => ({ id: r.id, label: r.label, available: await r.available(), install: runtimeInstall(r.id) })));
}
