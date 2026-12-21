import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkGrader, FULL } from '../../evals/src/lib/graderCheck.js';
import { queueFacts } from '../../evals/src/lib/queue.js';
import { tasksSeen, withTaskIds } from '../../evals/src/lib/scriptedModel.js';
import { PIECES, twentyTasks } from '../../evals/src/queue/index.js';

const root = mkdtempSync(join(tmpdir(), 'eval-queue-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const task = (id: string, status: string, needs: string[] = []) => ({ id, title: id, status, kind: 'task', needs: JSON.stringify(needs) });
const run = (task_id: string, started: number, ended: number) => ({ task_id, started, ended });
const step = (task_id: string, outcome: string, ended: number) => ({ task_id, outcome, ended });

describe('the queue of twenty tasks from one request', () => {
  test('the grader scores the untouched kit at zero and the reference queue in full', async () => {
    const checked = await checkGrader(twentyTasks, root);
    expect(checked.bare.score).toBe(0);
    expect(checked.solved[0]?.score).toBe(FULL);
    expect(checked.ok).toBe(true);
  });

  test('the plan has about twenty tasks, chains that wait and functions that share a file', () => {
    const shared = PIECES.filter((one) => PIECES.filter((other) => other.module === one.module).length > 1);
    expect(PIECES).toHaveLength(20);
    expect(PIECES.filter((one) => one.needs.length).length).toBeGreaterThan(2);
    expect(shared.length).toBeGreaterThan(4);
  });

  test('a task that started before the task it needs was done breaks the order', () => {
    const facts = queueFacts({ tasks: [task('a', 'done'), task('b', 'done', ['a']), task('c', 'done', ['a'])], runs: [run('a', 0, 10), run('b', 5, 20), run('c', 30, 40)], steps: [step('a', 'pass', 12)] }, { roundtrips: 0, waits: { accept: 3 } });
    expect(facts.deps_checked).toBe(2);
    expect(facts.deps_broken).toEqual(['"b" started before "a" was done']);
  });

  test('a conflict the agent settled counts for the agent; questions and held waits count as the person\'s attention', () => {
    const facts = queueFacts({ tasks: [task('a', 'done'), task('b', 'review')], runs: [], steps: [step('a', 'conflict', 1), step('b', 'conflict', 2)] }, { roundtrips: 1, waits: { accept: 2, question: 1 } });
    expect({ conflicts: facts.conflicts, by_agent: facts.conflicts_by_agent, left: facts.conflicts_left }).toEqual({ conflicts: 2, by_agent: 1, left: 1 });
    expect({ for_me: facts.for_me, attention: facts.attention }).toEqual({ for_me: 3, attention: 2 });
  });

  test('the scripted lead names a task it made earlier by its title and gets its id', () => {
    const made = JSON.stringify({ id: 't-15', title: '[Q15] slugify' }, null, 1);
    const seen = tasksSeen([{ role: 'user', content: 'Fill in the kit' }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: [{ type: 'text', text: made }] }] }]);
    expect(withTaskIds({ needs: ['{{task:[Q15] slugify}}'], title: 'x' }, seen)).toEqual({ needs: ['t-15'], title: 'x' });
  });
});
