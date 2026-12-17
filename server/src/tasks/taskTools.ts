import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { addEvent, getProject, getTask, listAgents, type Agent, type Task } from '../db.js';
import { agentActor, run as execute } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { inside } from '../models/manifest.js';
import { fileInside } from '../platform/fileInside.js';
import { findLinked } from '../projects/linked.js';
import type { DockTool, ToolContext } from '../knowledge/memory.js';
import { addRunTools, commandTool, ownTask, str, BLOCK, type SlowTool } from '../flows/runtools.js';
import { taskContext } from './taskContext.js';
import { keepFile } from '../fields/inputFiles.js';
import { PROPOSED_DETAIL } from '../flows/reportLinks.js';
import { taskCreate, taskWaitFor } from './taskCommands.js';
import { taskNote } from './taskNotes.js';

const MOST_LATER_MINUTES = 1440;
const MAX_PROPOSED = 5;
const epicOf = (ctx: ToolContext) => (ctx.taskId ? getTask(ctx.taskId)?.parent_id ?? null : null);

const attachFile: DockTool = {
  name: 'attach_file',
  roles: ['work'],
  description: 'Hand a file you made (an image, a model, a report) to the steps after this one by its path in the working copy; it reaches them even uncommitted. Answers the file id, for report_result data when a field asks for a file.',
  inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The path of the file inside the working copy' }, name: { type: 'string', description: 'The name to show; the file name when left out' } }, required: ['path'] },
  run: async (args, ctx) => {
    const path = str(args.path);
    const asked = ctx.worktree && path ? inside(ctx.worktree, path) : null;
    if (!ctx.worktree || !asked) return 'Give a path inside the working copy of the task.';
    const full = fileInside(ctx.worktree, asked);
    if (!full) return `There is no file at ${path} inside the working copy.`;
    try {
      const file = keepFile(ctx.projectId, str(args.name) || basename(path), Bun.file(full).type, new Uint8Array(readFileSync(full)));
      ctx.outcome.files.push(file);
      return `Attached ${file.name} as ${file.id}.`;
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  },
};

const blockTask: DockTool = {
  name: 'block_task',
  roles: ['work', 'review'],
  description: `Say your task cannot go on, and why, then end your turn. task: another task must end first (task_id); yours resumes in this session with its result, or why it failed. access: a person must give access, a key or a tool. later: something outside is down; the task comes back in minutes (up to ${MOST_LATER_MINUTES}). A question for a person goes through ask_operator.`,
  inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: Object.values(BLOCK) }, text: { type: 'string', description: 'Why, in plain words' }, task_id: { type: 'string' }, minutes: { type: 'number' } }, required: ['kind', 'text'] },
  run: (args, ctx) => {
    const text = str(args.text);
    if (!text || !ctx.taskId) return 'text is required';
    if (args.kind === BLOCK.access) { ctx.outcome.blocked = { kind: BLOCK.access, text }; return 'A person will see what is missing. End your turn now.'; }
    if (args.kind === BLOCK.later) {
      const minutes = typeof args.minutes === 'number' ? Math.round(args.minutes) : 0;
      if (minutes < 1 || minutes > MOST_LATER_MINUTES) return `minutes must be between 1 and ${MOST_LATER_MINUTES}`;
      ctx.outcome.blocked = { kind: BLOCK.later, text, minutes };
      return `The task comes back to you in ${minutes} minutes. End your turn now.`;
    }
    if (args.kind !== BLOCK.task || !str(args.task_id)) return 'kind "task" needs task_id';
    try { execute(taskWaitFor, { task_id: ctx.taskId, waits_for: str(args.task_id), why: text }, agentActor(ctx)); }
    catch (e) { return e instanceof Error ? e.message : String(e); }
    ctx.outcome.blocked = { kind: BLOCK.task, text, task: str(args.task_id) };
    return 'The task waits for that one and comes back to you when it is done. End your turn now.';
  },
};

function readerNamed(name: string): Agent | string | undefined {
  if (!name) return undefined;
  return listAgents().find((one) => one.name.toLowerCase() === name.toLowerCase()) ?? `No agent "${name}". Agents: ${listAgents().map((one) => one.name).join(', ')}.`;
}

function proposed(ctx: ToolContext, input: { project_id: string; title: string; description: string; parent_id: string | null; start: boolean; agent_id?: string }): Task | string {
  try { return execute(taskCreate, input, { kind: 'agent', name: ctx.author, projectId: input.project_id, taskId: ctx.taskId ?? null }); }
  catch (e) { return e instanceof Error ? e.message : String(e); }
}

function proposedReply(ctx: ToolContext, task: Task, { asked, elsewhere }: { asked: boolean; elsewhere: string }): string {
  if (ctx.taskId) addEvent(ctx.taskId, 'system', 'dock', m()[task.status === 'backlog' ? 'taskProposed' : 'taskProposedStarted'](ctx.author, task.title, task.id), { detail: JSON.stringify({ [PROPOSED_DETAIL]: task.id }) });
  if (task.status !== 'backlog') return `Started as ${task.id}; block_task with kind task waits for it.`;
  if (asked) return `Proposed as ${task.id}; it waits in the backlog until a person starts it. block_task with kind task waits for it; the person is shown that it needs a start.`;
  return `Proposed as ${task.id}; it waits in the backlog${elsewhere ? ` of ${elsewhere}` : ''}.`;
}

const proposeTask: DockTool = {
  name: 'propose_task',
  roles: ['work', 'review'],
  description: 'Propose a task: follow-up work outside this one, or a study too big to read yourself (pass agent, then block_task: its answer comes back to you). '
    + 'It waits in the backlog unless agents may start tasks here. same_epic: true puts it into this task\'s epic.',
  inputSchema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string', description: 'Self-contained: what, where, how to check, and why' }, agent: { type: 'string', description: 'Read-only agent for a study' }, project: { type: 'string', description: 'Name of a linked project when the work belongs there; omit for this project' }, same_epic: { type: 'boolean' } }, required: ['title', 'description'] },
  run: (args, ctx) => {
    if (!str(args.title) || !str(args.description)) return 'title and description are required';
    if (ctx.outcome.proposed >= MAX_PROPOSED) return `No more than ${MAX_PROPOSED} proposals per run.`;
    const home = getProject(ctx.projectId);
    const target = str(args.project) ? findLinked(ctx.linked, str(args.project)) : undefined;
    if (str(args.project) && !target) return `No linked project "${str(args.project)}".`;
    const project = target ? getProject(target.id) : home;
    if (!project || !home) return 'project not found';
    const origin = target ? `\n\n---\n${m().proposedFrom(home.name, ctx.taskId ?? '')}` : '';
    const epic = args.same_epic === true && !target ? epicOf(ctx) : null;
    const reader = target ? undefined : readerNamed(str(args.agent));
    if (typeof reader === 'string') return reader;
    const task = proposed(ctx, { project_id: project.id, title: str(args.title), description: `${str(args.description)}${origin}`, parent_id: epic, start: !target, ...(reader ? { agent_id: reader.id } : {}) });
    if (typeof task === 'string') return task;
    ctx.outcome.proposed += 1;
    return proposedReply(ctx, task, { asked: !!reader, elsewhere: target ? project.name : '' });
  },
};

const taskContextTool: SlowTool = {
  name: 'task_context',
  roles: ['work', 'review'],
  description: 'Your task now: brief, step, deciders, epic, done work, references, knowledge.',
  inputSchema: { type: 'object', properties: {} },
  run: (_args, ctx) => (ctx.taskId ? taskContext(ctx.taskId) : Promise.resolve(m().taskNotFound)),
};

addRunTools(taskContextTool, attachFile, blockTask, proposeTask, commandTool('leave_note', taskNote, { fixed: ownTask }));
