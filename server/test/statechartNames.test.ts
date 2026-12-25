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
  expect(valueSummary('[id |-> "id1", done |-> TRUE]')).toBe('id id1, done yes');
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

test('a function or a record of the model reads as its keys and values, or as a count when it is long', () => {
  expect(valueSummary('(a :> FALSE @@ b :> FALSE @@ c :> TRUE)')).toBe(`a ${m().chartValue.no}, b ${m().chartValue.no}, c ${m().chartValue.yes}`);
  expect(valueSummary('(a :> TRUE)')).toBe(`a ${m().chartValue.yes}`);
  expect(valueSummary('(a :> {} @@ b :> {1, 2})')).toBe(`a ${m().chartValue.none}, b ${m().chartValue.items(2)}`);
  expect(valueSummary('(a :> TRUE @@ b :> FALSE @@ c :> TRUE @@ d :> FALSE @@ e :> TRUE)')).toBe(m().chartValue.yesOf(3, 5));
  expect(valueSummary('(a :> 1 @@ b :> 2 @@ c :> 3 @@ d :> 4 @@ e :> 5)')).toBe(m().chartValue.entries(5));
  expect(valueSummary('[id |-> "id1", text |-> "a", done |-> FALSE, at |-> 2, by |-> "me"]')).toBe(m().chartValue.fields(5));
  const named = statechart({ ...manifest, shows: ['done'] }, {
    graph: { states: [{ id: '1', vars: { done: '(a :> FALSE @@ b :> FALSE)' }, initial: true }], steps: [] }, whole: true, distinct: 1, broken: [], sentence: () => '',
  });
  const label = named?.regions[0]?.states[0]?.path.at(-1) ?? '';
  expect(label).toBe(`done: a ${m().chartValue.no}, b ${m().chartValue.no}`);
  expect(label).not.toContain(':>');
  expect(label).not.toContain('@@');
});
