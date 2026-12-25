import type { Measured } from './contextUsage.js';
import type { RulesFiles, RulesGiven } from './projectRules.js';
import type { PluginParts } from './pluginParts.js';
import type { Effort } from '../../platform/effort.shared.js';
import type { Pulse } from '../pulse.shared.js';
import type { ModelErrorKind } from './duckdock/transcript.js';
import type { SubagentSpend } from '../runSpend.js';
import type { ToolApp } from '../mcpApps.shared.js';
export const SUMMARY_CHARS = 160;
export const RESULT_TEXT_CHARS = 500;
export const RESULT_OUTPUT_CHARS = 6000;
export const NETWORK_ASK = 'SandboxNetworkAccess';
export const MALFORMED_CALL = 'DuckDockMalformedCall';

export interface Clock { started: number; limitMs: number }
export interface GuardVerdict { allow: boolean; reason?: string; host?: string; page?: { host: string; url: string }; search?: string; note?: string; end?: string }
export interface ToolOutcome { tool: string; input: Record<string, unknown>; ok: boolean; ms: number; output: string }
export interface AfterVerdict { note?: string; end?: string }

export interface Picture { type: string; data: string }
export type Steered = string | { text: string; images: Picture[]; id?: string };

export type ToolSpec = ({ command: string; args: string[]; env?: Record<string, string> } | { type: 'http'; url: string; headers: Record<string, string> });

export interface NativeTool {
  name: string;
  description: string;
  effect?: 'read' | 'write' | 'destructive';
  loaded?: boolean;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run(args: Record<string, unknown>): ToolReply | Promise<ToolReply>;
}
export type ToolReply = string | { text: string; pictures: Picture[] };
export const replyText = (reply: ToolReply): string => (typeof reply === 'string' ? reply : reply.text);

export interface Inbox { take(): Steered[] }

export type NearKnowledge = (paths: string[], given: (key: string, text: string) => boolean) => { key: string; text: string }[];
export interface KnowledgeGiven { touched(input: Record<string, unknown>): string; forget(): void }
export interface Program { file: string; args: string[] }
export interface RunAsk { interactive: boolean; env: string[]; cwd: string }
export interface RunsAt {
  here: boolean;
  confines: boolean;
  through(program: Program, ask: RunAsk): Program;
  reverse(port: number): Promise<void>;
  env: Record<string, string>;
}
export const madeNames = (env: Record<string, string | undefined>): string[] => Object.keys(env).filter((name) => env[name] !== process.env[name]);
export const throughPlace = (at: RunsAt | undefined, program: Program, ask: RunAsk): Program => (at ? at.through(program, ask) : program);

export interface RunSpec {
  cwd: string;
  at?: RunsAt;
  taskId?: string | null;
  connectionId?: string;
  native?: NativeTool[];
  prompt: string;
  promptId?: string;
  images?: Picture[];
  systemPrompt: string;
  base?: 'coding' | 'harness' | 'none';
  model: string;
  effort?: Effort;
  maxTurns: number;
  maxOutput?: number;
  sessionId: string | null;
  resumeAt?: string | null;
  fork?: boolean;
  keep?: boolean;
  compact?: boolean;
  halt?: AbortSignal;
  streams?: boolean;
  builtins?: string[];
  readsOnly?: boolean;
  reads?: string[];
  abort: AbortController;
  env: Record<string, string>;
  tools: Record<string, ToolSpec>;
  withoutTools?: string[];
  repoSettings?: boolean;
  rulesFiles?: RulesFiles;
  rulesHeld?: boolean;
  rulesGiven?: RulesGiven;
  nearKnowledge?: NearKnowledge;
  knowledgeGiven?: KnowledgeGiven;
  guard: (tool: string, input: Record<string, unknown>, counted: boolean) => GuardVerdict | Promise<GuardVerdict>;
  after?: (outcome: ToolOutcome) => AfterVerdict;
  inbox?: Inbox;
  clock?: Clock;
  asksPerson?: boolean;
  waitsOnPerson?: () => boolean;
  resumedAfterPerson?: boolean;
  isolation?: Isolation;
  localPorts?: () => number[];
  plugins?: string[];
  pluginConfigs?: Record<string, { options: Record<string, unknown> }>;
  pluginParts?: PluginParts;
}

export interface LocalReach { any: boolean; ports: number[]; never: number[]; sockets: string[] }
export interface ShutReads { folders: string[]; passable: string[]; kept: string[]; loose: string[] }
export interface Isolation { write: string[]; denyWrite: string[]; denyRead: string[]; read: string[]; local: LocalReach; shut?: ShutReads; trustStore?: boolean }

export type Drafted =
  | { kind: 'message' }
  | { kind: 'block'; index: number; block: 'text' | 'thinking' | 'tool'; name?: string }
  | { kind: 'delta'; index: number; text: string }
  | { kind: 'retry'; attempt: number; max: number; delayMs: number; error: string }
  | { kind: 'status'; compacting: boolean };

export type AgentEvent =
  | { type: 'started'; sessionId: string; model?: string }
  | { type: 'message'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'draft'; draft: Drafted }
  | { type: 'tool_call'; name: string; summary: string; id?: string; input?: unknown }
  | { type: 'tool_result'; ok: boolean; text: string; id?: string; output?: string; images?: Picture[]; data?: unknown; ms?: number; app?: ToolApp }
  | { type: 'subagent'; spend: SubagentSpend }
  | { type: 'usage'; turns: number }
  | { type: 'limited'; until: number | null }
  | { type: 'pulse'; pulse: Pulse }
  | { type: 'compacted'; before: number; after: number; how?: 'pruned' | 'summary' }
  | { type: 'thinking_lost'; blocks: number; reason: string; fallback: boolean }
  | { type: 'context'; measured: Measured; fill?: ContextFilled }
  | { type: 'finished'; ok: boolean; error?: string; kind?: ModelErrorKind; outOfTurns?: boolean; sessionGone?: boolean; summary?: string };

export interface ContextFilled { total: number; max: number; model: string; parts: { id: string; name: string; tokens: number; kind: string }[] }

export type AgentEventOf<K extends AgentEvent['type']> = Extract<AgentEvent, { type: K }>;
export type AgentEventHandlers<C> = { [K in AgentEvent['type']]: (ev: AgentEventOf<K>, ctx: C) => void };
const unhandled = (ev: never): never => { throw new Error(`Unknown agent event: ${JSON.stringify(ev)}`); };
export const noAgentEvents: AgentEventHandlers<unknown> = { started: () => {}, message: () => {}, thinking: () => {}, draft: () => {}, tool_call: () => {}, tool_result: () => {}, usage: () => {}, limited: () => {}, pulse: () => {}, subagent: () => {}, compacted: () => {}, thinking_lost: () => {}, context: () => {}, finished: () => {} };

export function handleAgentEvent<C>(handlers: AgentEventHandlers<C>, ev: AgentEvent, ctx: C): void {
  switch (ev.type) {
    case 'started': return handlers.started(ev, ctx);
    case 'message': return handlers.message(ev, ctx);
    case 'thinking': return handlers.thinking(ev, ctx);
    case 'draft': return handlers.draft(ev, ctx);
    case 'tool_call': return handlers.tool_call(ev, ctx);
    case 'tool_result': return handlers.tool_result(ev, ctx);
    case 'context': return handlers.context(ev, ctx);
    case 'usage': return handlers.usage(ev, ctx);
    case 'limited': return handlers.limited(ev, ctx);
    case 'pulse': return handlers.pulse(ev, ctx);
    case 'subagent': return handlers.subagent(ev, ctx);
    case 'compacted': return handlers.compacted(ev, ctx);
    case 'thinking_lost': return handlers.thinking_lost(ev, ctx);
    case 'finished': return handlers.finished(ev, ctx);
    default: return unhandled(ev);
  }
}

export const RUNTIME_NEEDS = ['guard', 'turnLimit', 'subagentLimit', 'readOnly', 'isolation', 'hosts', 'askPerson', 'tokens', 'pictures'] as const;
export type RuntimeNeed = typeof RUNTIME_NEEDS[number];
export const SANDBOXED_NEEDS: ReadonlySet<RuntimeNeed> = new Set(['isolation', 'readOnly', 'hosts']);
export interface RuntimeCommand { name: string; description: string; hint: string }
export interface SessionHistory {
  chain(sessionId: string, cwd: string): Promise<string[]>;
  fork(sessionId: string, cwd: string, title: string, upTo: string | null): Promise<string>;
}

export interface AgentRuntime {
  id: string;
  label: string;
  meets(need: RuntimeNeed): boolean;
  forks?: boolean;
  ownTools?: boolean;
  guardsEveryCall?: boolean;
  steers?: boolean;
  compacts?: boolean;
  history?: SessionHistory;
  commands?(spec: RunSpec): Promise<RuntimeCommand[]>;
  measure?(spec: RunSpec): Promise<Measured | null>;
  available(): Promise<boolean>;
  refusal?(connectionId: string, model: string): Promise<string | null>;
  searches?(connectionId: string, model: string, isolated: boolean): boolean;
  start(spec: RunSpec): AsyncIterable<AgentEvent>;
  sessionFiles?(cwd: string, env: Record<string, string>): string[];
  sandboxShuts?(env: Record<string, string>): string[];
  placeRefusal?(at: RunsAt, cwd: string, place: string): Promise<string | null>;
}

export function summarize(input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const v = i.file_path ?? i.command ?? i.pattern ?? i.description ?? i.url ?? i.query ?? i.path ?? '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > SUMMARY_CHARS ? s.slice(0, SUMMARY_CHARS) + '…' : s;
}
