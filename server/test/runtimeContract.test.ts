import { afterAll, expect, test } from 'bun:test';
import { runSpend } from '../src/agents/runSpend.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { needsOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { contractRefusal } from '../src/agents/adapters/contract.js';
import { runtimes } from '../src/agents/adapters/index.js';
import { RUNTIME_NEEDS, type RuntimeNeed } from '../src/agents/adapters/types.js';
import { createProject, createTask, getProject, updateProject, type Stage } from '../src/db.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-runtime-contract-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const stage: Stage = { id: 's', name: 'Review', agent_id: '', kind: 'review' };

function runOf(projectId: string, readOnly: boolean): AgentRun {
  const task = createTask({ project_id: projectId, title: 'Look' });
  const at = { project: getProject(projectId) ?? createProject({ name: 'x', repo_path: copy, base_branch: 'main', slots: 1 }), pipeline: { id: 'p', name: 'p', max_loops: 1, stages: [], edges: [] } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

test('a run asks for the limits its step and project need', () => {
  const open = createProject({ name: 'Open', repo_path: copy, base_branch: 'main', slots: 1 });
  updateProject(open.id, { isolation: 'off' });
  expect(needsOf(runOf(open.id, true))).toEqual(['guard', 'turnLimit', 'subagentLimit', 'readOnly', 'isolation']);
  expect(needsOf(runOf(open.id, false))).toEqual(['guard', 'turnLimit', 'subagentLimit']);
  const boxed = createProject({ name: 'Boxed', repo_path: copy, base_branch: 'main', slots: 1 });
  updateProject(boxed.id, { task_budget_tokens: 1000 });
  expect(needsOf(runOf(boxed.id, false))).toEqual(['guard', 'turnLimit', 'subagentLimit', 'isolation', 'hosts', 'askPerson', 'tokens']);
});

test('every runtime declares every limit, and a missing one refuses the step with its words', () => {
  for (const runtime of Object.values(runtimes)) for (const need of RUNTIME_NEEDS) expect(typeof runtime.meets(need)).toBe('boolean');
  const noTokens = { label: 'Quiet', meets: (need: RuntimeNeed) => need !== 'tokens' };
  expect(contractRefusal(noTokens, ['guard', 'tokens'])).toContain('report the tokens it spends');
  expect(contractRefusal(noTokens, ['guard'])).toBeNull();
});
