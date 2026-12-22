import './kit/core.js';
import { expect, test } from 'bun:test';
import { END, PASS, chainEdges, standardRoute } from '../src/flows/steps.js';
import { STEP } from '../src/shapes/steps.shared.js';

const NAMES = { check: 'Project check', human: 'Operator review', merge: 'Merge' };
const numbered = () => { let n = 0; return () => `s${n++}`; };
const kinds = (stages: { kind: string }[]) => stages.map((s) => s.kind);

test('a standard route that changes files brings in the base before the person and ends with a merge after them', () => {
  const stages = standardRoute([{ id: 'a', name: 'Build', agent_id: 'x', kind: STEP.work }], numbered(), NAMES);
  expect(kinds(stages)).toEqual([STEP.work, STEP.check, STEP.sync, STEP.human, STEP.merge]);
  expect(chainEdges(stages)).toContainEqual({ from: stages[2]?.id ?? '', to: 'a', on: 'conflict' });
  const edges = chainEdges(stages);
  const merge = stages.at(-1)?.id ?? '';
  expect(edges).toContainEqual({ from: merge, to: END, on: PASS });
  expect(edges).toContainEqual({ from: merge, to: 'a', on: 'conflict' });
});

test('a standard route that only reads gets no delivery', () => {
  const stages = standardRoute([{ id: 'a', name: 'Research', agent_id: 'x', kind: STEP.knowledge }], numbered(), NAMES);
  expect(kinds(stages)).toEqual([STEP.knowledge, STEP.human]);
});
