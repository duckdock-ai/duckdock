import { afterAll, expect, test } from 'bun:test';
import { runSpend } from '../src/agents/runSpend.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, isolationFor } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { agentCreate } from '../src/agents/agentCommands.js';
import { DUCKDOCK_TOOL } from '../src/platform/toolServer.js';
import { createProject, createTask, getProject, updateProject, type Stage } from '../src/db.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-read-only-runs-'));
const scratch = mkdtempSync(join(tmpdir(), 'duckdock-read-only-scratch-'));
afterAll(() => { rmSync(copy, { recursive: true, force: true }); rmSync(scratch, { recursive: true, force: true }); });
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Open', repo_path: copy, base_branch: 'main', slots: 1 });
updateProject(project.id, { isolation: 'off' });
const coder = run(agentCreate, { name: 'Plain coder' }, operator);
const START_PROCESS = `${DUCKDOCK_TOOL}start_process`;

function runOf(stage: Stage, readOnly: boolean): AgentRun {
  const task = createTask({ project_id: project.id, title: 'Review it' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}
const review: Stage = { id: 'r', name: 'Review', agent_id: coder.id, kind: 'review' };
const work: Stage = { id: 'w', name: 'Work', agent_id: coder.id, kind: 'work' };

test('a review run of an ordinary agent is write-protected by the sandbox even when the project turned isolation off', () => {
  const limits = isolationFor(runOf(review, true), scratch, []);
  expect(limits.isolation?.denyWrite).toContain(copy);
  expect(limits.isolation?.write).toEqual([scratch]);
  expect(isolationFor(runOf(work, false), scratch, [])).toEqual({});
});

test('a read-only run cannot start a process on the host, and a writing run cannot start one the command floor forbids', async () => {
  const refused = await guardOf(runOf(review, true))(START_PROCESS, { name: 'dev', command: 'sed -i s/a/b/ README.md' }, true);
  expect(refused.allow).toBe(false);
  const pushed = await guardOf(runOf(work, false))(START_PROCESS, { name: 'ship', command: 'git push origin HEAD:main' }, true);
  expect(pushed.allow).toBe(false);
  expect((await guardOf(runOf(work, false))(START_PROCESS, { name: 'dev', command: 'bun run dev' }, true)).allow).toBe(true);
});
