import { createHash } from 'node:crypto';
import { PATCH_TOOL } from './duckdock/patchText.js';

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

export function guardHookConfig(hook: CommandHook): string {
  const key = `${SESSION_FLAGS_SOURCE}:${PRE_TOOL_USE_KEY}:${FIRST}:${FIRST}`;
  const trusted = hookHash(PRE_TOOL_USE_KEY, null, handlerOf(hook));
  const handler = `{ type = "command", command = ${quoted(hook.command)}, timeout = ${hook.timeout}, onFailure = "block" }`;
  return `{ ${PRE_TOOL_USE} = [{ hooks = [${handler}] }], state = { ${quoted(key)} = { trusted_hash = ${quoted(trusted)} } } }`;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {});

export function guardedCall(tool: string, input: unknown): { tool: string; input: Record<string, unknown> } {
  const fields = objectOf(input);
  if (tool === PATCH_TOOL) return { tool, input: { input: text(fields.command) } };
  if (tool === CODEX_SUBAGENT_TOOL) return { tool: SUBAGENT_TOOL, input: fields };
  return { tool, input: fields };
}

export const allowHook = (context: string): string => JSON.stringify(context ? { hookSpecificOutput: { hookEventName: PRE_TOOL_USE, additionalContext: context } } : {});
export const denyHook = (reason: string): string => JSON.stringify({ hookSpecificOutput: { hookEventName: PRE_TOOL_USE, permissionDecision: 'deny', permissionDecisionReason: reason } });
