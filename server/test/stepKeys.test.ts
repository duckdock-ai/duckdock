import { expect, test } from 'bun:test';
import { keyedSteps, letterOf } from '../../web/src/review/stepKeys.js';
import { STEP_JOIN } from '../src/shapes/statechart.shared.js';

const FILTER = 'the filter becomes all, active or done';
const ADD = 'a task is added';

test('a step sentence used on many arrows is said once in the legend and the arrows carry its key', () => {
  const regions = [{ name: '', steps: [{ from: 'a', to: 'b', label: FILTER }, { from: 'b', to: 'c', label: `${ADD}${STEP_JOIN}${FILTER}` }, { from: 'c', to: 'a', label: FILTER }] }];
  const keyed = keyedSteps(regions, STEP_JOIN);
  expect(keyed.keys).toEqual([{ key: 'A', text: FILTER }, { key: 'B', text: ADD }]);
  expect(keyed.regions[0]?.steps.map((step) => step.label)).toEqual(['A', 'B, A', 'A']);
});

test('a chart whose sentences each appear once keeps them on the arrows', () => {
  const regions = [{ name: '', steps: [{ from: 'a', to: 'b', label: FILTER }, { from: 'b', to: 'a', label: ADD }] }];
  expect(keyedSteps(regions, STEP_JOIN)).toEqual({ regions, keys: [] });
  expect([letterOf(0), letterOf(25), letterOf(26), letterOf(27)]).toEqual(['A', 'Z', 'AA', 'AB']);
});
