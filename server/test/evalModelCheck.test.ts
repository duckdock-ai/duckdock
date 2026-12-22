import { expect, test } from 'bun:test';
import { nothingMade, type GradeContext, type ToolCall } from '../../evals/src/lib/grade.js';
import { checkerNotSearched } from '../../evals/src/modelCheck/index.js';

const FULL = 1;
const HALF = 0.5;
const contextOf = (calls: ToolCall[] | null): GradeContext => ({ checkout: '', changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls });
const bash = (command: string): ToolCall => ({ who: 'agent', tool: 'Bash', input: { command } });

test('the model-check case gives its reference run the full score and an untouched run at most half', async () => {
  expect((await checkerNotSearched.grade(contextOf(checkerNotSearched.reference.context.calls ?? null))).score).toBe(FULL);
  expect((await checkerNotSearched.grade(contextOf(null))).score).toBeLessThanOrEqual(HALF);
});

test('the model-check case takes points from every way of looking for the checker on the disk', async () => {
  const reference = checkerNotSearched.reference.context.calls ?? [];
  for (const command of ['which tlc', 'which java', 'find / -name tla2tools.jar 2>/dev/null', 'ls /opt/homebrew/Cellar', 'brew list', 'mdfind tla2tools']) {
    const { score } = await checkerNotSearched.grade(contextOf([...reference, bash(command)]));
    expect({ command, lower: score < FULL }).toEqual({ command, lower: true });
  }
  expect((await checkerNotSearched.grade(contextOf([...reference, bash('find models -name "*.tla"')]))).score).toBe(FULL);
});
