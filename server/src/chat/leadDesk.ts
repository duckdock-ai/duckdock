import { requestShape, serviceConnections, serviceRequest } from '../services/serviceCommands.js';
import { diagramEdit, diagramEditShape } from '../knowledge/diagramCommands.js';
import { PANEL_VIEWS, SECTIONS, sectionView } from '../platform/screens.shared.js';
import { describeView, tasksOfView, viewRemove, viewSave, viewSettings } from '../tasks/viewCommands.js';
import { getView, listProjects, listViews } from '../db.js';
import { authorName, waitingOf, type WaitKind } from '../people/waiting.js';
import { signedBy } from '../people/people.ee.js';
import { DECISION_ACTIONS, propose } from '../tasks/decisions.js';
import { describePipeline, describeStepTypes } from '../flows/pipelineCommands.js';
import { describeStatuses, projectStatuses } from '../fields/statuses.js';
import { projectProperties, readableProps, TYPE } from '../fields/properties.js';
import { taskValues } from '../fields/taskExtensions.js';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { personNoteAdd, personNoteRemove } from './personNotes.js';
import { getMemory, getPipeline, getProject, getTask, listAgents, listEvents, listPipelines, listTasks, type Project, type Task } from '../db.js';
import { agentModelSaid, providerCatalog, publicConnections } from '../agents/connections.js';
import { signInInput, signInLink } from '../agents/connectionCommands.js';
import { PROVIDERS } from '../people/auth.js';
import { m } from '../platform/i18n.js';
import { CommandError, run, type Actor } from '../platform/command.js';
import { readEntry } from '../knowledge/memory.js';
import { KNOWLEDGE_SOURCES, epicTasks, searchConversations, taskReport, waitsFor } from '../db.js';
import { pageLink } from '../knowledge/links.shared.js';
import { CHANGES_FILES, taskCreate, taskMessage, taskUpdate } from '../tasks/taskCommands.js';
import { ENDS_SAID, pipelineEnds } from '../flows/ends.js';
import { foundByMeaning, outline, readSection } from '../knowledge/memory.js';
import { outlineIndexed, readIndexed } from '../knowledge/sources.js';
import { withOriginalPicture } from '../knowledge/documents.js';
import type { Picture } from '../agents/adapters/duckdock/transcript.js';
import type { ToolReply } from '../agents/adapters/types.js';
import { memoryPlace, memorySave, memorySection } from '../knowledge/memoryCommands.js';
import { improvementPropose, proposalShape } from '../improve/improvements.js';
import { listModels } from '../agents/models.js';
import { Turn } from './chatTurn.js';
import { threadSaid } from './threadContext.js';
import { overlapsOf } from '../tasks/overlap.js';
import { queueWaitOf } from '../shapes/queueWait.shared.js';

const DETAIL_EVENTS = 5;
const MAX_DETAIL_EVENTS = 50;
const DETAIL_EVENT_CHARS = 300;
const DETAIL_TEXT_CHARS = 1500;
const MIN_TASK_TITLE_CHARS = 3;
const ISO_MINUTE_CHARS = 16;
const FOUND_MESSAGE_CHARS = 500;
export const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });
const propsOf = (t: Task) => { const p = getProject(t.project_id); const r = p ? readableProps(projectProperties(p), taskValues(t)) : {}; return Object.keys(r).length ? r : undefined; };
export const projectNamed = (ref: string) => listProjects().find((p) => p.id === ref) ?? listProjects().find((p) => p.name.toLowerCase() === ref.trim().toLowerCase());
export const unknownProject = (ref: string): string => `There is no project "${ref}". The projects are: ${listProjects().map((p) => p.name).join(', ')}. When it is not clear which one the person means, ask them.`;
export const PROJECT_FIELD = 'The project this acts on, by name or id from list_projects; omit for the home project of this chat.';
const projectField = () => z.string().optional().describe(PROJECT_FIELD);
const briefShape = {
  objective: z.string().optional().describe('Brief: why the task exists, the outcome it serves, in one or two sentences.'),
  deliver: z.string().optional().describe('Brief: what the worker hands back (a change, an answer, a page, a decision) and in what form.'),
  write_scope: z.string().optional().describe('Brief: where the worker may change things: the folders or files it may write, or "nothing" when it only reads.'),
  check: z.string().optional().describe('Brief: how to check the result is right: a command to run, a behaviour to see, the question it answers. A final check step of the pipeline reads it.'),
};
interface BriefGiven { objective?: string | undefined; deliver?: string | undefined; write_scope?: string | undefined; check?: string | undefined }
const briefMissing = (a: BriefGiven & { changes_files?: boolean | undefined }): string[] => [
  ...(['objective', 'deliver', 'check'] as const).filter((field) => !a[field]?.trim()),
  ...(a.changes_files && !a.write_scope?.trim() ? ['write_scope'] : []),
];
const briefNeeded = (fields: string[]) => `Not created: the brief needs ${fields.join(', ')}. Fill them and call create_task again.`;
const briefFrom = ({ objective, deliver, write_scope, check }: BriefGiven) => ([objective, deliver, write_scope, check].some((one) => one !== undefined) ? { objective, deliver, scope: write_scope, check } : undefined);

export function inProject(home: Project, ref: string | undefined, work: (project: Project) => Said | Promise<Said>): Said | Promise<Said> {
  const project = ref ? projectNamed(ref) : home;
  return project ? work(project) : text(unknownProject(ref ?? ''));
}
const overlapsSaid = (t: Task) => {
  const found = overlapsOf(t);
  return found.length ? { overlaps: found.map((one) => ({ task: one.b.id, title: one.b.title, status: getTask(one.b.id)?.status, kind: one.kind, where: one.where })) } : {};
};
const waitsOn = (t: Task) => { const wait = queueWaitOf(t); return wait ? { waits_on: wait } : {}; };
const brief = (t: Task) => ({ id: t.id, title: t.title, ...waitsOn(t), ...(t.kind === 'epic' ? { kind: t.kind } : {}), epic: t.parent_id ?? undefined, status: t.status, props: propsOf(t), waits_for: waitsFor(t).map((x) => x.id), activity: t.activity || undefined, branch: t.branch ?? undefined, tokens: t.tokens_in + t.tokens_out, loops: t.loops || undefined });

const URGENCY: WaitKind[] = ['repeated', 'stopped', 'question', 'conflict', 'held', 'unfinished', 'unreported', 'accept', 'start'];
function waitingFor(projectId: string, personId: string | undefined) {
  return listTasks().filter((t) => t.project_id === projectId && !t.archived).flatMap((t) => {
    const waiting = waitingOf(t);
    if (!waiting || (personId && waiting.people.length && !waiting.people.includes(personId))) return [];
    const { held, work, review } = taskReport(t);
    return [{ id: t.id, title: t.title, waits: waiting.kind, why: held?.text ?? (waiting.why || undefined), done: work?.summary, unfinished: work?.unfinished || undefined, review: review ? `${review.verdict}: ${review.summary}` : undefined, posted_by: authorName(t) || undefined, repeats: t.hold_repeats > 1 ? t.hold_repeats : undefined }];
  }).sort((a, b) => URGENCY.indexOf(a.waits) - URGENCY.indexOf(b.waits));
}

export const attempt = async (work: () => unknown) => { try { return text(await work()); } catch (e) { if (e instanceof CommandError) return text(e.message); throw e; } };

export interface Said { content: { type: 'text'; text: string }[]; pictures?: Picture[] }
const said = (reply: ToolReply): Said => (typeof reply === 'string' ? text(reply) : { ...text(reply.text), pictures: reply.pictures });
export interface LeadTool { name: string; description: string; shape: z.ZodRawShape; handler: (args: Record<string, unknown>) => Promise<Said> }
export type MakeTool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<Said>) => LeadTool;
export const inputProblem = (error: z.ZodError): Said => text(error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '));
export const plainTool: MakeTool = (name, description, shape, handler) => ({
  name, description, shape,
  handler: async (args) => { const parsed = z.strictObject(shape).safeParse(args); return parsed.success ? handler(parsed.data) : inputProblem(parsed.error); },
});
export interface Desk {
  project: Project; turn: Turn; lead: Extract<Actor, { kind: 'lead' }>; signal: AbortSignal;
  tool: MakeTool;
}

export function boardTools({ project, turn: { sender }, lead, tool }: Desk) {
  return [
    tool('list_tasks', 'List the tasks of a project with their status and current activity. Archived tasks are left out unless archived is true. With view (an id from list_views) only the tasks that saved view shows.', { archived: z.boolean().optional(), view: z.string().optional(), project: projectField() }, async ({ archived, view, project: ref }) => inProject(project, ref, (from) => {
      const saved = view ? getView(view) : undefined;
      if (view && saved?.project_id !== from.id) return text(m().viewMissing);
      return text((saved ? tasksOfView(saved) : listTasks().filter((t) => t.project_id === from.id && !!t.archived === (archived === true))).map(brief));
    })),

    tool('list_projects', 'The projects of this DuckDock with their folder and what each is doing: tasks by status. This chat belongs to one of them (home: true): what you create without naming a project goes there. Every tool and command that works in a project takes another one by name in project; you can read the folder of every project.', {}, async () =>
      text(listProjects().map((p) => {
        const counts: Record<string, number> = {};
        for (const t of listTasks()) if (t.project_id === p.id && !t.archived) counts[t.status] = (counts[t.status] ?? 0) + 1;
        return { id: p.id, name: p.name, folder: p.repo_path, ...(p.id === project.id ? { home: true } : {}), tasks: counts };
      }))),

    tool('list_views', 'The saved views of a project: named ways to show its tasks (layout, filter, sort) that people see as tabs over the board.', { project: projectField() }, async ({ project: ref }) => inProject(project, ref, (from) =>
      text(listViews().filter((v) => v.project_id === from.id).map(describeView)))),

    tool('save_view', viewSave.description, { id: z.string().optional(), name: z.string(), settings: viewSettings, project: projectField() }, async ({ project: ref, ...a }) => inProject(project, ref, (to) => attempt(() => run(viewSave, { ...a, project_id: to.id }, lead)))),

    tool('remove_view', viewRemove.description, { id: z.string() }, async ({ id }) => attempt(() => { if (!getView(id)) return m().viewMissing; return run(viewRemove, { id }, lead); })),

    tool('waiting_tasks', 'The tasks of a project that wait for the person you are answering, the most pressing first: an agent stopped (stopped), an agent asked a question (question), DuckDock holds the task (held), work is ready to be accepted (accept); repeated means the same step stopped for the same reason several times in a row (repeats), so doing the same again will likely not help: propose a different decision (another agent, a clearer or split task). Each comes with why it waits and what was done. When asked to go through them, take one at a time: say in two or three sentences what it is and what you advise, call propose_decision for it, and go to the next one only after the person has decided or asked to skip.', { project: projectField() }, async ({ project: ref }) => inProject(project, ref, (from) =>
      text(waitingFor(from.id, sender?.id)))),
  ];
}

const clipped = (said: string, limit: number) => (said.length > limit ? `${said.slice(0, limit)}…` : said);
export function taskDetails(t: Task, events = DETAIL_EVENTS, person?: string) {
  const { held, work, review } = taskReport(t);
  const thread = person ? threadSaid(t.id, person) : [];
  const parts = t.kind === 'epic' ? { tasks: epicTasks(t.id).map((one) => ({ ...brief(one), project: getProject(one.project_id)?.name })) } : {};
  return { ...(thread.length ? { thread } : {}), ...brief(t), ...parts, description: clipped(t.description, DETAIL_TEXT_CHARS), pipeline: getPipeline(t.pipeline_id)?.name, summary: work?.summary, unfinished: work?.unfinished || undefined, waits: waitingOf(t)?.kind, why: held?.text, review: review ? `${review.verdict}: ${review.summary}` : undefined, events: listEvents(t.id).slice(-events).map((e) => `[${e.kind}] ${e.actor}: ${clipped(e.text.replace(/\s+/g, ' '), DETAIL_EVENT_CHARS)}`) };
}

export function taskTools({ project, lead, tool, turn: { sender } }: Desk) {
  return [
    tool('task_details', `One task (for an epic also its tasks, with the project each lives in): its description, route, the summary of the work, why it waits for the person when it does, the last events of its feed (agent messages, tool calls, review verdicts), each cut short, and the last lines of the thread you and the person you answer keep about it (thread), with DuckDock's lines such as the person's decision on it. Call it only when the person's message needs the detail of one task that list_tasks does not give. events: how many of the last events to include, ${DETAIL_EVENTS} unless given, up to ${MAX_DETAIL_EVENTS}.`, { id: z.string(), events: z.number().int().min(1).max(MAX_DETAIL_EVENTS).optional() }, async ({ id, events }) => {
      const t = getTask(id);
      if (!t) return text(m().taskNotFound);
      return text(taskDetails(t, events, signedBy(sender)));
    }),

    tool('create_task', 'Create a task for a worker agent, in the home project of this chat or in the project you name. Use it for every change to files, for reading the person asked for as a result (find out, investigate, review, compare), for anything that needs the web or running code, and for each phase of an epic. A request that lists steps one after another is a task per step, each created now and waiting for the one before, not one task whose description lists the steps. So is a change whose places are not known yet (the person says so, or they are spread over the code): a study that finds them and the change waiting for it, in one epic and both created now, not one task whose worker first looks for the places. When the person chooses after a study, their decision task sits between the study and the work after it, and all three are created now, not after the study comes back; the study carries follow_up, since its result may change the plan. Not for a direct question a few places you read answer: answer that in the chat. Not for your own checklist (TodoWrite, TaskCreate). Give it a brief of four fields, objective, deliver, write_scope and check, and put everything else the worker needs into the description; the worker does not see this chat, so together they must stand on their own. It lands in the backlog and waits there until the person starts it.', {
      project: projectField(),
      title: z.string().min(MIN_TASK_TITLE_CHARS),
      ...briefShape,
      description: z.string().describe('Free text for what the brief does not hold: context, constraints, what was already tried, links.'),
      pipeline_id: z.string().optional().describe('Route through this pipeline instead of one agent. list_agents shows every pipeline with what it is for and how it ends: take one only when its purpose fits. With agent_id too, that agent does the work steps the pipeline leaves to the agent of the task; a pipeline whose work steps name their own agents refuses another one. Omit both this and agent_id to take the pipeline of the task type, else, for a change to files, the project pipeline, and for work that changes no files, an agent that changes none.'),
      route_reason: z.string().min(1).describe('Why this agent (or pipeline) fits the task, in one sentence naming what in its use_when or purpose matches. It is kept on the task for the person to check.'),
      type: z.string().optional().describe('Task type, an option of the project property Type (for example task, bug, small, research). A type may carry its own pipeline.'),
      agent_id: z.string().optional().describe('The one agent that does the task: the usual route. Pick it by use_when in list_agents; an agent that changes no files works in the project folder without a branch, and its result is accepted with nothing to merge.'),
      changes_files: z.boolean().optional().describe(`${CHANGES_FILES} Required for every task but an epic.`),
      start: z.boolean().optional().describe('Queue the task at once. Only when the person explicitly asked to start it now (go, start it); leave it out otherwise, and the task waits in the backlog.'),
      needs: z.array(z.string()).optional().describe('Ids of tasks that must be done before this one starts'),
      kind: z.enum(['task', 'epic']).optional().describe('epic: a goal that holds tasks; nobody runs it and it closes when its tasks do. Create the epic first, then its tasks with parent_id. Tasks that wait for each other through needs belong to one epic; create all of them in this turn, the person\'s decision task and the work after it too.'),
      parent_id: z.string().optional().describe('Id of the epic this task is part of'),
      criteria: z.array(z.string()).optional().describe('Acceptance criteria: what must be true for the task to be accepted, one checkable statement each. The worker and the reviewer are given them.'),
      follow_up: z.string().optional().describe('When this task does only part of what the person asked: what you will do with its result to finish the request (for example: write the two skills from this study). The chat shows that you will continue, and the person can cancel it. DuckDock brings you back once with the result when the task is accepted. Leave it out when the task is the whole request: you hear about it with the person\'s next message.'),
      skills: z.array(z.string()).optional().describe('Names of skills of the library (skill.list) the worker is given for this work: it sees them listed and loads them. A task that writes or checks a TLA+ model carries model-check.'),
      pages: z.array(z.string()).optional().describe('Ids of knowledge pages the worker must follow: they are put into its prompt in full. Attach the pages the task depends on instead of retelling them.'),
    }, async (a) => inProject(project, a.project, (to) => {
      if (a.kind !== 'epic' && a.changes_files === undefined) return text(m().changesFilesNeeded);
      const unbriefed = a.kind === 'epic' ? [] : briefMissing(a);
      if (unbriefed.length) return text(briefNeeded(unbriefed));
      try {
        const made = run(taskCreate, { project_id: to.id, title: a.title, description: a.description, brief: briefFrom(a), pages: a.pages, skills: a.skills, pipeline: a.pipeline_id, agent_id: a.agent_id, changes_files: a.changes_files, start: a.start, needs: a.needs, kind: a.kind, parent_id: a.parent_id, criteria: a.criteria, route_reason: a.route_reason, follow_up: a.follow_up, ...(a.type ? { props: { [TYPE]: a.type } } : {}) }, lead);
        return text({ ...brief(made), ...(to.id === project.id ? {} : { project: to.name }), pipeline: getPipeline(made.pipeline_id)?.name, ...overlapsSaid(made) });
      } catch (e) { if (e instanceof CommandError) return text(e.message); throw e; }
    })),

    tool('update_task', 'Change a task: title, description, a field of its brief, or move it. status "ready" queues it for agents, only when the person asked to start it; "backlog" parks it; a running task is stopped first. On an epic, "ready" queues every task of it still in the backlog, each starting once the tasks it needs are done, and the answer lists them in queued with what each waits for; this is how an epic is started. "done" and review decisions belong to the operator.', {
      id: z.string(), title: z.string().optional(), description: z.string().optional(), status: z.enum(['backlog', 'ready']).optional(),
      props: z.record(z.string(), z.unknown()).optional().describe('Task properties to set, by name, e.g. {"Priority": "High"}; null clears one. list_tasks shows the current values.'),
      needs: z.array(z.string()).optional().describe('Ids of the tasks this one waits for: the whole list, [] frees it. A queued task starts only when all of them are done.'),
      parent_id: z.string().nullable().optional().describe('Id of the epic to put the task into; null takes it out'),
      criteria: z.array(z.string()).optional().describe('The whole list of acceptance criteria; replaces the old one and clears the ticks'),
      ...briefShape,
    }, async ({ objective, deliver, write_scope, check, ...a }) => attempt(() => { const changed = run(taskUpdate, { ...a, brief: briefFrom({ objective, deliver, write_scope, check }) }, lead); return { ...brief(changed), ...('queued' in changed ? { queued: changed.queued } : {}), ...(write_scope === undefined ? {} : overlapsSaid(changed)) }; })),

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
    tool('list_agents', 'Worker agents and pipelines available in DuckDock. Pick an agent for a step by its use_when, not by its name or role; an agent with changes_files false can read and run but never edits the project. Only an agent with browser true can open the project in a browser: a check in a browser goes only to such an agent. Any agent that changes files can start a dev server through DuckDock and check that it starts by its output.', {}, async () => text({
      agents: listAgents().map((a) => ({ id: a.id, name: a.name, use_when: a.about || undefined, role: a.role, changes_files: a.read_only !== 1, browser: a.browser === 1, runtime: a.runtime, model: agentModelSaid(a) })),
      models: await listModels('claude-code', null).then((list) => list.map((x) => x.id), () => []),
      pipelines: listPipelines().map((p) => ({ id: p.id, name: p.name, for: p.purpose || undefined, ends: ENDS_SAID[pipelineEnds(p)], stages: p.stages.map((s) => s.name), default: p.id === project.pipeline_id })),
    })),
  ];
}

export function memoryTools({ project, lead, tool }: Desk) {
  const viewer = signedBy(lead.behalf);
  return [
    tool('about_person_add', personNoteAdd.description, { note: z.string() }, async (a) => attempt(() => run(personNoteAdd, a, lead))),
    tool('about_person_remove', personNoteRemove.description, { note: z.string() }, async (a) => attempt(() => run(personNoteRemove, a, lead))),
    tool('conversations_search', 'Search the earlier conversations with the operator in this project by words. Use it when the operator refers to something discussed before that is not in this conversation.', { query: z.string() }, async ({ query }) => {
      const found = searchConversations(project.id, viewer, query);
      return text(found.length ? found.map((f) => ({ conversation: f.title || f.conversation_id, when: new Date(f.ts).toISOString().slice(0, ISO_MINUTE_CHARS), who: f.role === 'user' ? 'operator' : 'you', text: f.text.slice(0, FOUND_MESSAGE_CHARS) })) : m().memoryNothing);
    }),
    tool('memory_search', 'Search what a project knows: the knowledge pages, the documents of the repository, past tasks and earlier conversations, by words and, when search by meaning is set up, by meaning. A finding names its id, whether it is a rule, a note or history, and the section or page that matched.', { query: z.string(), source: z.enum(KNOWLEDGE_SOURCES).optional().describe('Search only this kind of knowledge'), project: projectField() }, async ({ query, source, project: ref }) => inProject(project, ref, async (from) => text(await foundByMeaning(from.id, query, { sources: source ? [source] : [], viewer })))),
    tool('memory_read', 'Read one finding in full by its id: a knowledge page (after its text come the entries under it, the entries it links to and the entries that link to it), a document of the repository, a past task or an earlier conversation. Pass section to read only that part. A picture of the repository comes with its description, the text read from it and the picture itself.', { id: z.string(), section: z.string().optional(), project: projectField() }, async ({ id, section, project: ref }) => inProject(project, ref, async (from) => {
      const e = getMemory(id);
      if (e && e.project_id === from.id) return text(section ? readSection(e, section) : readEntry(e));
      const found = readIndexed(from.id, id, viewer, section);
      return found === null ? text(m().memoryNotFound) : said(await withOriginalPicture(from.id, id, found));
    })),
    tool('memory_move', 'Put a memory entry under another entry, or at the top level when parent is omitted.', { id: z.string(), parent: z.string().optional() }, async ({ id, parent }) => {
      const e = getMemory(id);
      if (!e) return text(m().memoryNotFound);
      return attempt(() => { run(memoryPlace, { id: e.id, parent_id: parent ?? null }, lead); return `moved ${e.id}`; });
    }),
    tool('memory_outline', 'List the sections of a memory entry: ids, headings, sizes, first lines. Use before editing a long entry.', { id: z.string(), project: projectField() }, async ({ id, project: ref }) => inProject(project, ref, (from) => {
      const e = getMemory(id);
      return text(e && e.project_id === from.id ? outline(e) : outlineIndexed(from.id, id) ?? m().memoryNotFound);
    })),
    tool('memory_edit_section', 'Rewrite one section of a memory entry (the plan included) and leave the rest untouched. Prefer this to memory_save for an existing entry. `section` is an id from memory_outline; to add a section omit it and pass `heading`.', {
      id: z.string(), section: z.string().optional(), heading: z.string().optional(), body: z.string(), project: projectField(),
    }, async ({ id, section, heading, body, project: ref }) => inProject(project, ref, (to) => attempt(() => run(memorySection, { project_id: to.id, id, section, heading, body }, lead)))),
    tool('memory_save', 'Write to the project memory, which every agent of the project is given before its task. kind "plan": the single project plan, saving replaces it, so send the whole text. kind "decision": what was chosen and why. kind "diagram": a drawing of blocks, notes, groups and links, such as a state chart; make it with an empty body and fill it with diagram_edit. kind "area": a named place for pages on one subject (a service, a part of the product); its body says in a line or two what belongs there, and pages are put into it with parent. Before saving a decision or a note look at the areas in the index and put it into the one it belongs to. kind "note": a fact about the project that is costly to rediscover. Pass id to rewrite an entry.', {
      kind: z.enum(['plan', 'decision', 'note', 'area', 'diagram']), title: z.string(), body: z.string().describe('Markdown. To link another entry write [its title](/p/<project id>/memory?page=<entry id>). A formula is TeX: $…$ inside a line, $$…$$ on lines of its own.'), id: z.string().optional(), parent: z.string().optional().describe('For a new entry: id of the entry to put it under'), project: projectField(),
    }, async ({ kind, title, body, id, parent, project: ref }) => inProject(project, ref, (to) => attempt(() => {
      const saved = run(memorySave, { project_id: to.id, id, kind, title, body, parent_id: parent, force: true }, lead);
      return `saved ${saved.id}; link to it as [${saved.title}](${pageLink(to.id, saved.id)})`;
    }))),
    tool('diagram_edit', `${diagramEdit.description} A new diagram is made with memory_save, kind "diagram" and an empty body.`, diagramEditShape, async (a) => attempt(() => {
      if (!getMemory(a.id)) return m().memoryNotFound;
      return run(diagramEdit, a, lead).body;
    })),
  ];
}

export function workflowTools({ project, tool }: Desk) {
  return [
    tool('list_workflow', 'How a project works: its statuses (board columns), its pipelines step by step with where each outcome leads, and the step types a pipeline can be built from. Read it before proposing or changing a workflow; propose the change with draft (project.statuses for the statuses, pipeline.save for a pipeline).', { project: projectField() }, async ({ project: ref }) => inProject(project, ref, (given) => { const from = getProject(given.id) ?? given; return text({
      statuses: describeStatuses(projectStatuses(from)),
      default_pipeline: from.pipeline_id,
      pipelines: listPipelines().map(describePipeline),
      step_types: describeStepTypes(),
    }); })),
  ];
}

export function operatorTools({ project, turn, lead, tool }: Desk) {
  const { sender } = turn;
  return [
    tool('propose_decision', `Put a decision before the operator: what happened to a task and the actions to choose from. The operator picks one and DuckDock carries it out; you do not. Actions: ${Object.entries(DECISION_ACTIONS).map(([id, x]) => `${id} (${x.hint}${x.comment ? '; needs comment: the text the task agent gets' : ''})`).join(', ')}. A task that waits for acceptance takes accept or apply, never both: apply when accepting it merges or delivers changes, accept when there are no changes or nothing is delivered; DuckDock refuses the wrong one. Say it in those words: "Accept result", "Apply changes". Put the option you recommend first.`, {
      task_id: z.string(), summary: z.string().describe('Two or three sentences: what happened and why a decision is needed'),
      options: z.array(z.object({ label: z.string().describe('Short name of the option, as on a button'), action: z.string(), comment: z.string().optional() })),
    }, async (input) => attempt(async () => { await propose(project.id, lead.conversationId ?? '', input); return 'shown to the operator'; })),

    tool('propose_improvement', 'Propose an improvement of DuckDock itself, the harness you work in, when it stands in the way of what the person asked: a tool or command you need does not exist, a rule or limit blocked a reasonable step, a pipeline or its purpose keeps sending work the wrong way, an agent prompt or skill is missing something. Say what you were trying to do, what stopped you and, when one of the allowed commands can make the change, the exact command. It lands in the improvements inbox for a person; nothing changes now, so go on with the work another way or tell the person. Not for the work of a task: that is create_task.', {
      attempted: z.string().describe('What you were trying to do when you ran into it'), ...proposalShape,
    }, async (input) => attempt(() => m().improvementProposed(run(improvementPropose, { ...input, project_id: project.id }, lead).title))),

    tool('show', `Open something in the panel beside the chat, for the person you are answering: a view (${PANEL_VIEWS.join(', ')}), and optionally a task on it. Use it when your answer is about that thing.`, {
      view: z.enum(PANEL_VIEWS), task: z.string().optional().describe('Task id to open over the view'),
      section: z.enum(SECTIONS).optional().describe('A section of the settings or of the extensions to open; it decides the view'),
      project: z.string().optional().describe('Another project, by id or name from list_projects; omit for this one. A task of it opens beside the chat and the person stays where they are; its mine or state view opens over all projects; any other view takes the person to that project.'),
    }, async ({ view, task, section, project: other }) => {
      if (!turn.asked) return text(m().showNobody);
      const where = other ? projectNamed(other) : project;
      if (!where) return text(m().chatNoProject);
      if (task && getTask(task)?.project_id !== where.id) return text(m().taskNotFound);
      announce({ type: 'show', project_id: where.id, person: sender?.id ?? null, view: section ? sectionView(section) : view, task: task ?? null, ...(section ? { section } : {}) });
      return text(m().showDone);
    }),
  ];
}
