import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { getConnection } from '../../../db.js';
import { m } from '../../../platform/i18n.js';
import { DUCKDOCK_TOOL } from '../../../platform/toolServer.js';
import { directApiOf, DUCKDOCK_RUNTIME } from '../../directApi.js';
import { modelFor } from '../../connections.js';
import { serviceRun } from '../../../settings/config.js';
import { skillsText } from '../codexTools.js';
import { pluginCommands, pluginRoots, withCalledSkill, type SkillRef } from '../pluginParts.js';
import { pluginRun, sessionSource } from './pluginRun.js';
import { READS_ITSELF, nearRules, rulesChain } from '../projectRules.js';
import { NETWORK_ASK, type AgentEvent, type AgentRuntime, type NativeTool, type RunSpec, SANDBOXED_NEEDS } from '../types.js';
import { MCP_CALL_MS, mcpTools } from './mcpTools.js';
import { agentEnv } from '../hostEnv.js';
import { privateReach, startProxy } from './proxy.js';
import { sandboxReady } from './sandbox.js';
import type { ShellPlace } from './shellTool.js';
import { runLoop, type Compactor, type LoopTool } from './loop.js';
import { scopeOf } from './scope.js';
import { builtinTools } from './toolSet.js';
import { dbSessionStore } from './dbSessionStore.js';
import { reapShells, shellLog, type ShellLog } from './shellReaper.js';
import { windowRefusal } from './compaction.js';
import { elapsedNotes } from '../turnsNotice.js';
import type { ModelPort, Part } from './transcript.js';
import type { Search } from './webSearch.js';
import { withFee } from '../../webSearch.js';
import { ANTHROPIC_PICTURE_EDGE } from '../../anthropicApi.js';

const anyInput = z.record(z.string(), z.unknown());

export const BASE_PROMPT = [
  'You are a coding agent working in a git working copy. Every relative path is relative to the working copy; you cannot reach files outside it.',
  'Use the tools to read, search and change files and to run commands. Read a file before you change it, and change only what the task needs.',
  'When a tool answers with an error, read it and fix the call instead of repeating it. Calls that only read can be made together in one answer.',
  'Work until the task is done and checked, then answer with a short summary of what changed and how it was verified.',
].join('\n');

export function nativeTool(tool: NativeTool): LoopTool {
  return {
    name: tool.name, guardName: `${DUCKDOCK_TOOL}${tool.name}`, description: tool.description, inputSchema: tool.inputSchema, input: anyInput, parallel: tool.effect === 'read', deferred: tool.loaded === false,
    run: async (input) => { const reply = await tool.run(input); return typeof reply === 'string' ? { text: reply } : reply; },
  };
}

export const systemOf = (spec: RunSpec, skills: SkillRef[] = spec.pluginParts?.skills ?? []): string => [(spec.base ?? 'coding') === 'coding' ? BASE_PROMPT : '', spec.systemPrompt, rulesChain(spec.cwd, READS_ITSELF.nothing), skillsText(skills)].filter(Boolean).join('\n\n');

const placeOf = (spec: RunSpec): string[] => (spec.sessionId ? [] : [`Working copy: ${spec.cwd}`]);
export const promptOf = (spec: RunSpec, notes: string[] = []): Part[] => [...(spec.images ?? []).map((picture): Part => ({ type: 'image', picture })), { type: 'text', text: [...placeOf(spec), ...notes, spec.prompt].join('\n\n') }];

function portOf(connectionId: string | undefined): ModelPort | null {
  const connection = connectionId ? getConnection(connectionId) : undefined;
  const api = directApiOf(connection);
  return api && connection ? api.port(connection) : null;
}

export function searchOf(connectionId: string | undefined, model: string): Search | null {
  const connection = connectionId ? getConnection(connectionId) : undefined;
  const api = directApiOf(connection);
  if (!api || !connection || !api.searches(connection)) return null;
  return async (query, signal) => {
    const searched = await api.search(connection, query, model, signal);
    return { found: searched.found, failure: searched.failure, spent: withFee(searched, model) };
  };
}

const noLimits = (): null => null;
const SESSION_END = 'other';

async function compactorOf(spec: RunSpec, port: ModelPort): Promise<Compactor | undefined> {
  const picked = serviceRun('compaction', { model: spec.model, connectionId: spec.connectionId ?? null });
  if (picked.model === spec.model && picked.connectionId === (spec.connectionId ?? null)) return undefined;
  const own = picked.connectionId === spec.connectionId ? port : portOf(picked.connectionId ?? undefined);
  if (!own) return undefined;
  const model = modelFor(getConnection(picked.connectionId), picked.model);
  const limits = await own.limits(model).catch(noLimits);
  return limits ? { port: own, model, output: limits.output } : undefined;
}

export interface Workbench { tools: LoopTool[]; notes: string[]; scratch: string; shells: ShellLog; place: ShellPlace; close(): Promise<void> }

export async function workbench(spec: RunSpec): Promise<Workbench> {
  const scratch = mkdtempSync(join(spec.env.TMPDIR ?? tmpdir(), 'duckdock-run-'));
  const scope = scopeOf(spec.cwd, [...(spec.isolation?.read ?? []), ...(spec.reads ?? []), ...pluginRoots(spec.pluginParts)], scratch);
  const proxy = spec.isolation ? await startProxy(async (host) => spec.guard(NETWORK_ASK, { host }, false), undefined, { privates: true }) : null;
  const pages = await startProxy(privateReach(spec.guard), undefined, { privates: true });
  const env = agentEnv(spec.env);
  const shells = shellLog(dbSessionStore);
  const place: ShellPlace = { scope, env, isolation: spec.isolation ?? null, proxy: proxy?.url ?? null, pages: pages.url, processes: shells, localPorts: spec.localPorts, at: spec.at };
  const servers = await mcpTools({ ...spec.tools, ...spec.pluginParts?.mcp }, env, MCP_CALL_MS, spec.cwd);
  const builtins = builtinTools(place, spec.model, searchOf(spec.connectionId, spec.model));
  const without = new Set(spec.withoutTools ?? []);
  const given = spec.builtins ? new Set(spec.builtins) : null;
  return {
    tools: [...builtins.tools.filter((tool) => !given || given.has(tool.name)), ...(spec.native ?? []).map(nativeTool), ...servers.tools].filter((tool) => !without.has(tool.name)),
    scratch,
    shells,
    place,
    notes: servers.failed.length ? [`These tool servers did not start, so their tools are missing: ${servers.failed.join('; ')}`] : [],
    close: async () => {
      builtins.close();
      shells.endAll();
      await servers.close();
      proxy?.close();
      pages.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

export const duckdock: AgentRuntime = {
  id: DUCKDOCK_RUNTIME,
  label: 'DuckDock',
  pictureEdge: (connectionId) => directApiOf(getConnection(connectionId))?.pictureEdge ?? ANTHROPIC_PICTURE_EDGE,
  forks: true,
  ownTools: true,
  guardsEveryCall: true,
  steers: true,
  compacts: true,
  available: async () => true,
  meets: (need) => (SANDBOXED_NEEDS.has(need) ? sandboxReady() : true),
  searches: (connectionId, model) => searchOf(connectionId, model) !== null,
  commands: async (spec) => pluginCommands(spec.pluginParts),
  refusal: async (connectionId, model) => {
    const limits = await portOf(connectionId)?.limits(model).catch(noLimits);
    return limits ? windowRefusal(limits.window) : null;
  },

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const port = portOf(spec.connectionId);
    if (!port) { yield { type: 'finished', ok: false, error: m().needsDirectApi }; return; }
    if (spec.isolation && !sandboxReady()) { yield { type: 'finished', ok: false, error: m().sandboxMissing }; return; }
    if (spec.sessionId && spec.fork !== true) reapShells(dbSessionStore, spec.sessionId);
    const bench = await workbench(spec);
    const compactor = await compactorOf(spec, port);
    const plugins = pluginRun(spec, bench.place, { port, scratch: bench.scratch, system: (own) => [BASE_PROMPT, own].filter(Boolean).join('\n\n'), tools: () => bench.tools });
    const source = sessionSource(spec);
    const started = await plugins.hooks.fire('SessionStart', { source }, source);
    const submitted = await plugins.hooks.fire('UserPromptSubmit', { prompt: spec.prompt });
    if (submitted.blocked !== null) { await bench.close(); yield { type: 'finished', ok: false, error: m().pluginHookStopped(submitted.blocked) }; return; }
    const tools = plugins.agent ? [...bench.tools, plugins.agent] : bench.tools;
    const prompt = promptOf({ ...spec, prompt: withCalledSkill(spec.prompt, spec.pluginParts, plugins.place) }, [...bench.notes, ...started.context, ...submitted.context]);
    try {
      for await (const ev of runLoop({
        port, model: spec.model, effort: spec.effort, system: systemOf(spec, plugins.skills), tools, prompt, hooks: plugins.loop,
        maxTurns: spec.maxTurns, elapsed: elapsedNotes(spec.clock), signal: spec.halt ? AbortSignal.any([spec.abort.signal, spec.halt]) : spec.abort.signal, guard: spec.guard, after: spec.after, store: dbSessionStore, scratch: bench.scratch, inbox: spec.inbox, waitsOnPerson: spec.waitsOnPerson, sessionId: spec.sessionId, fork: spec.fork === true, taskId: spec.taskId ?? null, compactor, streams: spec.streams, compactOnly: spec.compact, nearRules: nearRules(spec.cwd, READS_ITSELF.nothing), nearKnowledge: spec.nearKnowledge,
      })) {
        if (ev.type === 'started') { bench.shells.bind(ev.sessionId); plugins.hooks.boundTo(ev.sessionId); }
        yield ev;
      }
    } finally {
      await plugins.hooks.fire('SessionEnd', { reason: SESSION_END });
      await bench.close();
    }
  },
};
