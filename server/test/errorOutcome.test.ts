import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { flowProblems, outcomeKind } from '../src/flows/route.js';
import { ERROR_OUTCOME } from '../src/shapes/outcomes.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { PASS, START, type Stage } from '../src/shapes/pipeline.shared.js';
import { END } from '../src/flows/steps.js';

const deploy: Stage = { id: 'deploy', name: 'Deploy', agent_id: '', kind: STEP.command, settings: { command: 'make deploy' }, policy: { on_fail: ERROR_OUTCOME } };
const rollback: Stage = { id: 'rollback', name: 'Roll back', agent_id: '', kind: STEP.command, settings: { command: 'make rollback' } };
const lines = [{ from: START, to: deploy.id, on: PASS }, { from: deploy.id, to: END, on: PASS }, { from: deploy.id, to: END, on: 'fail' }, { from: rollback.id, to: END, on: PASS }, { from: rollback.id, to: END, on: 'fail' }];

test('a step set to leave by its error outcome has that outcome, counted as a failure, and cannot be published without a line for it', () => {
  expect(outcomeKind(deploy, ERROR_OUTCOME)?.failure).toBe(true);
  expect(outcomeKind(rollback, ERROR_OUTCOME)).toBeUndefined();
  const unhandled = flowProblems({ stages: [deploy], edges: lines.slice(0, 3) });
  expect(unhandled).toContainEqual({ kind: 'noLine', step: deploy.name, outcome: ERROR_OUTCOME });
  const handled = flowProblems({ stages: [deploy, rollback], edges: [...lines, { from: deploy.id, to: rollback.id, on: ERROR_OUTCOME }] });
  expect(handled.filter((problem) => 'outcome' in problem && problem.outcome === ERROR_OUTCOME)).toEqual([]);
});

test('a person\'s step with a time to answer has the outcome no_answer and needs a line for it', async () => {
  const { NO_ANSWER } = await import('../src/shapes/outcomes.shared.js');
  const { walkPipeline } = await import('../src/flows/tryRun.js');
  const approve: Stage = { id: 'approve', name: 'Approve', agent_id: '', kind: STEP.human, policy: { answer_hours: 24 } };
  const edges = [{ from: START, to: approve.id, on: PASS }, { from: approve.id, to: END, on: PASS }, { from: approve.id, to: END, on: 'changes' }];
  expect(outcomeKind(approve, NO_ANSWER)?.failure).toBe(false);
  expect(flowProblems({ stages: [approve], edges })).toContainEqual({ kind: 'noLine', step: approve.name, outcome: NO_ANSWER });
  expect(walkPipeline({ stages: [approve], edges, max_loops: 1 }, [], () => false).at?.outcomes).toContain(NO_ANSWER);
});
