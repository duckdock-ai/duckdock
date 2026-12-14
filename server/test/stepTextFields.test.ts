import { expect, test } from 'bun:test';
import { createProject, createTask, getTask } from '../src/db.js';
import { addTaskField, setPluginFields } from '../src/fields/taskExtensions.js';
import { withTask } from '../src/flows/stepText.js';

const project = createProject({ name: 'Step text', repo_path: '/nowhere', base_branch: 'main', slots: 1 });

test('a step text takes the value of a field a plugin gave the task', () => {
  addTaskField('estimates', { id: 'points', name: 'Points', type: 'number' });
  const made = createTask({ project_id: project.id, title: 'Sized' });
  setPluginFields(made.id, { 'estimates.points': 8 });
  const task = getTask(made.id) ?? made;
  expect(withTask('Points: {{task.props.estimates.points}}', task)).toBe('Points: 8');
});
