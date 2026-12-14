import { expect, test } from 'bun:test';
import { keptFrom, keptTokens } from '../src/agents/adapters/duckdock/compaction.js';
import { REFERENCE_ANSWER, recalled, workHistory } from '../../evals/src/recall/history.js';
import { EVAL_WINDOW, lastPlanted } from '../../evals/src/recall/index.js';


test('the recall grader gives full credit to the reference answer and none to an empty one', () => {
  expect(recalled(REFERENCE_ANSWER).score).toBe(1);
  expect(recalled('').score).toBe(0);
});

test('every planted fact lies in the part compaction replaces', () => {
  const history = workHistory();
  expect(keptFrom(history, keptTokens(EVAL_WINDOW))).toBeGreaterThan(lastPlanted(history));
});
