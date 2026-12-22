import './kit/core.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { personAfter } from '../src/flows/route.js';
import { personWaits } from '../src/flows/agentLimits.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { END, PASS } from '../src/shapes/pipeline.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import type { PipelineEdge, Stage } from '../src/db.js';

const stage = (id: string, kind: string): Stage => ({ id, name: id, kind, agent_id: '', settings: {} });
const line = (from: string, to: string): PipelineEdge => ({ from, to, on: PASS });
const flowOf = (...kinds: string[]) => {
  const stages = kinds.map((kind, i) => stage(`s${i}`, kind));
  return { stages, edges: [...stages.slice(1).map((s, i) => line(`s${i}`, s.id)), line(`s${kinds.length - 1}`, END)] };
};
const first = (flow: { stages: Stage[] }): Stage => flow.stages[0] ?? stage('none', STEP.work);

test('a step ends waiting for a person when its pass line reaches a person through DuckDock steps only', () => {
  const checked = flowOf(STEP.work, STEP.check, STEP.human);
  expect(personAfter(checked, first(checked))).toBe(true);
  const direct = flowOf(STEP.work, STEP.human);
  expect(personAfter(direct, first(direct))).toBe(true);
  const reviewed = flowOf(STEP.work, STEP.check, STEP.review, STEP.human);
  expect(personAfter(reviewed, first(reviewed))).toBe(false);
  const merged = flowOf(STEP.work, STEP.check, STEP.merge);
  expect(personAfter(merged, first(merged))).toBe(false);
});

test('a run waits on a person when it resumed after the person, when a person is next, or from the moment it asks the person', () => {
  const outcome = emptyOutcome();
  const auto = flowOf(STEP.work, STEP.merge);
  const later = personWaits({ at: { pipeline: auto, stage: first(auto) }, outcome }, false);
  expect(later()).toBe(false);
  outcome.question = 'Which design?';
  expect(later()).toBe(true);
  expect(personWaits({ at: { pipeline: auto, stage: first(auto) }, outcome: emptyOutcome() }, true)()).toBe(true);
  const human = flowOf(STEP.work, STEP.human);
  expect(personWaits({ at: { pipeline: human, stage: first(human) }, outcome: emptyOutcome() }, false)()).toBe(true);
  const asked = { ...emptyOutcome(), asks: ['a1'] };
  expect(personWaits({ at: { pipeline: auto, stage: first(auto) }, outcome: asked }, false)()).toBe(true);
});
