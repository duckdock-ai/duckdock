import { type AnyZodRawShape, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import { requestShape, serviceConnections, serviceRequest } from '../services/serviceCommands.js';
import { diagramEdit, diagramEditShape } from '../knowledge/diagramCommands.js';
import { PANEL_VIEWS, SECTIONS, sectionView } from '../platform/screens.shared.js';
import { describeView, tasksOfView, viewRemove, viewSave, viewSettings } from '../tasks/viewCommands.js';
import { getView, listProjects, listViews } from '../db.js';
import { authorName, waitingOf, type WaitKind } from '../people/waiting.js';
import { DECISION_ACTIONS, propose } from '../tasks/decisions.js';
import { describePipeline, describeStepTypes, pipelineSave, projectPipelineSet } from '../flows/pipelineCommands.js';
import { describeStatuses, projectStatuses, projectStatusesSet } from '../fields/statuses.js';
import { projectProperties, readableProps, TYPE } from '../fields/properties.js';
import { taskValues } from '../fields/taskExtensions.js';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { personNoteAdd, personNoteRemove } from './personNotes.js';
import { getMemory, getPipeline, getProject, getTask, listAgents, listEvents, listPipelines, listTasks, type Project, type Task } from '../db.js';
import { providerCatalog, publicConnections } from '../agents/connections.js';
import { signInInput, signInLink } from '../agents/connectionCommands.js';
import { PROVIDERS } from '../people/auth.js';
import { m } from '../platform/i18n.js';
import { CommandError, forbiddenText, run, type Actor } from '../platform/command.js';
import { readEntry } from '../knowledge/memory.js';
import { searchConversations, taskReport, waitsFor } from '../db.js';
import { pageLink } from '../knowledge/links.shared.js';
import { taskCreate, taskMessage, taskUpdate } from '../tasks/taskCommands.js';
import { foundEntry, outline, searchByMeaning } from '../knowledge/memory.js';
import { memoryPlace, memorySave, memorySection } from '../knowledge/memoryCommands.js';
import { agentCreate, agentUpdate } from '../agents/agentCommands.js';
import { projectUpdate } from '../projects/projectCommands.js';
import { configSet } from '../settings/config.js';
import { improvementPropose, proposalShape } from '../improve/improvements.js';
import { listModels } from '../agents/models.js';
import { Turn } from './chatTurn.js';

const DETAIL_EVENTS = 25;
const DETAIL_EVENT_CHARS = 600;
const MIN_TASK_TITLE_CHARS = 3;
const MAX_AGENT_TURNS = 300;
const ISO_MINUTE_CHARS = 16;
const FOUND_MESSAGE_CHARS = 500;
const MAX_SLOTS = 8;
export const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });
const propsOf = (t: Task) => { const p = getProject(t.project_id); const r = p ? readableProps(projectProperties(p), taskValues(t)) : {}; return Object.keys(r).length ? r : undefined; };
const projectNamed = (ref: string) => listProjects().find((p) => p.id === ref) ?? listProjects().find((p) => p.name.toLowerCase() === ref.trim().toLowerCase());
const brief = (t: Task) => ({ id: t.id, title: t.title, ...(t.kind === 'story' ? { kind: t.kind } : {}), story: t.parent_id ?? undefined, status: t.status, props: propsOf(t), waits_for: waitsFor(t).map((x) => x.id), activity: t.activity || undefined, branch: t.branch ?? undefined, tokens: t.tokens_in + t.tokens_out, loops: t.loops || undefined });

const URGENCY: WaitKind[] = ['stopped', 'question', 'held', 'accept'];
function waitingFor(projectId: string, personId: string | undefined) {
  return listTasks().filter((t) => t.project_id === projectId && !t.archived).flatMap((t) => {
    const waiting = waitingOf(t);
    if (!waiting || (personId && waiting.people.length && !waiting.people.includes(personId))) return [];
    const { held, work, review } = taskReport(t);
    return [{ id: t.id, title: t.title, waits: waiting.kind, why: held?.text, done: work?.summary, unfinished: work?.unfinished || undefined, review: review ? `${review.verdict}: ${review.summary}` : undefined, posted_by: authorName(t) || undefined }];
  }).sort((a, b) => URGENCY.indexOf(a.waits) - URGENCY.indexOf(b.waits));
}

export const attempt = async (work: () => unknown) => { try { return text(await work()); } catch (e) { if (e instanceof CommandError) return text(e.message); throw e; } };

export type MakeTool = <S extends AnyZodRawShape>(name: string, description: string, shape: S, handler: SdkMcpToolDefinition<S>['handler']) => SdkMcpToolDefinition<S>;
export interface Desk {
  project: Project; turn: Turn; lead: Extract<Actor, { kind: 'lead' }>; signal: AbortSignal;
  tool: MakeTool;
  setsUp: () => boolean;
}

export function boardTools({ project, turn: { sender }, lead, tool }: Desk) {
  return [
    tool('list_tasks', 'List the tasks of this project with their status and current activity. Archived tasks are left out unless archived is true. With view (an id from list_views) only the tasks that saved view shows.', { archived: z.boolean().optional(), view: z.string().optional(), project: z.string().optional().describe('Another project, by id or name from list_projects: its tasks are only read. Everything you change belongs to the project of this chat.') }, async ({ archived, view, project: other }) => {
      const from = other ? projectNamed(other) : project;
      if (!from) return text(m().chatNoProject);
      const saved = view ? getView(view) : undefined;
      if (view && saved?.project_id !== from.id) return text(m().viewMissing);
      return text((saved ? tasksOfView(saved) : listTasks().filter((t) => t.project_id === from.id && !!t.archived === (archived === true))).map(brief));
    }),

    tool('list_projects', 'The projects of this DuckDock with what each is doing: tasks by status. You work in one of them (current: true). To look into another, pass it to list_tasks; to take the person there, pass it to show — they go on in that project\'s own chat.', {}, async () =>
      text(listProjects().map((p) => {
        const counts: Record<string, number> = {};
        for (const t of listTasks()) if (t.project_id === p.id && !t.archived) counts[t.status] = (counts[t.status] ?? 0) + 1;
        return { id: p.id, name: p.name, ...(p.id === project.id ? { current: true } : {}), tasks: counts };
      }))),

    tool('list_views', 'The saved views of this project: named ways to show its tasks (layout, filter, sort) that people see as tabs over the board.', {}, async () =>
      text(listViews().filter((v) => v.project_id === project.id).map(describeView))),

    tool('save_view', viewSave.description, { id: z.string().optional(), name: z.string(), settings: viewSettings }, async (a) => attempt(() => run(viewSave, { ...a, project_id: project.id }, lead))),

    tool('remove_view', viewRemove.description, { id: z.string() }, async ({ id }) => attempt(() => { if (getView(id)?.project_id !== project.id) return m().viewMissing; return run(viewRemove, { id }, lead); })),

    tool('waiting_tasks', 'The tasks of this project that wait for the person you are answering, the most pressing first: an agent stopped (stopped), an agent asked a question (question), DuckDock holds the task (held), work is ready to be accepted (accept). Each comes with why it waits and what was done. When asked to go through them, take one at a time: say in two or three sentences what it is and what you advise, call propose_decision for it, and go to the next one only after the person has decided or asked to skip.', {}, async () =>
      text(waitingFor(project.id, sender?.id))),
  ];
}

export function taskTools({ project, lead, tool }: Desk) {
  const own = (id: string) => { const t = getTask(id); return t && t.project_id === project.id ? t : undefined; };
  return [
    tool('task_details', 'One task in full: description, route and the last events of its feed (agent messages, tool calls, review verdicts).', { id: z.string() }, async ({ id }) => {
      const t = own(id);
      if (!t) return text(m().taskNotFound);
      return text({ ...brief(t), description: t.description, pipeline: getPipeline(t.pipeline_id)?.name, events: listEvents(id).slice(-DETAIL_EVENTS).map((e) => `[${e.kind}] ${e.actor}: ${e.text.slice(0, DETAIL_EVENT_CHARS)}`) });
    }),

    tool('create_task', 'Create a task for a worker agent. The description must be self-contained. With start=true the task is queued at once; otherwise it stays in the backlog.', {
      title: z.string().min(MIN_TASK_TITLE_CHARS),
      description: z.string(),
      pipeline_id: z.string().optional().describe('Route through this pipeline. list_agents shows every pipeline with what it is for: choose by that. Omit it to take the pipeline of the task type, else the project pipeline.'),
      route_reason: z.string().min(1).describe('Why this pipeline (or single agent) fits the task, in one sentence naming what in the pipeline\'s purpose matches. It is kept on the task for the person to check.'),
      type: z.string().optional().describe('Task type, an option of the project property Type (for example task, bug, small, research). A type may carry its own pipeline.'),
      agent_id: z.string().optional().describe('Single agent instead of a pipeline'),
      start: z.boolean().optional(),
      needs: z.array(z.string()).optional().describe('Ids of tasks that must be done before this one starts'),
      kind: z.enum(['task', 'story']).optional().describe('story: a goal that holds tasks; nobody runs it and it closes when its tasks do. Create the story first, then its tasks with parent_id.'),
      parent_id: z.string().optional().describe('Id of the story this task is part of'),
      criteria: z.array(z.string()).optional().describe('Acceptance criteria: what must be true for the task to be accepted, one checkable statement each. The worker and the reviewer are given them.'),
      pages: z.array(z.string()).optional().describe('Ids of knowledge pages the worker must follow: they are put into its prompt in full. Attach the pages the task depends on instead of retelling them.'),
    }, async (a) => {
      try {
        const made = run(taskCreate, { project_id: project.id, title: a.title, description: a.description, pages: a.pages, pipeline: a.agent_id ? null : a.pipeline_id, agent_id: a.agent_id, start: a.start, needs: a.needs, kind: a.kind, parent_id: a.parent_id, criteria: a.criteria, route_reason: a.route_reason, ...(a.type ? { props: { [TYPE]: a.type } } : {}) }, lead);
        return text({ ...brief(made), pipeline: getPipeline(made.pipeline_id)?.name });
      } catch (e) { if (e instanceof CommandError) return text(e.message); throw e; }
    }),

    tool('update_task', 'Change a task: title, description, or move it. status "ready" queues it for agents, "backlog" parks it; a running task is stopped first. "done" and review decisions belong to the operator.', {
      id: z.string(), title: z.string().optional(), description: z.string().optional(), status: z.enum(['backlog', 'ready']).optional(),
      props: z.record(z.string(), z.unknown()).optional().describe('Task properties to set, by name, e.g. {"Priority": "High"}; null clears one. list_tasks shows the current values.'),
      needs: z.array(z.string()).optional().describe('Ids of the tasks this one waits for: the whole list, [] frees it. A queued task starts only when all of them are done.'),
      parent_id: z.string().nullable().optional().describe('Id of the story to put the task into; null takes it out'),
      criteria: z.array(z.string()).optional().describe('The whole list of acceptance criteria; replaces the old one and clears the ticks'),
    }, async (a) => attempt(() => brief(run(taskUpdate, a, lead)))),

    tool('message_task', "Send a comment to a task's agent. It is delivered on the task's next run; if the task is waiting for review or blocked, it is queued again.", { id: z.string(), text: z.string().min(1) }, async (a) => attempt(() => brief(run(taskMessage, a, lead)))),
  ];
}

export function agentTools({ project, turn, lead, tool }: Desk) {
  return [
    tool('list_connections', 'How DuckDock reaches models: the connections in use (state ok, failed with a reason, or not checked yet; how each signs in; the models an own server serves) and the providers that can be added, with whether the Claude Code or Codex login is found on this machine and whether a local model server answers. Read it when the person asks about a subscription, a login, a key, a provider, a local or custom model, or why agents do not start. Signing in and adding a provider are done by the person on the Models screen: open it with show, section "models", and say which provider and which way in to pick. A terminal command such as "claude auth login" typed into the chat is a request to sign in: answer with this state and open that screen; never ask for a key or token in the chat.', {}, async () => text({
      connections: publicConnections().map((c) => ({ name: c.name, provider: c.provider, way: c.auth, state: c.ok ? 'ok' : c.checked ? 'failed' : 'not checked', reason: c.reason, detail: c.detail, models: c.models, base_url: c.base_url })),
      providers: (await providerCatalog()).map((p) => ({ id: p.id, name: p.name, ways: p.ways, cli_installed: p.account?.installed ?? null, signed_in: p.account?.signedIn ?? null, account: p.account?.detail ?? '', local_server_answers: p.found })),
    })),
    tool('list_services', serviceConnections.description, {}, async () => attempt(() => run(serviceConnections, {}, lead))),
    tool('service_request', serviceRequest.description, requestShape, async (a) => attempt(() => run(serviceRequest, a, lead))),
    tool('sign_in', `${signInLink.description} Use it when the person asks to sign in or types a sign-in command. Give them the page address as a link and the code if there is one, and say that the page may show a code to paste back into this chat; DuckDock's Models and Accounts screens show the same sign-in. When they paste that code, pass it with sign_in_code. Afterwards read list_connections to confirm.`, { provider: z.enum(PROVIDERS) },
      async (a) => {
        if (!turn.asked) return text(m().showNobody);
        try { const { url, code, lines, running } = await run(signInLink, a, lead); return text({ url, code, lines, running }); } catch (e) { if (e instanceof CommandError) return text(e.message); throw e; }
      }),
    tool('sign_in_code', signInInput.description, { provider: z.enum(PROVIDERS), text: z.string() }, async (a) => (turn.asked ? attempt(() => run(signInInput, a, lead)) : text(m().showNobody))),
    tool('list_agents', 'Worker agents and pipelines available in DuckDock. Pick an agent for a step by its use_when, not by its name or role; an agent with changes_files false can read and run but never edits the project.', {}, async () => text({
      agents: listAgents().map((a) => ({ id: a.id, name: a.name, use_when: a.about || undefined, role: a.role, changes_files: a.read_only !== 1, browser: a.browser === 1, runtime: a.runtime, model: a.model || 'default' })),
      models: await listModels('claude-code', null).then((list) => list.map((x) => x.id), () => []),
      pipelines: listPipelines().map((p) => ({ id: p.id, name: p.name, for: p.purpose || undefined, stages: p.stages.map((s) => s.name), default: p.id === project.pipeline_id })),
    })),

    tool('save_agent', 'Create a worker agent, or change one when id is given. Only on a direct request from the operator.', {
      id: z.string().optional(), name: z.string().optional(), role: z.string().optional(), prompt: z.string().optional(), model: z.string().optional(), max_turns: z.number().int().min(1).max(MAX_AGENT_TURNS).optional(),
    }, async ({ id, ...f }) => attempt(() => {
      if (id) { run(agentUpdate, { id, ...f }, lead); return { id, updated: true }; }
      const made = run(agentCreate, { ...f, name: f.name ?? '', runtime: 'claude-code' }, lead);
      return { id: made.id, name: made.name };
    })),
  ];
}

export function memoryTools({ project, lead, tool, turn }: Desk) {
  const kept = <T>(what: (made: T) => string, made: T): T => { turn.kept?.push(what(made)); return made; };
  return [
    tool('about_person_add', personNoteAdd.description, { note: z.string() }, async (a) => attempt(() => kept(() => a.note, run(personNoteAdd, a, lead)))),
    tool('about_person_remove', personNoteRemove.description, { note: z.string() }, async (a) => attempt(() => run(personNoteRemove, a, lead))),
    tool('conversations_search', 'Search the earlier conversations with the operator in this project by words. Use it when the operator refers to something discussed before that is not in this conversation.', { query: z.string() }, async ({ query }) => {
      const found = searchConversations(project.id, query);
      return text(found.length ? found.map((f) => ({ conversation: f.title || f.conversation_id, when: new Date(f.ts).toISOString().slice(0, ISO_MINUTE_CHARS), who: f.role === 'user' ? 'operator' : 'you', text: f.text.slice(0, FOUND_MESSAGE_CHARS) })) : m().memoryNothing);
    }),
    tool('memory_search', 'Search the project memory (plan, decisions, notes) by words and, when search by meaning is set up, by meaning. A hit names the section that matched.', { query: z.string() }, async ({ query }) => {
      const { found, note } = await searchByMeaning(project.id, query);
      return text(found.length ? [...found.map((e) => foundEntry(e, query)), ...(note ? [note] : [])] : note || m().memoryNothing);
    }),
    tool('memory_read', 'Read one memory entry in full by its id. After the text come the entries under it, the entries it links to and the entries that link to it.', { id: z.string() }, async ({ id }) => {
      const e = getMemory(id);
      return text(e && e.project_id === project.id ? readEntry(e) : m().memoryNotFound);
    }),
    tool('memory_move', 'Put a memory entry under another entry, or at the top level when parent is omitted.', { id: z.string(), parent: z.string().optional() }, async ({ id, parent }) => {
      const e = getMemory(id);
      if (!e || e.project_id !== project.id) return text(m().memoryNotFound);
      return attempt(() => { run(memoryPlace, { id: e.id, parent_id: parent ?? null }, lead); return `moved ${e.id}`; });
    }),
    tool('memory_outline', 'List the sections of a memory entry: ids, headings, sizes, first lines. Use before editing a long entry.', { id: z.string() }, async ({ id }) => {
      const e = getMemory(id);
      return text(e && e.project_id === project.id ? outline(e) : m().memoryNotFound);
    }),
    tool('memory_edit_section', 'Rewrite one section of a memory entry (the plan included) and leave the rest untouched. Prefer this to memory_save for an existing entry. `section` is an id from memory_outline; to add a section omit it and pass `heading`.', {
      id: z.string(), section: z.string().optional(), heading: z.string().optional(), body: z.string(),
    }, async ({ id, section, heading, body }) => attempt(() => kept(() => getMemory(id)?.title ?? id, run(memorySection, { project_id: project.id, id, section, heading, body }, lead)))),
    tool('memory_save', 'Write to the project memory, which every agent of the project is given before its task. kind "plan": the single project plan, saving replaces it, so send the whole text. kind "decision": what was chosen and why. kind "diagram": a drawing of blocks, notes, groups and links, such as a state chart; make it with an empty body and fill it with diagram_edit. kind "area": a named place for pages on one subject (a service, a part of the product); its body says in a line or two what belongs there, and pages are put into it with parent. Before saving a decision or a note look at the areas in the index and put it into the one it belongs to. kind "note": a fact about the project that is costly to rediscover. Pass id to rewrite an entry.', {
      kind: z.enum(['plan', 'decision', 'note', 'area', 'diagram']), title: z.string(), body: z.string().describe('Markdown. To link another entry write [its title](/p/<project id>/memory?page=<entry id>). A formula is TeX: $…$ inside a line, $$…$$ on lines of its own.'), id: z.string().optional(), parent: z.string().optional().describe('For a new entry: id of the entry to put it under'),
    }, async ({ kind, title, body, id, parent }) => attempt(() => {
      const saved = kept((page) => page.title, run(memorySave, { project_id: project.id, id, kind, title, body, parent_id: parent, force: true }, lead));
      return `saved ${saved.id}; link to it as [${saved.title}](${pageLink(project.id, saved.id)})`;
    })),
    tool('diagram_edit', `${diagramEdit.description} A new diagram is made with memory_save, kind "diagram" and an empty body.`, diagramEditShape, async (a) => attempt(() => {
      if (getMemory(a.id)?.project_id !== project.id) return m().memoryNotFound;
      return run(diagramEdit, a, lead).body;
    })),
  ];
}

export function workflowTools({ project, lead, setsUp, tool }: Desk) {
  return [
    tool('list_workflow', 'How this project works: its statuses (board columns), its pipelines step by step with where each outcome leads, and the step types a pipeline can be built from. Read it before proposing or changing a workflow.', {}, async () => text({
      statuses: describeStatuses(projectStatuses(getProject(project.id) ?? project)),
      default_pipeline: getProject(project.id)?.pipeline_id ?? null,
      pipelines: listPipelines().map(describePipeline),
      step_types: describeStepTypes(),
    })),

    tool('save_statuses', `${projectStatusesSet.description} Agree the list with the operator before saving.`, {
      statuses: z.array(z.object({ id: z.string().optional(), name: z.string(), color: z.string().optional(), state: z.enum(['backlog', 'ready', 'running', 'review', 'done', 'blocked']) })),
    }, async ({ statuses }) => (setsUp() ? attempt(() => describeStatuses(run(projectStatusesSet, { project_id: project.id, statuses }, lead))) : text(forbiddenText()))),

    tool('save_pipeline', `${pipelineSave.description} Agree the route with the operator before saving. Statuses named by steps must exist: save them first.`, {
      id: z.string().optional(), name: z.string(), max_loops: z.number().int().optional(),
      steps: z.array(z.object({ name: z.string(), type: z.string(), agent: z.string().optional(), status: z.string().optional(), skills: z.array(z.string()).optional(), next: z.record(z.string(), z.string()).optional() })),
      make_default: z.boolean().optional().describe('Also make it the pipeline new tasks of this project go through'),
    }, async ({ make_default, ...input }) => (!setsUp() ? text(forbiddenText()) : attempt(() => {
      const saved = run(pipelineSave, { ...input, project_id: project.id }, lead);
      if (make_default) run(projectPipelineSet, { project_id: project.id, pipeline: saved.id }, lead);
      return describePipeline(saved);
    }))),
  ];
}

export function operatorTools({ project, turn, lead, tool }: Desk) {
  const { sender } = turn;
  return [
    tool('propose_decision', `Put a decision before the operator: what happened to a task and the actions to choose from. The operator picks one and DuckDock carries it out; you do not. Actions: ${Object.entries(DECISION_ACTIONS).map(([id, x]) => `${id}${x.comment ? ' (needs comment: the text the task agent gets)' : ''}`).join(', ')}. Put the option you recommend first.`, {
      task_id: z.string(), summary: z.string().describe('Two or three sentences: what happened and why a decision is needed'),
      options: z.array(z.object({ label: z.string().describe('Short name of the option, as on a button'), action: z.string(), comment: z.string().optional() })),
    }, async (input) => attempt(() => { propose(project.id, input); return 'shown to the operator'; })),

    tool('propose_improvement', 'Propose an improvement of DuckDock itself, the harness you work in, when it stands in the way of what the person asked: a tool or command you need does not exist, a rule or limit blocked a reasonable step, a pipeline or its purpose keeps sending work the wrong way, an agent prompt or skill is missing something. Say what you were trying to do, what stopped you and, when one of the allowed commands can make the change, the exact command. It lands in the improvements inbox for a person; nothing changes now, so go on with the work another way or tell the person. Not for the work of a task: that is create_task.', {
      attempted: z.string().describe('What you were trying to do when you ran into it'), ...proposalShape,
    }, async (input) => attempt(() => m().improvementProposed(run(improvementPropose, { ...input, project_id: project.id }, lead).title))),

    tool('show', `Open something in the panel beside the chat, for the person you are answering: a view (${PANEL_VIEWS.join(', ')}), and optionally a task on it. Use it when your answer is about that thing.`, {
      view: z.enum(PANEL_VIEWS), task: z.string().optional().describe('Task id to open over the view'),
      section: z.enum(SECTIONS).optional().describe('A section of the settings or of the extensions to open; it decides the view'),
      project: z.string().optional().describe('Another project to switch the person to, by id or name from list_projects; omit for this one'),
    }, async ({ view, task, section, project: other }) => {
      if (!turn.asked) return text(m().showNobody);
      const where = other ? projectNamed(other) : project;
      if (!where) return text(m().chatNoProject);
      if (task && getTask(task)?.project_id !== where.id) return text(m().taskNotFound);
      announce({ type: 'show', project_id: where.id, person: sender?.id ?? null, view: section ? sectionView(section) : view, task: task ?? null, ...(section ? { section } : {}) });
      return text(m().showDone);
    }),

    tool('set_settings', 'Change project settings: parallel agent slots, default pipeline, interface language. Only on a direct request from the operator.', {
      slots: z.number().int().min(1).max(MAX_SLOTS).optional(), pipeline_id: z.string().nullable().optional(), language: z.enum(['ru', 'en']).optional(),
    }, async ({ slots, pipeline_id, language }) => attempt(async () => {
      if (slots !== undefined || pipeline_id !== undefined) await run(projectUpdate, { id: project.id, slots, pipeline_id }, lead);
      if (language) run(configSet, { key: 'language', value: language }, lead);
      return 'ok';
    })),
  ];
}
