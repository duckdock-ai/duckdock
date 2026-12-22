import './kit/core.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { walkPipeline } from '../src/flows/tryRun.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { PASS, START, type Stage } from '../src/shapes/pipeline.shared.js';
import { END } from '../src/flows/steps.js';

const work: Stage = { id: 'w', name: 'Build', agent_id: 'a', kind: STEP.work };
const review: Stage = { id: 'r', name: 'Review', agent_id: 'a', kind: STEP.review };
const check: Stage = { id: 'c', name: 'Check', agent_id: '', kind: STEP.check };
const flow = {
  stages: [work, check, review], max_loops: 1,
  edges: [{ from: START, to: 'w', on: PASS }, { from: 'w', to: 'c', on: PASS }, { from: 'c', to: 'r', on: PASS }, { from: 'c', to: 'w', on: 'fail' }, { from: 'r', to: END, on: PASS }, { from: 'r', to: 'w', on: 'changes' }],
};
const busy = () => false;

test('a walk follows the chosen outcomes to the end and says where it stands on the way', () => {
  expect(walkPipeline(flow, [], busy).at?.name).toBe('Build');
  const halfway = walkPipeline(flow, [PASS], busy);
  expect(halfway.at).toMatchObject({ name: 'Check', outcomes: [PASS, 'fail'] });
  const whole = walkPipeline(flow, [PASS, PASS, PASS], busy);
  expect(whole.ended).toBe('done');
  expect(whole.path.map((step) => step.next)).toEqual(['Check', 'Review', 'done']);
});

test('rework rounds count against the limit, an idle step is skipped, and an outcome the step lacks is refused', () => {
  expect(walkPipeline(flow, [PASS, PASS, 'changes', PASS, PASS, 'changes'], busy).ended).toBe('loopsExhausted');
  expect(walkPipeline(flow, [PASS], (stage) => stage.kind === STEP.check).at?.name).toBe('Review');
  expect(() => walkPipeline(flow, ['changes'], busy)).toThrow('Build');
});
