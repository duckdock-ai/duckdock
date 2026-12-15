import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { addEvidence, createProject, createTask } from '../src/db.js';
import { emptyOutcome, runTools } from '../src/flows/runtools.js';
import { earlierBrief, earlierFindings, nextRound } from '../src/flows/reviewRounds.js';
import type { ToolContext } from '../src/knowledge/memory.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-review-rounds-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const project = createProject({ name: 'Rounds', repo_path: repo, base_branch: 'main', slots: 1 });
const task = createTask({ project_id: project.id, title: 'Review twice' });
const STEP = 'Review';
const first = [
  { file: 'src/a.ts', line: 3, severity: 'major' as const, text: 'The parser drops the last line', state: 'open' as const },
  { file: 'src/b.ts', line: null, severity: 'minor' as const, text: 'Rename the helper', state: 'open' as const },
  { file: 'src/c.ts', line: 9, severity: 'blocker' as const, text: 'The token is logged', state: 'open' as const },
];
addEvidence({ task_id: task.id, kind: 'review', step: STEP, source: 'review', status: 'failed', data: JSON.stringify({ verdict: 'changes', findings: first, open: 3 }), head: '', tree: '', base: '', uncommitted: 0, ts: Date.now() });

test('the next review round is told the earlier findings by number, with the state each was left in', () => {
  const earlier = earlierFindings(task.id, STEP);
  expect(earlier.map((one) => one.state)).toEqual(['open', 'open', 'open']);
  const brief = earlierBrief(earlier);
  expect(brief).toContain('1. [open] major `src/a.ts:3` — The parser drops the last line');
  expect(brief).toContain('3. [open] blocker `src/c.ts:9` — The token is logged');
  expect(earlierBrief([])).toBe('');
});

test('the reviewer settles earlier findings by number in submit_review, and a later round keeps what was settled', async () => {
  const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: STEP, readOnly: true, role: 'review', outcome: emptyOutcome() };
  const submit = runTools().find((one) => one.name === 'submit_review');
  await submit?.run({ verdict: 'changes', summary: 'One still open, one new.', earlier: [{ number: 1, state: 'fixed' }, { number: 2, state: 'declined' }, { number: 7, state: 'fixed' }, { number: 3, state: 'maybe' }], findings: [{ file: 'src/d.ts', severity: 'major', text: 'No test for the empty input' }] }, ctx);
  const review = ctx.outcome.review;
  expect(review?.earlier).toEqual([{ number: 1, state: 'fixed' }, { number: 2, state: 'declined' }, { number: 7, state: 'fixed' }]);
  const round = nextRound(earlierFindings(task.id, STEP), review?.earlier ?? [], review?.findings ?? [], false);
  expect(round.map((one) => [one.file, one.state])).toEqual([['src/a.ts', 'fixed'], ['src/b.ts', 'declined'], ['src/c.ts', 'open'], ['src/d.ts', 'open']]);
  const passed = nextRound(round, [], [], true);
  expect(passed.map((one) => one.state)).toEqual(['fixed', 'declined', 'fixed', 'fixed']);
});
