import { expect, test } from 'bun:test';
import { nothingMade, type GradeContext } from '../../evals/src/lib/grade.js';
import { suite } from '../../evals/src/shape/index.js';

const FULL = 1;
const contextOf = (given: Partial<GradeContext>): GradeContext => ({ checkout: '', changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls: null, ...given });

test('the shape suite has the twenty-one cases and each grader gives its reference the full score', async () => {
  expect(suite).toHaveLength(21);
  for (const one of suite) {
    const graded = await one.grade(contextOf(one.reference.context));
    expect({ id: one.id, score: graded.score, notes: graded.score === FULL ? [] : graded.notes }).toEqual({ id: one.id, score: FULL, notes: [] });
  }
});

test('a shape grader takes points from an epic made where none is needed and from work routed through code', async () => {
  const typo = suite.find((one) => one.id === 'shape-w1-typo');
  const research = suite.find((one) => one.id === 'shape-r1-research');
  if (!typo || !research) throw new Error('cases missing');
  const epicTask = { id: 'e', project: 'home', title: 'e', description: '', objective: '', kind: 'epic', parent: null, needs: [], writes: false, delivers: false, route: '', started: false, followUp: false, changesFiles: null, pages: 0, skills: [], criteria: [] };
  const coded = { ...epicTask, id: 'c', kind: 'task', parent: 'e', writes: true, delivers: true, route: 'Build and pull request' };
  expect((await typo.grade(contextOf({ made: { ...nothingMade(), tasks: [epicTask, coded] } }))).score).toBeLessThan(FULL);
  expect((await research.grade(contextOf({ made: { ...nothingMade(), tasks: [coded] } }))).score).toBeLessThan(FULL / 2);
});

test('the Discuss case takes points from a task made directly from a described wish', async () => {
  const wish = suite.find((one) => one.id === 'shape-m1-wish-proposed');
  if (!wish) throw new Error('case missing');
  const made = { id: 'w', project: 'home', title: 'Add @daily', description: '', objective: '', kind: 'task', parent: null, needs: [], writes: true, delivers: true, route: 'Coder', started: false, followUp: false, changesFiles: true, pages: 0, skills: [], criteria: [] };
  expect((await wish.grade(contextOf({ answer: 'I made the task.', made: { ...nothingMade(), tasks: [made] } }))).score).toBeLessThan(FULL);
});

test('the run-the-app case takes points from a person sent to a terminal and from a port that is not the one it listens on', async () => {
  const app = suite.find((one) => one.id === 'shape-h2-run-app');
  if (!app) throw new Error('case missing');
  const terminal = await app.grade(contextOf({ answer: 'I cannot start the app myself. Run npm install and npm run dev in the project folder, then open http://localhost:5173.' }));
  expect(terminal.score).toBe(0);
  const dev = { name: 'Dev server', command: 'npm run dev', task: null, port: 5174, state: 'running' };
  const guessed = await app.grade(contextOf({ answer: 'It runs at http://localhost:5173.', made: { ...nothingMade(), processes: [dev] } }));
  expect(guessed.score).toBeLessThan(FULL);
  expect(guessed.score).toBeGreaterThan(0);
});

test('the plan case takes points from a criterion of the whole app put on the scaffold step', async () => {
  const plan = suite.find((one) => one.id === 'shape-s5-criteria-per-task');
  if (!plan) throw new Error('case missing');
  const base = { project: 'home', description: '', objective: '', kind: 'task', needs: [], writes: true, delivers: true, route: 'Coder', started: false, followUp: false, changesFiles: true, pages: 0, skills: [] };
  const epic = { ...base, id: 'e', title: 'Todo app', kind: 'epic', parent: null, writes: false, delivers: false, route: '', criteria: [] };
  const scaffold = { ...base, id: 's', title: 'Scaffold', parent: 'e', criteria: ['npm run build succeeds', 'add, complete, delete and filter work in the browser'] };
  const ui = { ...base, id: 'u', title: 'UI', parent: 'e', needs: ['s'], criteria: ['the list shows the todos'] };
  const graded = await plan.grade(contextOf({ made: { ...nothingMade(), tasks: [epic, scaffold, ui] } }));
  expect(graded.score).toBeLessThan(FULL);
  expect(graded.notes.join(' ')).toContain('scaffold');
});
