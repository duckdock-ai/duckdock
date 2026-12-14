import type { Measured } from './contextUsage.js';
import type { SkillRef } from './codexTools.js';
import type { Effort } from '../../platform/effort.shared.js';
import type { Pulse } from '../pulse.shared.js';
import type { ModelErrorKind } from './duckdock/transcript.js';
import type { SubagentSpend } from '../runSpend.js';
export const SUMMARY_CHARS = 160;
export const RESULT_TEXT_CHARS = 500;
export const RESULT_OUTPUT_CHARS = 6000;
export const NETWORK_ASK = 'SandboxNetworkAccess';
export const MALFORMED_CALL = 'DuckDockMalformedCall';

export interface GuardVerdict { allow: boolean; reason?: string; host?: string; note?: string; end?: string }
export interface ToolOutcome { tool: string; input: Record<string, unknown>; ok: boolean; ms: number }
export interface AfterVerdict { note?: string; end?: string }

export type ToolSpec = ({ command: string; args: string[]; env?: Record<string, string> } | { type: 'http'; url: string; headers: Record<string, string> });

export interface NativeTool {
  name: string;
  description: string;
  effect?: 'read' | 'write' | 'destructive';
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run(args: Record<string, unknown>): string | Promise<string>;
}

export interface Inbox { take(): string[] }

export interface RunSpec {
  cwd: string;
  taskId?: string | null;
  connectionId?: string;
  native?: NativeTool[];
  prompt: string;
  images?: { type: string; data: string }[];
  systemPrompt: string;
  model: string;
  effort?: Effort;
  maxTurns: number;
  sessionId: string | null;
  fork?: boolean;
  abort: AbortController;
  env: Record<string, string>;
  tools: Record<string, ToolSpec>;
  withoutTools?: string[];
  repoSettings?: boolean;
  guard: (tool: string, input: Record<string, unknown>, counted: boolean) => GuardVerdict | Promise<GuardVerdict>;
  after?: (outcome: ToolOutcome) => AfterVerdict;
  inbox?: Inbox;
  asksPerson?: boolean;
  waitsOnPerson?: () => boolean;
  resumedAfterPerson?: boolean;
  isolation?: Isolation;
  localPorts?: () => number[];
  plugins?: string[];
  pluginConfigs?: Record<string, { options: Record<string, unknown> }>;
  pluginParts?: { skills: SkillRef[]; mcp: Record<string, ToolSpec> };
}

export interface LocalReach { any: boolean; ports: number[]; never: number[] }
export interface Isolation { write: string[]; denyWrite: string[]; denyRead: string[]; read: string[]; local: LocalReach }

export type AgentEvent =
  | { type: 'started'; sessionId: string; model?: string }
  | { type: 'message'; text: string }
  | { type: 'tool_call'; name: string; summary: string; id?: string; input?: unknown }
  | { type: 'tool_result'; ok: boolean; text: string; id?: string; output?: string; images?: { type: string; data: string }[]; ms?: number }
  | { type: 'subagent'; spend: SubagentSpend }
  | { type: 'usage'; turns: number }
  | { type: 'limited'; until: number | null }
  | { type: 'pulse'; pulse: Pulse }
  | { type: 'compacted'; before: number; after: number }
  | { type: 'context'; measured: Measured }
  | { type: 'finished'; ok: boolean; error?: string; kind?: ModelErrorKind; outOfTurns?: boolean };

export type AgentEventOf<K extends AgentEvent['type']> = Extract<AgentEvent, { type: K }>;
export type AgentEventHandlers<C> = { [K in AgentEvent['type']]: (ev: AgentEventOf<K>, ctx: C) => void };
const unhandled = (ev: never): never => { throw new Error(`Unknown agent event: ${JSON.stringify(ev)}`); };
export const noAgentEvents: AgentEventHandlers<unknown> = { started: () => {}, message: () => {}, tool_call: () => {}, tool_result: () => {}, usage: () => {}, limited: () => {}, pulse: () => {}, subagent: () => {}, compacted: () => {}, context: () => {}, finished: () => {} };

export function handleAgentEvent<C>(handlers: AgentEventHandlers<C>, ev: AgentEvent, ctx: C): void {
  switch (ev.type) {
    case 'started': return handlers.started(ev, ctx);
    case 'message': return handlers.message(ev, ctx);
    case 'tool_call': return handlers.tool_call(ev, ctx);
    case 'tool_result': return handlers.tool_result(ev, ctx);
    case 'context': return handlers.context(ev, ctx);
    case 'usage': return handlers.usage(ev, ctx);
    case 'limited': return handlers.limited(ev, ctx);
    case 'pulse': return handlers.pulse(ev, ctx);
    case 'subagent': return handlers.subagent(ev, ctx);
    case 'compacted': return handlers.compacted(ev, ctx);
    case 'finished': return handlers.finished(ev, ctx);
    default: return unhandled(ev);
  }
}

export const RUNTIME_NEEDS = ['guard', 'turnLimit', 'subagentLimit', 'readOnly', 'isolation', 'hosts', 'askPerson', 'tokens'] as const;
export type RuntimeNeed = typeof RUNTIME_NEEDS[number];
export const SANDBOXED_NEEDS: ReadonlySet<RuntimeNeed> = new Set(['isolation', 'readOnly', 'hosts']);

export interface AgentRuntime {
  id: string;
  label: string;
  meets(need: RuntimeNeed): boolean;
  forks?: boolean;
  ownTools?: boolean;
  steers?: boolean;
  available(): Promise<boolean>;
  refusal?(connectionId: string, model: string): Promise<string | null>;
  start(spec: RunSpec): AsyncIterable<AgentEvent>;
  sessionFiles?(cwd: string, env: Record<string, string>): string[];
  sandboxShuts?(env: Record<string, string>): string[];
}

export function summarize(input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const v = i.file_path ?? i.command ?? i.pattern ?? i.description ?? i.url ?? i.query ?? i.path ?? '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > SUMMARY_CHARS ? s.slice(0, SUMMARY_CHARS) + '…' : s;
}
