import { expect, test } from 'bun:test';
import { routeStates } from '../../web/src/flows/routeStates.js';

const way = [{ id: 'plan' }, { id: 'build' }, { id: 'approve' }, { id: 'merge' }];
const step = (node_id: string, status: string, performer = 'agent') => ({ node_id, status, performer });

test('each step of the route shows how far the task got, and a person step that runs waits for the person', () => {
  const states = routeStates(way, [step('plan', 'done'), step('build', 'done'), step('build', 'done'), step('approve', 'running', 'human')]);
  expect(states).toEqual({ plan: { status: 'done', times: 1 }, build: { status: 'done', times: 2 }, approve: { status: 'held', times: 1 }, merge: { status: 'pending', times: 0 } });
});

test('a step the run went past without entering is skipped, and without a run every step is pending', () => {
  expect(routeStates(way, [step('plan', 'done'), step('approve', 'running')]).build).toEqual({ status: 'skipped', times: 0 });
  expect(routeStates(way, []).plan).toEqual({ status: 'pending', times: 0 });
});
