import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { run } from '../src/platform/command.js';
import { arrive, machineOwner, peopleList, setWhereabouts } from '../src/people/people.ee.js';

const where = (id: string) => run(peopleList, {}, { kind: 'operator' }).people.find((p) => p.id === id);

test('a person who is here says where, and the place goes when their last window closes', () => {
  const owner = machineOwner();
  const leave = arrive(owner.id, () => undefined);
  setWhereabouts(owner.id, { project_id: 'p1', view: 'board', task: 't1' });
  expect(where(owner.id)).toMatchObject({ here: true, where: { project_id: 'p1', view: 'board', task: 't1' } });
  setWhereabouts(owner.id, { project_id: 'p1', view: 'mine', task: null });
  expect(where(owner.id)?.where).toEqual({ project_id: 'p1', view: 'mine', task: null });
  leave();
  expect(where(owner.id)).toMatchObject({ here: false, where: null });
});
