import './kit/core.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { run } from '../src/platform/command.js';
import { pipelineSave } from '../src/flows/pipelineCommands.js';
import { learnsFrom } from '../src/flows/stepBrief.js';
import { STEP } from '../src/shapes/steps.shared.js';

test('a work step reviews its lessons unless the pipeline turns that off for it', () => {
  const regular = run(pipelineSave, { name: 'Regular change', steps: [{ name: 'Build', type: STEP.work, agent: 'Coder' }, { name: 'Operator review', type: STEP.human }] }, { kind: 'operator' });
  const learning = regular.stages.find((s) => s.kind === STEP.work);
  expect(learning && learnsFrom(learning)).toBe(true);
  const small = run(pipelineSave, { name: 'Small change', steps: [{ name: 'Build', type: STEP.work, agent: 'Coder', settings: { lessons: 'off' } }, { name: 'Operator review', type: STEP.human }] }, { kind: 'operator' });
  const build = small.stages.find((s) => s.kind === STEP.work);
  expect(build?.settings?.lessons).toBe('off');
  expect(build && learnsFrom(build)).toBe(false);
});
