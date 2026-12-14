import { afterAll, expect, test } from 'bun:test';
import { runSpend } from '../src/agents/runSpend.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HookCallbackMatcher, HookInput } from '@anthropic-ai/claude-agent-sdk';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf } from '../src/flows/agentLimits.js';
import { addToolGuard, toolAllowed } from '../src/flows/extensionPoints.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { createProject, createTask, getProject, type Stage } from '../src/db.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-fails-closed-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const BROKEN_TOOL = 'mcp__broken__explode';
addToolGuard(async (call) => {
  if (call.tool === BROKEN_TOOL) throw new Error('the plugin check crashed');
  return { allow: true };
});

const project = createProject({ name: 'Closed', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Work', agent_id: '', kind: 'work' };
function runOf(): AgentRun {
  const task = createTask({ project_id: project.id, title: 'Use a plugin tool' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

test('a plugin check that throws denies the action and says why', async () => {
  const verdict = await toolAllowed({ tool: BROKEN_TOOL, input: {}, agent: 'Coder', who: 'task', project_id: project.id, task_id: null });
  expect(verdict.allow).toBe(false);
  if (verdict.allow) return;
  expect(verdict.reason).toContain('the plugin check crashed');
  const guarded = await guardOf(runOf())(BROKEN_TOOL, {}, true);
  expect(guarded.allow).toBe(false);
  expect(guarded.reason).toContain('the plugin check crashed');
});

const failingGuard = (): never => { throw new Error('guard is down'); };
const spec: RunSpec = { cwd: copy, prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: failingGuard };
const preToolUse = (asksPerson: boolean): HookCallbackMatcher => {
  const hooks = optionsFor({ ...spec, asksPerson }, turnsOf()).hooks?.PreToolUse ?? [];
  const [matcher] = hooks;
  if (!matcher) throw new Error('no PreToolUse hook');
  return matcher;
};
const hookInput = { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'a.txt' }, tool_use_id: 't1', session_id: 's', transcript_path: '', cwd: copy } as unknown as HookInput;

test('Claude Code blocks a call when the guard hook fails, in every mode', async () => {
  for (const asksPerson of [false, true]) {
    const matcher = preToolUse(asksPerson);
    expect(matcher.onFailure).toBe('block');
    const [hook] = matcher.hooks;
    if (!hook) throw new Error('no hook');
    const out = await hook(hookInput, 't1', { signal: new AbortController().signal });
    expect(JSON.stringify(out)).toContain('"permissionDecision":"deny"');
    expect(JSON.stringify(out)).toContain('guard is down');
  }
});

test('Claude Code denies a permission question when the guard fails', async () => {
  const options = optionsFor(spec, turnsOf());
  const decided = await options.canUseTool?.('Write', { file_path: 'a.txt' }, { signal: new AbortController().signal, suggestions: [], toolUseID: 't1' } as never);
  expect(decided?.behavior).toBe('deny');
});
