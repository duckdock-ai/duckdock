import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { getConnection } from '../../../db.js';
import { m } from '../../../platform/i18n.js';
import { DUCKDOCK_TOOL } from '../../../platform/toolServer.js';
import { directApiOf, DUCKDOCK_RUNTIME } from '../../directApi.js';
import { skillsText } from '../codexTools.js';
import { AGENT_RULES, CLAUDE_RULES, missedRules, readable } from '../projectRules.js';
import { NETWORK_ASK, type AgentEvent, type AgentRuntime, type NativeTool, type RunSpec } from '../types.js';
import { fileTools } from './fileTools.js';
import { mcpTools } from './mcpTools.js';
import { hostEnv } from '../hostEnv.js';
import { startProxy } from './proxy.js';
import { sandboxReady } from './sandbox.js';
import { bashTool, type ShellPlace } from './shellTool.js';
import { webFetchTool } from './webFetch.js';
import { runLoop, type LoopTool } from './loop.js';
import { scopeOf } from './scope.js';
import { dbSessionStore } from './dbSessionStore.js';
import type { ModelPort, Part } from './transcript.js';

const anyInput = z.record(z.string(), z.unknown());

export const BASE_PROMPT = [
  'You are a coding agent working in a git working copy. Every relative path is relative to the working copy; you cannot reach files outside it.',
  'Use the tools to read, search and change files and to run commands. Read a file before you change it, and change only what the task needs.',
  'When a tool answers with an error, read it and fix the call instead of repeating it. Calls that only read can be made together in one answer.',
  'Work until the task is done and checked, then answer with a short summary of what changed and how it was verified.',
].join('\n');

export function nativeTool(tool: NativeTool): LoopTool {
  return {
    name: tool.name, guardName: `${DUCKDOCK_TOOL}${tool.name}`, description: tool.description, inputSchema: tool.inputSchema, input: anyInput, parallel: tool.effect === 'read',
    run: async (input) => ({ text: await tool.run(input) }),
  };
}

function rulesOf(cwd: string): string {
  const own = readable(join(cwd, AGENT_RULES))?.trim();
  return [own ? m().projectRulesFrom(AGENT_RULES, own) : '', missedRules(cwd, AGENT_RULES, CLAUDE_RULES)].filter(Boolean).join('\n\n');
}

export const systemOf = (spec: RunSpec): string => [BASE_PROMPT, `Working copy: ${spec.cwd}`, spec.systemPrompt, rulesOf(spec.cwd), skillsText(spec.pluginParts?.skills ?? [])].filter(Boolean).join('\n\n');

export const promptOf = (spec: RunSpec, notes: string[] = []): Part[] => [...(spec.images ?? []).map((picture): Part => ({ type: 'image', picture })), { type: 'text', text: [...notes, spec.prompt].join('\n\n') }];

function portOf(spec: RunSpec): ModelPort | null {
  const connection = spec.connectionId ? getConnection(spec.connectionId) : undefined;
  const api = directApiOf(connection);
  return api && connection ? api.port(connection) : null;
}

export interface Workbench { tools: LoopTool[]; notes: string[]; close(): Promise<void> }

export async function workbench(spec: RunSpec): Promise<Workbench> {
  const scratch = mkdtempSync(join(tmpdir(), 'duckdock-run-'));
  const scope = scopeOf(spec.cwd, spec.isolation?.read ?? [], scratch);
  const proxy = spec.isolation ? await startProxy(async (host) => spec.guard(NETWORK_ASK, { host }, false)) : null;
  const env = { ...hostEnv(), ...spec.env };
  const place: ShellPlace = { scope, env, isolation: spec.isolation ?? null, proxy: proxy?.url ?? null };
  const servers = await mcpTools({ ...spec.tools, ...spec.pluginParts?.mcp }, env);
  return {
    tools: [...fileTools(scope), bashTool(place), webFetchTool(), ...(spec.native ?? []).map(nativeTool), ...servers.tools],
    notes: servers.failed.length ? [`These tool servers did not start, so their tools are missing: ${servers.failed.join('; ')}`] : [],
    close: async () => {
      await servers.close();
      proxy?.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

export const duckdock: AgentRuntime = {
  id: DUCKDOCK_RUNTIME,
  label: 'DuckDock',
  forks: true,
  ownTools: true,
  available: async () => true,

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const port = portOf(spec);
    if (!port) { yield { type: 'finished', ok: false, error: m().needsDirectApi }; return; }
    if (spec.isolation && !sandboxReady()) { yield { type: 'finished', ok: false, error: m().sandboxMissing }; return; }
    const bench = await workbench(spec);
    try {
      yield* runLoop({
        port, model: spec.model, effort: spec.effort, system: systemOf(spec), tools: bench.tools, prompt: promptOf(spec, bench.notes),
        maxTurns: spec.maxTurns, signal: spec.abort.signal, guard: spec.guard, store: dbSessionStore, sessionId: spec.sessionId, fork: spec.fork === true, taskId: spec.taskId ?? null,
      });
    } finally {
      await bench.close();
    }
  },
};
