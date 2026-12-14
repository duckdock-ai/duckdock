import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, subagentBrief, withoutToolsOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { agentCreate, agentUpdate } from '../src/agents/agentCommands.js';
import { createProject, createTask, getProject, type Stage } from '../src/db.js';
import { runSpend } from '../src/agents/runSpend.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-subagents-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Fan-out', repo_path: copy, base_branch: 'main', slots: 1 });

function runOf(stage: Stage, readOnly = false): AgentRun {
  const task = createTask({ project_id: project.id, title: 'Look into it' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

test('a task agent gets no sub-agents unless its agent or step allows them', () => {
  const researcher = run(agentCreate, { name: 'Researcher', read_only: true }, operator);
  const research = runOf({ id: 's1', name: 'Research', agent_id: researcher.id, kind: 'work' }, true);
  expect(withoutToolsOf(research).withoutTools).toContain('Agent');
  expect(subagentBrief(research)).toBe('');
  const coder = run(agentCreate, { name: 'Coder' }, operator);
  expect(withoutToolsOf(runOf({ id: 's2', name: 'Work', agent_id: coder.id, kind: 'work' })).withoutTools).toEqual(['Agent']);
});

test('an allowed count of sub-agents comes with the rule to start them only when asked, and the next one is refused', async () => {
  const lead = run(agentCreate, { name: 'Splitter' }, operator);
  run(agentUpdate, { id: lead.id, subagents: 2 }, operator);
  const split = runOf({ id: 's3', name: 'Split', agent_id: lead.id, kind: 'work' });
  expect(withoutToolsOf(split).withoutTools ?? []).not.toContain('Agent');
  expect(subagentBrief(split)).toContain('explicitly ask');
  const guard = guardOf(split);
  expect((await guard('Agent', { prompt: 'one' }, true)).allow).toBe(true);
  expect((await guard('Agent', { prompt: 'two' }, true)).allow).toBe(true);
  const third = await guard('Agent', { prompt: 'three' }, true);
  expect(third.allow).toBe(false);
  expect(third.reason).toContain('Finish the work yourself');
  const stepOff = runOf({ id: 's4', name: 'Split', agent_id: lead.id, kind: 'work', limits: { subagents: 0 } });
  expect(withoutToolsOf(stepOff).withoutTools).toContain('Agent');
});
