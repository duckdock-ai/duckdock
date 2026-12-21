import { spawn } from 'node:child_process';
import { holdChild } from '../../../platform/serverStop.js';
import { jsonNode, readJson } from '../../../platform/stored.js';
import { madeNames, throughPlace } from '../types.js';
import type { PluginHook } from '../pluginParts.js';
import { allowedProgram } from './programs.js';
import { reach } from './scope.js';
import { commandOf, shellEnv, type ShellPlace } from './shellTool.js';

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStart', 'SubagentStop', 'PreCompact', 'SessionEnd'] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];
export interface HookHeard { context: string[]; blocked: string | null }
export interface HookRunner {
  fire(event: HookEvent, input: Record<string, unknown>, target?: string): Promise<HookHeard>;
  boundTo(sessionId: string): void;
}

const BLOCKING_EXIT = 2;
const MS_IN_SECOND = 1000;
const HOOK_OUTPUT_CHARS = 10_000;
const ANY = new Set(['', '*']);
const TEXT_CONTEXT = new Set<string>(['SessionStart', 'UserPromptSubmit']);
const HEARD_NOTHING: HookHeard = { context: [], blocked: null };

const INPUT_NOT_READ = 'EPIPE';
interface Ran { code: number | null; out: string; err: string }

function matches(matcher: string, target: string | undefined): boolean {
  if (ANY.has(matcher) || target === undefined) return true;
  try { return new RegExp(`^(?:${matcher})$`).test(target); } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return matcher === target;
  }
}

function ranHook(place: ShellPlace, hook: PluginHook, input: string): Promise<Ran> {
  const how = commandOf(place, hook.command);
  const cwd = reach(place.scope, place.scope.cwd, true);
  const env = { ...shellEnv(place), ...hook.env, CLAUDE_PROJECT_DIR: place.scope.cwd };
  const run = throughPlace(place.at, { file: allowedProgram(how.file), args: how.args }, { interactive: false, env: madeNames(env), cwd });
  return new Promise((resolve) => {
    const child = spawn(run.file, run.args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    holdChild(child);
    const ran: Ran = { code: null, out: '', err: '' };
    const timer = setTimeout(() => child.kill('SIGTERM'), hook.timeout * MS_IN_SECOND);
    child.stdout.on('data', (chunk: Buffer) => { ran.out = (ran.out + chunk.toString('utf8')).slice(0, HOOK_OUTPUT_CHARS); });
    child.stderr.on('data', (chunk: Buffer) => { ran.err = (ran.err + chunk.toString('utf8')).slice(0, HOOK_OUTPUT_CHARS); });
    child.stdin.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== INPUT_NOT_READ) ran.err = (ran.err + error.message).slice(0, HOOK_OUTPUT_CHARS); });
    child.on('error', (error) => { clearTimeout(timer); resolve({ ...ran, err: error.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ...ran, code }); });
    child.stdin.end(input);
  });
}

const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {});
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

function parsedOut(out: string): Record<string, unknown> | null {
  const trimmed = out.trim();
  if (!trimmed.startsWith('{')) return null;
  return readJson(trimmed, jsonNode) ?? null;
}

export function heardFrom(event: HookEvent, ran: Ran): HookHeard {
  if (ran.code === BLOCKING_EXIT) return { context: [], blocked: ran.err.trim() || ran.out.trim() };
  if (ran.code !== 0) return HEARD_NOTHING;
  const json = parsedOut(ran.out);
  if (!json) return TEXT_CONTEXT.has(event) && ran.out.trim() ? { context: [ran.out.trim()], blocked: null } : HEARD_NOTHING;
  const own = objectOf(json.hookSpecificOutput);
  const context = textOf(own.additionalContext);
  const denied = textOf(own.permissionDecision) === 'deny' ? textOf(own.permissionDecisionReason) || textOf(json.reason) : '';
  const stopped = json.continue === false ? textOf(json.stopReason) || textOf(json.reason) : '';
  const blocked = textOf(json.decision) === 'block' ? textOf(json.reason) : '';
  const reason = [denied, stopped, blocked].find(Boolean) ?? null;
  return { context: context ? [context] : [], blocked: reason };
}

export function pluginHookRunner(hooks: PluginHook[], place: ShellPlace): HookRunner {
  let sessionId = '';
  return {
    boundTo(id) { sessionId = id; },
    async fire(event, input, target) {
      const chosen = hooks.filter((hook) => hook.event === event && matches(hook.matcher, target));
      if (!chosen.length) return HEARD_NOTHING;
      const body = JSON.stringify({ session_id: sessionId, transcript_path: '', cwd: place.scope.cwd, hook_event_name: event, ...input });
      const waited = chosen.filter((hook) => !hook.async);
      for (const hook of chosen.filter((one) => one.async)) void ranHook(place, hook, body);
      const heard = (await Promise.all(waited.map((hook) => ranHook(place, hook, body)))).map((ran) => heardFrom(event, ran));
      return { context: heard.flatMap((one) => one.context), blocked: heard.map((one) => one.blocked).find((one) => one !== null) ?? null };
    },
  };
}
