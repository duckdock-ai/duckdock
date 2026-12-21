import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { signedBy } from '../src/people/people.ee.js';
import { createProject, listTasks, openConversation, updateConversation } from '../src/db.js';
import { dockTools } from '../src/chat/leadTools.js';
import '../src/tasks/taskCommands.js';
import { commandNamed, CommandError, unknownFields } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';

const project = createProject({ name: 'Strict', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-strict-')), base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' as const };

function leadTool(mode: 'ask' | 'auto', name: string) {
  const conversation = openConversation(project.id, signedBy());
  updateConversation(conversation.id, { mode });
  const tools = dockTools(project, { text: '', images: [], asked: true }, new AbortController().signal, { ...conversation, mode });
  return (args: Record<string, unknown>) => present(tools.find((one) => one.name === name), name).run(args);
}
const titled = (title: string) => listTasks().filter((one) => one.project_id === project.id && one.title === title);

test('a draft with a field the command does not have is refused, and the refusal names the field', async () => {
  const said = await leadTool('ask', 'draft')({ summary: 'A task for the header.', changes: [{ command: 'task.create', title: 'Header', input: { title: 'Fix the header', pipeline_id: 'p1' } }] });
  expect(said).toContain('pipeline_id');
  expect(said).toContain('pipeline');
});

test('the command tool refuses an unknown field instead of dropping it', async () => {
  const said = await leadTool('auto', 'command')({ name: 'task.create', input: { title: 'Dropped pipeline', pipeline_id: 'p1' } });
  expect(said).toContain('pipeline_id');
  expect(titled('Dropped pipeline')).toHaveLength(0);
});

test('a lead tool refuses a field it does not take', async () => {
  const said = await leadTool('auto', 'create_task')({ title: 'Extra field', description: 'x', changes_files: false, route_reason: 'reads', pipeline: 'p1', objective: 'Answer the person.', deliver: 'An answer.', check: 'The person reads it.' });
  expect(said).toContain('pipeline');
  expect(titled('Extra field')).toHaveLength(0);
});

test('a command run by name refuses an unknown field and names it', () => {
  const command = present(commandNamed('task.create'), 'task.create');
  expect(() => command.run({ project_id: project.id, title: 'By name', pipeline_id: 'p1' }, operator)).toThrow(CommandError);
  expect(() => command.run({ project_id: project.id, title: 'By name', pipeline_id: 'p1' }, operator)).toThrow(/pipeline_id/);
  expect(titled('By name')).toHaveLength(0);
  command.run({ project_id: project.id, title: 'By name' }, operator);
  expect(titled('By name')).toHaveLength(1);
});

test('unknown fields are found inside lists and optional objects, and an open object takes any field', () => {
  const shape = z.object({ steps: z.array(z.object({ name: z.string() })).optional(), meta: z.object({}).loose().default({}) });
  expect(unknownFields(shape, { steps: [{ name: 'a' }, { name: 'b', nmae: 'c' }], meta: { anything: 1 } })).toEqual([expect.stringContaining('steps.1.nmae')]);
  expect(unknownFields(shape, { steps: [{ name: 'a' }] })).toEqual([]);
});
