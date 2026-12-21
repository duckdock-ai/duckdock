import { createHash } from 'node:crypto';
import { PATCH_TOOL } from './duckdock/patchText.js';
import type { PluginHook } from './pluginParts.js';

export const SESSION_FLAGS_SOURCE = '/<session-flags>/config.toml';
const PRE_TOOL_USE = 'PreToolUse';
const PRE_TOOL_USE_KEY = 'pre_tool_use';
const FIRST = 0;
const HASH_PREFIX = 'sha256:';
const SUBAGENT_TOOL = 'Agent';
const CODEX_SUBAGENT_TOOL = 'spawn_agent';

export interface CommandHook { command: string; timeout: number }
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const sorted = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key] ?? null)]));
};

export function hookHash(event: string, matcher: string | null, handler: Record<string, Json>): string {
  const identity: Record<string, Json> = { event_name: event, hooks: [handler], ...(matcher === null ? {} : { matcher }) };
  return HASH_PREFIX + createHash('sha256').update(JSON.stringify(sorted(identity))).digest('hex');
}

const handlerOf = (hook: CommandHook): Record<string, Json> => ({ type: 'command', command: hook.command, timeout: hook.timeout, async: false, onFailure: 'block' });
const quoted = (value: string) => JSON.stringify(value);

const CODEX_EVENTS: Record<string, string> = {
  PreToolUse: PRE_TOOL_USE_KEY, PermissionRequest: 'permission_request', PostToolUse: 'post_tool_use', PreCompact: 'pre_compact', PostCompact: 'post_compact',
  SessionStart: 'session_start', SessionEnd: 'session_end', UserPromptSubmit: 'user_prompt_submit', SubagentStart: 'subagent_start', SubagentStop: 'subagent_stop', Stop: 'stop',
};
export const CODEX_HOOK_EVENTS = Object.keys(CODEX_EVENTS);
const SHORT_EVENTS = new Set(['session_end']);
const SHORT_MAX_S = 3;
const MIN_S = 1;

interface Group { matcher: string | null; handler: Record<string, Json>; text: string }
const timeoutOf = (key: string, seconds: number): number => (SHORT_EVENTS.has(key) ? Math.min(Math.max(seconds, MIN_S), SHORT_MAX_S) : Math.max(seconds, MIN_S));
const shellQuoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

export function pluginHookCommand(hook: PluginHook, windows: boolean): string {
  if (windows || !Object.keys(hook.env).length) return hook.command;
  return `export ${Object.entries(hook.env).map(([name, value]) => `${name}=${shellQuoted(value)}`).join(' ')}; ${hook.command}`;
}

function pluginGroup(hook: PluginHook, key: string, windows: boolean): Group {
  const command = pluginHookCommand(hook, windows);
  const timeout = timeoutOf(key, hook.timeout);
  const handler: Record<string, Json> = { type: 'command', command, timeout, async: hook.async };
  return { matcher: hook.matcher || null, handler, text: `{ type = "command", command = ${quoted(command)}, timeout = ${timeout}, async = ${hook.async} }` };
}

export function hooksConfig(guard: CommandHook, plugins: PluginHook[] = [], windows = false): string {
  const guarded: Group = { matcher: null, handler: handlerOf(guard), text: `{ type = "command", command = ${quoted(guard.command)}, timeout = ${guard.timeout}, onFailure = "block" }` };
  const events = new Map<string, Group[]>([[PRE_TOOL_USE, [guarded]]]);
  for (const hook of plugins) {
    const key = CODEX_EVENTS[hook.event];
    if (key) events.set(hook.event, [...(events.get(hook.event) ?? []), pluginGroup(hook, key, windows)]);
  }
  const tables = [...events].map(([event, groups]) => `${event} = [${groups.map((group) => `{ ${group.matcher === null ? '' : `matcher = ${quoted(group.matcher)}, `}hooks = [${group.text}] }`).join(', ')}]`);
  const states = [...events].flatMap(([event, groups]) => groups.map((group, at) => {
    const key = CODEX_EVENTS[event] ?? PRE_TOOL_USE_KEY;
    return `${quoted(`${SESSION_FLAGS_SOURCE}:${key}:${at}:${FIRST}`)} = { trusted_hash = ${quoted(hookHash(key, group.matcher, group.handler))} }`;
  }));
  return `{ ${tables.join(', ')}, state = { ${states.join(', ')} } }`;
}

export const guardHookConfig = (hook: CommandHook): string => hooksConfig(hook);

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {});

export function guardedCall(tool: string, input: unknown): { tool: string; input: Record<string, unknown> } {
  const fields = objectOf(input);
  if (tool === PATCH_TOOL) return { tool, input: { input: text(fields.command) } };
  if (tool === CODEX_SUBAGENT_TOOL) return { tool: SUBAGENT_TOOL, input: { ...fields, ...(typeof fields.agent_type === 'string' ? { subagent_type: fields.agent_type } : {}) } };
  return { tool, input: fields };
}

export const allowHook = (context: string): string => JSON.stringify(context ? { hookSpecificOutput: { hookEventName: PRE_TOOL_USE, additionalContext: context } } : {});
export const denyHook = (reason: string): string => JSON.stringify({ hookSpecificOutput: { hookEventName: PRE_TOOL_USE, permissionDecision: 'deny', permissionDecisionReason: reason } });
