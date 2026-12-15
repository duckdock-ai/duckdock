import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createTask, getProject, listNotices, updateProject, type Stage } from '../src/db.js';
import { ELAPSED_NOTE_EVERY_MS, elapsedNotes } from '../src/agents/adapters/turnsNotice.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { leadPrompt } from '../src/chat/chat.js';
import { limitsLine } from '../src/flows/stepBrief.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { problemList, problemResolve } from '../src/improve/problems.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { run } from '../src/platform/command.js';
import { getLanguage, messagesIn, setLanguage } from '../src/platform/i18n.js';
import '../src/tasks/taskTools.js';

const operator = { kind: 'operator' } as const;
const before = getLanguage();
const repo = mkdtempSync(join(tmpdir(), 'duckdock-limits-'));
beforeAll(() => setLanguage('en'));
afterAll(() => { setLanguage(before); rmSync(repo, { recursive: true, force: true }); });
const project = createProject({ name: 'Limits', repo_path: repo, base_branch: 'main', slots: 1 });
const work: ToolContext = { projectId: project.id, taskId: null, author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };

test('the first message names the real limits: turns, the step timeout, the start and what is left of the task budget', () => {
  updateProject(project.id, { task_budget_tokens: 2_000_000 });
  const task = createTask({ project_id: project.id, title: 'Limits' });
  const stage = { id: 's', name: 'Work', agent_id: 'a', kind: 'work', policy: { timeout_minutes: 45 } } as Stage;
  const at = new Date(2026, 11, 14, 9, 5).getTime();
  const line = limitsLine({ task, at: { project: getProject(project.id) ?? project, stage } } as Pick<AgentRun, 'task' | 'at'>, 80, at);
  expect(line).toContain('2026-12-14 09:05');
  expect(line).toContain('80 turns');
  expect(line).toContain('45 minutes');
  expect(line).toContain('2,000,000');
});

test('the elapsed time is shown rarely: once every interval, not after every tool call', () => {
  let now = 0;
  const note = elapsedNotes({ started: 0, limitMs: 3_600_000 }, () => now);
  now = ELAPSED_NOTE_EVERY_MS - 1;
  expect(note()).toBe('');
  now = ELAPSED_NOTE_EVERY_MS;
  expect(note()).toContain('10 minutes');
  now = ELAPSED_NOTE_EVERY_MS + 1;
  expect(note()).toBe('');
  expect(elapsedNotes(undefined, () => ELAPSED_NOTE_EVERY_MS)()).toBe('');
});

test('Claude Code gets the elapsed time after a tool result, in the same note as the turns', async () => {
  const spec: RunSpec = { cwd: repo, prompt: '', systemPrompt: '', model: '', maxTurns: 80, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }) };
  const options = optionsFor(spec, { ...turnsOf(), elapsed: () => 'ten minutes passed' });
  const hook = options.hooks?.PostToolUse?.[0]?.hooks[0];
  const said = await hook?.({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {}, tool_response: '', session_id: 's', transcript_path: '', cwd: repo } as never, 'id', { signal: new AbortController().signal });
  expect(JSON.stringify(said)).toContain('ten minutes passed');
});

test('report_problem is loaded for every role, answers the same every time, and the reports reach For me grouped by task and environment', async () => {
  const task = createTask({ project_id: project.id, title: 'Broken key' });
  const ctx: ToolContext = { ...work, taskId: task.id };
  const review: ToolContext = { ...ctx, readOnly: true, role: 'review' };
  for (const one of [ctx, review]) expect(runToolsOf(one).find((tool) => tool.name === 'report_problem')?.loaded).toBe(true);
  const tool = runToolsOf(ctx).find((one) => one.name === 'report_problem');
  const first = await tool?.run({ what: 'The STRIPE_KEY variable is empty', seen: 'npm test: missing key', place: 'environment' }, ctx);
  const second = await tool?.run({ what: 'the stripe_key variable is  empty', place: 'environment' }, review);
  const third = await tool?.run({ what: 'The task names src/pay.ts, which does not exist' }, ctx);
  const empty = await tool?.run({}, ctx);
  expect(new Set([first, second, third, empty]).size).toBe(1);
  const groups = run(problemList, { project_id: project.id }, operator);
  const environment = groups.find((group) => group.key === 'environment');
  expect(environment?.lines[0]?.times).toBe(2);
  expect(environment?.lines[0]?.tasks).toEqual([task.id]);
  expect(groups.find((group) => group.key === `task:${task.id}`)?.title).toBe('Broken key');
  expect(listNotices(50).filter((notice) => notice.kind === 'problem' && !notice.closed)).toHaveLength(2);
  expect(() => run(problemResolve, { project_id: project.id, group: 'environment' }, { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id })).toThrow();
  run(problemResolve, { project_id: project.id, group: 'environment' }, operator);
  expect(run(problemList, { project_id: project.id }, operator).map((group) => group.key)).toEqual([`task:${task.id}`]);
  expect(listNotices(50).filter((notice) => notice.kind === 'problem' && !notice.closed)).toHaveLength(1);
});

test('the lead agent and the workers are told when delegating pays off, not a fixed number of files', () => {
  expect(leadPrompt('Example', 'main')).not.toMatch(/1[ ,]500/);
  for (const language of ['en', 'ru'] as const) {
    const words = messagesIn(language);
    expect(words.workTools).not.toMatch(/one or two files|один-два файла/);
  }
  expect(messagesIn('en').workTools).toContain('only when it is a separate question');
});
