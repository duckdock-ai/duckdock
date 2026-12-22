import { expect, test } from 'bun:test';
import { statechart, valueSummary } from '../src/models/statechart.js';
import type { Manifest } from '../src/models/manifest.js';
import type { StateGraph } from '../src/models/tlcOutput.js';
import { m } from '../src/platform/i18n.js';

const manifest: Manifest = {
  title: 'Todo state', spec: 'TodoState.tla', config: 'TodoState.cfg', rules: {}, covers: ['src/tasks.ts'], synced: {},
  steps: { AddTask: 'a task is added', SetFilter: 'the filter changes' }, shows: ['tasks', 'filter'],
};
const one = '{[id |-> "id1", text |-> "a", done |-> FALSE]}';
const two = '{[id |-> "id1", text |-> "a", done |-> TRUE], [id |-> "id2", text |-> "a", done |-> FALSE]}';
const graph: StateGraph = {
  states: [
    { id: '1', vars: { tasks: '{}', saved: '{}', filter: '"all"' }, initial: true },
    { id: '2', vars: { tasks: one, saved: one, filter: '"all"' }, initial: false },
    { id: '3', vars: { tasks: two, saved: two, filter: '"all"' }, initial: false },
    { id: '4', vars: { tasks: two.replace('TRUE', 'FALSE'), saved: two, filter: '"all"' }, initial: false },
    { id: '5', vars: { tasks: two, saved: two, filter: '"done"' }, initial: false },
  ],
  steps: [{ from: '1', to: '2', action: 'AddTask' }, { from: '2', to: '3', action: 'AddTask' }, { from: '2', to: '4', action: 'AddTask' }, { from: '3', to: '5', action: 'SetFilter' }],
};

test('a state no view rule names is a short summary of its variables, never the whole record', () => {
  expect(valueSummary(two)).toBe(m().chartValue.items(2));
  expect(valueSummary('{}')).toBe(m().chartValue.none);
  expect(valueSummary('<<1, <<2, 3>>, 4>>')).toBe(m().chartValue.items(3));
  expect(valueSummary('[id |-> "id1", done |-> TRUE]')).toBe(m().chartValue.fields(2));
  expect(valueSummary('"active"')).toBe('active');
  const chart = statechart(manifest, { graph, whole: true, distinct: graph.states.length, broken: [], sentence: () => '' });
  const names = chart?.regions[0]?.states.map((state) => state.path.at(-1)) ?? [];
  expect(names[0]).toBe(`tasks: ${m().chartValue.none}, filter: all`);
  expect(names.every((name) => !name?.includes('|->'))).toBe(true);
});

test('past the start a state no view rule names shows only what changed from the start', () => {
  const chart = statechart(manifest, { graph, whole: true, distinct: graph.states.length, broken: [], sentence: () => '' });
  const names = chart?.regions[0]?.states.map((state) => state.path.at(-1)) ?? [];
  expect(names).toEqual([`tasks: ${m().chartValue.none}, filter: all`, `tasks: ${m().chartValue.items(1)}`, `tasks: ${m().chartValue.items(2)}`, `tasks: ${m().chartValue.items(2)}, filter: done`]);
});

test('a view rule still names the state in the reader\'s words', () => {
  const named = { ...manifest, view: { states: [{ when: { filter: 'done' }, name: ['Only done tasks shown'] }], phases: {} } };
  const chart = statechart(named, { graph, whole: true, distinct: graph.states.length, broken: [], sentence: () => '' });
  expect(chart?.regions[0]?.states.map((state) => state.path.at(-1))).toContain('Only done tasks shown');
});
