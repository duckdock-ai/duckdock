import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { addEvent, getProject, getTask } from '../db.js';
import { agentActor, run as execute } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { inside } from '../models/manifest.js';
import { findLinked } from '../projects/linked.js';
import type { DockTool, ToolContext } from '../knowledge/memory.js';
import { addRunTools, commandTool, ownTask, str, BLOCK } from '../flows/runtools.js';
import { keepFile } from '../fields/inputFiles.js';
import { taskCreate, taskWaitFor } from './taskCommands.js';
import { taskNote } from './taskNotes.js';

const MOST_LATER_MINUTES = 1440;
const MAX_PROPOSED = 5;
const storyOf = (ctx: ToolContext) => (ctx.taskId ? getTask(ctx.taskId)?.parent_id ?? null : null);

const attachFile: DockTool = {
  name: 'attach_file',
  roles: ['work'],
  description: 'Hand a file you made (an image, a model, a report) to the steps after this one by its path in the working copy; it reaches them even uncommitted. Answers the file id, for report_result data when a field asks for a file.',
  inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The path of the file inside the working copy' }, name: { type: 'string', description: 'The name to show; the file name when left out' } }, required: ['path'] },
  run: async (args, ctx) => {
    const path = str(args.path);
    if (!ctx.worktree || !path || !inside(ctx.worktree, path)) return 'Give a path inside the working copy of the task.';
    const full = join(ctx.worktree, path);
    if (!existsSync(full) || !statSync(full).isFile()) return `There is no file at ${path}.`;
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
  description: `Say your task cannot go on, and why, then end your turn. task: another task must be done first (task_id); yours comes back to you in this session when it is. access: a person must give access, a key or a tool. later: something outside is down; the task comes back in minutes (up to ${MOST_LATER_MINUTES}). A question for a person goes through ask_operator.`,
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

const proposeTask: DockTool = {
  name: 'propose_task',
  roles: ['work', 'review'],
  description: 'Propose a follow-up task for work outside this one (a bug found on the way, a later refactoring). It waits in the backlog, unless the project lets agents start subtasks: then it starts at once, so you can split your work (same_story: true puts it into this task\'s story) and wait for it with block_task.',
  inputSchema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string', description: 'Self-contained: what to do, where, how to check' }, project: { type: 'string', description: 'Name of a linked project when the work belongs there; omit for this project' }, same_story: { type: 'boolean' } }, required: ['title', 'description'] },
  run: (args, ctx) => {
    if (!str(args.title) || !str(args.description)) return 'title and description are required';
    if (ctx.outcome.proposed >= MAX_PROPOSED) return `No more than ${MAX_PROPOSED} proposals per run.`;
    const home = getProject(ctx.projectId);
    const target = str(args.project) ? findLinked(ctx.linked, str(args.project)) : undefined;
    if (str(args.project) && !target) return `No linked project "${str(args.project)}".`;
    const project = target ? getProject(target.id) : home;
    if (!project || !home) return 'project not found';
    const origin = target ? `\n\n---\n${m().proposedFrom(home.name, ctx.taskId ?? '')}` : '';
    const story = args.same_story === true && !target ? storyOf(ctx) : null;
    const task = execute(taskCreate, { project_id: project.id, title: str(args.title), description: `${str(args.description)}${origin}`, parent_id: story, start: !target }, { kind: 'agent', name: ctx.author, projectId: project.id, taskId: ctx.taskId ?? null });
    ctx.outcome.proposed += 1;
    if (ctx.taskId) addEvent(ctx.taskId, 'system', 'dock', m().taskProposed(ctx.author, task.title, task.id));
    if (task.status !== 'backlog') return `Started as ${task.id}; block_task with kind task waits for it.`;
    return `Proposed as ${task.id}; it waits in the backlog${target ? ` of ${project.name}` : ''}.`;
  },
};

addRunTools(attachFile, blockTask, proposeTask, commandTool('leave_note', taskNote, { fixed: ownTask }));
