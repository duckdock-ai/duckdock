import { z } from 'zod';
import { taskDiagrams } from '../db.js';
import { CommandError } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { changeDiagram, diagramEdit, diagramOps, editedBody, makeDiagram } from './diagramCommands.js';
import { propose, seenPage } from './proposals.js';
import type { DockTool, ToolContext } from './memory.js';

const OPS = { type: 'array', items: { type: 'object' }, description: 'Operations in order, each an object with "op": add, change, remove, link, unlink, mark, unmark or key.' };
const made = z.object({ title: z.string().trim().min(1), ops: diagramOps.default([]) });
const edited = z.object({ id: z.string(), ops: diagramOps.min(1), reason: z.string().trim().optional() });

function attempt(work: () => string): string {
  try { return work(); } catch (e) {
    if (e instanceof CommandError) return e.message;
    if (e instanceof z.ZodError) return z.prettifyError(e);
    throw e;
  }
}

function inTask(ctx: ToolContext, work: (taskId: string) => string): string {
  return ctx.taskId ? attempt(() => work(ctx.taskId ?? '')) : m().diagramNeedsTask;
}

export const diagramTools: DockTool[] = [
  {
    name: 'diagram_create',
    roles: ['work'],
    description: `Draw a diagram for this task; people see it in the task and in its report. Use it when the task is about states and the order of events (payments, queues, retries, things happening at the same time): model the states and what moves between them before writing code, mark every state that breaks a rule with tone bad, and tell each finding in one sentence with a mark. ${diagramEdit.description}`,
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, ops: OPS }, required: ['title'] },
    run: (args, ctx) => inTask(ctx, (taskId) => {
      const { title, ops } = made.parse(args);
      const page = makeDiagram({ project_id: ctx.projectId, task_id: taskId }, title, ops, { author: ctx.author, origin: 'agent' });
      return `made ${page.id}\n${page.body}`;
    }),
  },
  {
    name: 'diagram_edit',
    roles: ['work'],
    description: `Change a diagram by operations. A diagram of this task changes at once. A project diagram this task did not make is not changed from here: the change becomes a proposal on the task's Knowledge tab, and further edits build on it; a person or the lead accepts it, or it lands when the task is done. ${diagramEdit.description}`,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, ops: OPS, reason: { type: 'string', description: 'For a project diagram: one line on why it should change' } }, required: ['id', 'ops'] },
    run: (args, ctx) => inTask(ctx, (taskId) => {
      const { id, ops, reason } = edited.parse(args);
      const page = seenPage(id, taskId);
      if (!page || page.kind !== 'diagram' || page.project_id !== ctx.projectId) return m().diagramNotOfTask(taskDiagrams(taskId).map((d) => d.id));
      if (page.task_id === taskId) return changeDiagram(page, ops, { author: ctx.author, origin: 'agent' }).body;
      const proposal = propose({ projectId: ctx.projectId, taskId, author: ctx.author, id: page.id, kind: 'diagram', title: page.title, body: editedBody(page, ops), ...(reason ? { reason } : {}) });
      return `${m().memoryProposed(page.id, page.title)}\n${proposal.body}`;
    }),
  },
];
