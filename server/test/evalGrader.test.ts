import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkGrader, FULL } from '../../evals/src/lib/graderCheck.js';
import { greetFix } from '../../evals/src/mechanics/index.js';

const root = mkdtempSync(join(tmpdir(), 'eval-grader-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('an eval grader on its own small repository', () => {
  test('scores the untouched tree low and the reference solution in full, from the outcome and the tool calls', async () => {
    const checked = await checkGrader(greetFix, root);
    expect(checked.bare.score).toBe(0);
    expect(checked.solved[0]?.score).toBe(FULL);
    expect(checked.ok).toBe(true);
    expect((checked.solved[0]?.notes ?? []).filter((note) => note.includes('the loop ran'))).toHaveLength(3);
  });

  test('a solution without the tool calls loses their share', async () => {
    const quiet = { ...greetFix, reference: { ...greetFix.reference, context: { ...greetFix.reference.context, tools: {} } } };
    const checked = await checkGrader(quiet, join(root, 'quiet'));
    expect(checked.solved[0]?.score).toBeCloseTo(0.7);
    expect(checked.ok).toBe(false);
  });
});
