import { expect, test } from 'bun:test';
import { createProject, createTask, getMemory, taskProposals } from '../src/db.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { makeDiagram } from '../src/knowledge/diagramCommands.js';
import { diagramTools } from '../src/knowledge/diagramTools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { proposalAccept } from '../src/knowledge/proposals.js';
import { run } from '../src/platform/command.js';

const edit = diagramTools.find((tool) => tool.name === 'diagram_edit');

test('a task proposes a change to a project diagram instead of being refused, and the change lands when accepted', async () => {
  const project = createProject({ name: 'Bridge', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Add a refund path' });
  const page = makeDiagram({ project_id: project.id }, 'Payment states', [{ op: 'add', kind: 'block', id: 'held', title: 'Held' }, { op: 'add', kind: 'block', id: 'sent', title: 'Sent' }, { op: 'link', from: 'held', to: 'sent' }], { author: 'Lead', origin: 'agent' });
  const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };
  if (!edit) throw new Error('diagram_edit is missing');

  await edit.run({ id: page.id, ops: [{ op: 'add', kind: 'block', id: 'refunded', title: 'Refunded' }], reason: 'The task adds a refund' }, ctx);
  await edit.run({ id: page.id, ops: [{ op: 'link', from: 'sent', to: 'refunded', label: 'refund' }] }, ctx);

  expect(getMemory(page.id)?.body).not.toContain('Refunded');
  const open = taskProposals(task.id).filter((one) => one.status === 'open');
  expect(open.length).toBe(1);
  const [proposal] = open;
  expect(proposal?.memory_id).toBe(page.id);
  expect(proposal?.kind).toBe('diagram');
  expect(proposal?.reason).toBe('The task adds a refund');
  expect(proposal?.body).toContain('Refunded');
  expect(proposal?.body).toContain('refund');

  run(proposalAccept, { id: proposal?.id ?? '' }, { kind: 'lead', projectId: project.id });
  expect(getMemory(page.id)?.body).toContain('Refunded');
});
