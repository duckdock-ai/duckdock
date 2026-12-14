import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createProject, getProject, updateProject, type Stage } from '../src/db.js';
import { routeLine } from '../src/flows/stepBrief.js';
import { chainEdges } from '../src/flows/steps.js';
import '../src/flows/dispatcher.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';

const before = getLanguage();
beforeAll(() => setLanguage('en'));
afterAll(() => setLanguage(before));

const created = createProject({ name: 'Route', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
updateProject(created.id, { check_command: 'bun test' });
const project = getProject(created.id) ?? created;
const stage = (id: string, name: string, kind: string): Stage => ({ id, name, kind, agent_id: kind === 'work' || kind === 'review' ? 'a' : '' });
const stages = [stage('w', 'Build', 'work'), stage('c', 'Project check', 'check'), stage('r', 'Code review', 'review'), stage('h', 'Operator review', 'human'), stage('p', 'Pull request', 'pull'), stage('x', 'Watch', 'watch')];
const pipeline = { name: 'Feature', stages, edges: chainEdges(stages) };

test('a task agent is told which step of which pipeline it is on and what comes after it', () => {
  const at = (id: string) => stages.find((one) => one.id === id) ?? stage(id, 'missing', 'work');
  expect(routeLine(project, pipeline, at('w'))).toBe('This is the step "Build" (work) of the pipeline "Feature". After you, on success: Project check (check) → Code review (review) → Operator review (human) → Pull request (pull) → Watch (watch).');
  expect(routeLine(project, pipeline, at('x'))).toBe('This is the step "Watch" (watch) of the pipeline "Feature". It is the last step.');
});

test('a step that is turned off is not named in the route', () => {
  const off = stages.map((one) => (one.id === 'r' ? { ...one, policy: { off: true } } : one));
  expect(routeLine(project, { ...pipeline, stages: off, edges: chainEdges(off) }, stages[0] ?? stage('w', 'Build', 'work'))).not.toContain('Code review');
});

test('steps that run at the same time are named together', () => {
  const forked = [stage('w', 'Build', 'work'), stage('a', 'Review A', 'review'), stage('b', 'Review B', 'review'), stage('j', 'Verdicts', 'join')];
  const edges = [{ from: 'w', to: 'a', on: 'pass' }, { from: 'w', to: 'b', on: 'pass' }, { from: 'a', to: 'j', on: 'pass' }, { from: 'b', to: 'j', on: 'pass' }];
  expect(routeLine(project, { name: 'Blind', stages: forked, edges }, forked[0] ?? stage('w', 'Build', 'work'))).toContain('After you, on success: Review A (review) + Review B (review) → Verdicts (join).');
});
