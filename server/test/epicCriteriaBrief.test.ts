import { expect, test } from 'bun:test';
import { createPipeline, createProject, getTask } from '../src/db.js';
import { taskStatement } from '../src/flows/stepBrief.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { scratch } from './kit/temp.js';

const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Todo', repo_path: scratch('epic-criteria'), base_branch: 'main', slots: 1 });
const stage = { id: 'build', name: 'Build', kind: 'agent', agent_id: '', settings: {} };
const pipeline = createPipeline({ name: 'Build', stages: [stage], edges: [{ from: START, to: 'build', on: PASS }, { from: 'build', to: END, on: PASS }] });
const APP_WIDE = 'add, complete, delete and filter pass the browser check';
const OWN = 'npm run build succeeds';
const epic = run(taskCreate, { project_id: project.id, title: 'Todo app in three steps', kind: 'epic', criteria: [APP_WIDE] }, operator);
const scaffold = run(taskCreate, { project_id: project.id, title: 'Step 1: scaffold', parent_id: epic.id, criteria: [OWN] }, operator);

const sectionOf = (text: string, heading: string): string => {
  const from = text.indexOf(heading);
  if (from < 0) return '';
  const next = text.indexOf('\n## ', from + heading.length);
  return text.slice(from, next < 0 ? undefined : next);
};

test('a task of an epic reads the epic\'s criteria apart from its own, as the goal of the whole epic', () => {
  const said = taskStatement(getTask(scaffold.id) ?? scaffold, { project, pipeline, stage }, Date.now(), true).join('\n\n');
  const own = sectionOf(said, `## ${m().criteriaTitle}`);
  expect(own).toContain(OWN);
  expect(own).not.toContain(APP_WIDE);
  expect(said).toContain(APP_WIDE);
  expect(sectionOf(said, `## ${m().epicCriteriaTitle(epic.title)}`)).toContain(APP_WIDE);
});
