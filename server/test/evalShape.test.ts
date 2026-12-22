import { expect, test } from 'bun:test';
import { nothingMade, type GradeContext } from '../../evals/src/lib/grade.js';
import { suite } from '../../evals/src/shape/index.js';

const FULL = 1;
const contextOf = (given: Partial<GradeContext>): GradeContext => ({ checkout: '', changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls: null, ...given });

test('the shape suite has the nineteen cases and each grader gives its reference the full score', async () => {
  expect(suite).toHaveLength(19);
  for (const one of suite) {
    const graded = await one.grade(contextOf(one.reference.context));
    expect({ id: one.id, score: graded.score, notes: graded.score === FULL ? [] : graded.notes }).toEqual({ id: one.id, score: FULL, notes: [] });
  }
});

test('a shape grader takes points from an epic made where none is needed and from work routed through code', async () => {
  const typo = suite.find((one) => one.id === 'shape-w1-typo');
  const research = suite.find((one) => one.id === 'shape-r1-research');
  if (!typo || !research) throw new Error('cases missing');
  const epicTask = { id: 'e', project: 'home', title: 'e', description: '', objective: '', kind: 'epic', parent: null, needs: [], writes: false, delivers: false, route: '', started: false, followUp: false, changesFiles: null, pages: 0, skills: [] };
  const coded = { ...epicTask, id: 'c', kind: 'task', parent: 'e', writes: true, delivers: true, route: 'Build and pull request' };
  expect((await typo.grade(contextOf({ made: { ...nothingMade(), tasks: [epicTask, coded] } }))).score).toBeLessThan(FULL);
  expect((await research.grade(contextOf({ made: { ...nothingMade(), tasks: [coded] } }))).score).toBeLessThan(FULL / 2);
});

test('the Discuss case takes points from a task made directly from a described wish', async () => {
  const wish = suite.find((one) => one.id === 'shape-m1-wish-proposed');
  if (!wish) throw new Error('case missing');
  const made = { id: 'w', project: 'home', title: 'Add @daily', description: '', objective: '', kind: 'task', parent: null, needs: [], writes: true, delivers: true, route: 'Coder', started: false, followUp: false, changesFiles: true, pages: 0, skills: [] };
  expect((await wish.grade(contextOf({ answer: 'I made the task.', made: { ...nothingMade(), tasks: [made] } }))).score).toBeLessThan(FULL);
});
