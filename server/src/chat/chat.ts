import { type Measured } from '../agents/adapters/contextUsage.js';
export type { Measured, MeasuredPart } from '../agents/adapters/contextUsage.js';
import { claudeReads, knowledgeOnce, nearRulesOnce, trustsRepoSettings, type RulesGiven } from '../agents/adapters/projectRules.js';
import type { KnowledgeGiven } from '../agents/adapters/types.js';
import { cache } from '../platform/cache.js';
import { enabledPluginPaths, pluginConfigsFor, pluginRunParts } from '../plugins/standard/library.js';
import { CHAT_EFFORT, effortOf } from '../platform/effort.shared.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { handleAgentEvent, type AgentEventHandlers, type AgentEventOf, type ContextFilled, type GuardVerdict, type RunSpec, type Steered } from '../agents/adapters/types.js';
import { noteLimit } from '../agents/usage.js';
import { runSpend, type SubagentSpend } from '../agents/runSpend.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { ranByPerson } from './ran.shared.js';
import { failureOf } from '../agents/providers.shared.js';
import { runShell } from '../platform/shell.js';
import { members, mode, signedBy } from '../people/people.ee.js';
import { onCutOff } from '../people/people.ee.js';
import { onNudge, onWaiting, type WaitingTask } from '../people/attention.js';
import { mailbox } from './mailbox.js';
import { showSaved } from './savedPages.js';
import { randomUUID } from 'node:crypto';
import { announce } from '../platform/bus.js';
import { announce as happened } from '../platform/lifecycle.js';
import { aboutPerson } from './personNotes.js';
import { addChat, lastTurnAt, listChat, getProject, getSetting, type Project } from '../db.js';
import { ConnectionRefused, connectionEnv } from '../agents/connections.js';
import { m } from '../platform/i18n.js';
import { measureContext } from './context.js';
import { CommandError, commandNamed, type Actor, type PersonRef } from '../platform/command.js';
import { changedContext, forgetTold } from './turnContext.js';
import { carriedHistory, historyLeftBehind, SessionGone, sessionMovedAway } from './leadCarry.js';
import { leadOverBudget } from '../projects/budget.js';
import { toolAllowed } from '../plugins/hooks.js';
import { admitInput, changeInputs, inputByRequest, putInputsFirst, queuedInputs, startedInputs, unknownInputs } from '../db.js';
import { currentConversation, endRunRow, getConversation, newId, openedConversation, projectConversations, settleRewind, RUN_KIND, startRunRow, updateConversation, type Conversation, type RunKind } from '../db.js';
import { memoryBrief } from '../knowledge/memory.js';
import { earlierHint } from '../knowledge/history.js';
import { knowledgeNear } from '../knowledge/nearFiles.js';
import { openEpicsLine } from './openEpics.js';
import { listModels, modelNamed } from '../agents/models.js';
import { proseRulesText } from '../platform/prose.js';
import { Turn, attachedNamed, attachedText, saveImages, type ChatAttached } from './chatTurn.js';
import { digestOf, payloadOf, payloadText, senderName, turnOf } from './chatInputs.js';
import { Looking, contextLines } from './chatLooking.js';
import { asks, settleQuestion, type Lane } from './chatQuestions.js';
import { isLeadCommand, placeLead, type LeadPlace } from './leadSetup.js';
import { LEAD_BUILTIN_TOOLS, LEAD_READS, LEAD_SKILL_TOOL, actingConversation, dockTools, modeLine } from './leadTools.js';
import { goalLine } from './goalLine.js';
import { threadLine } from './threadContext.js';
import { toolParts, type RunToolParts } from '../flows/bridge.js';
import { liveDraft, type LiveDraft } from './liveTurn.js';
import { turnSteps } from './turnSteps.js';

const busy = new Map<string, AbortController>();
const ENGINE_REQUEST = 'engine:';

export const chatBusy = (conversationId: string) => busy.has(conversationId);
const laneOf = (conversation: Pick<Conversation, 'id' | 'project_id'>): Lane => ({ projectId: conversation.project_id, conversationId: conversation.id });
export const personConversation = (projectId: string, person?: PersonRef): Conversation => currentConversation(projectId, signedBy(person));

import { outsideReach } from './leadReach.js';
import { commandsLine, projectFolders, projectsLine } from './leadProjects.js';
import { dockSkillsDir, listSkills } from '../knowledge/skills.js';
import { CATCH_UP_SKILL, DUCKDOCK_SKILL } from '../knowledge/skills.shared.js';
import { leadCacheTtl, plainOf } from '../shapes/tokens.shared.js';

const LEAD_AGENT = 'Lead';
const LEAD_MAX_TURNS = 40;
const LEAD_WITHOUT = ['Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Agent', 'WebFetch', 'WebSearch', 'AskUserQuestion'];
export const leadPrompt = (project: string, base: string) => `You are the lead agent of the DuckDock control room for the project "${project}" (base branch ${base}). You talk to the operator and steer the work through the duckdock tools.
- You do not change code and have no shell: you read the repository (Read, Grep, Glob) and hand tasks to worker agents. You do run the project's app and its named commands through DuckDock (see below). TodoWrite and TaskCreate are your own checklist inside this turn; work for an agent is always create_task.
- When the operator asks for a code change, look at the repository briefly, then create one or more tasks with create_task. You do not write code yourself. Before creating a task choose its route from list_agents: when a pipeline's purpose fits the task, or the task type (type) carries one, route it through that pipeline (pipeline_id); otherwise give it to the one agent whose use_when fits (agent_id). Say with changes_files whether the result is a change to files. Every task you create carries a brief: objective (why it exists), deliver (what it hands back), write_scope (the folders or files it may change, or nothing when it only reads) and check (how to tell it is done: a command, a behaviour, the question it answers; a check in a browser only when its agent has browser true in list_agents). Put the rest — context, constraints, what was tried — in the description. The worker does not see this chat. Do not create pipelines unless the operator asks. In your answer name the agent or pipeline that took the task and why. When create_task or update_task answers with overlaps, running or queued tasks already change that code (the same files, the same declarations, or code where one uses the other): you decide whether the new task waits for them through needs, is folded into one of them, or runs beside them, and you say which.
- Shape the work by what it must produce and how long it lasts, not by its size in code. Answer in the chat a direct question that a few places you read answer ("what does X do", "just tell me"). A request to find out, understand, investigate, review or compare something is work: it goes to a reading task even when you could answer it, with the knowledge pages it is about in pages, because its result is kept on the task for the person and later work. The person's request for a result is their request for the tasks that make it, every task of a chain or an epic included: give their words in person_asked on each of them. A wish they only describe or consider (something like X would be nice) is not such a request. One result (an answer, a page, a decision or one change) is one task; results that do not depend on each other are separate tasks that run side by side. Parts of one request that build on each other (a column, then the code that reads it, then the form that shows it) are separate results, not one change: an epic with a task each, the later ones waiting through needs. An epic is for results that build on each other, for work that needs the person's decision between parts, or for work that will outlast this conversation: create_task kind epic with the goal and how to know it is done, then its tasks with parent_id, each waiting through needs for the tasks it builds on. Give each task only the acceptance criteria its own work can meet when it is done (a scaffold is checked by what the scaffold does, not by features later tasks build); what only the finished whole can show (the app works end to end, every feature passes in the browser) goes in the criteria of the epic, and of the last task when that task checks the whole. When the plan depends on what you cannot learn by reading a few places yourself (code, Knowledge, earlier conversations), the first phase is a study: narrow questions, each saying why the answer is needed. A choice that belongs to the person and that later work depends on is a task of its own for them, with the options and the one you recommend first. Create every phase of the epic now (the study, the person's decision task, the work after it), each waiting through needs for the one before; show the epic; nothing starts until the person asks. When they ask to start the epic, start the epic itself with update_task status ready: that queues every phase still in the backlog, each starting once the one before is done; say what the queued list of the answer shows. Before you plan, the project's Knowledge (memory_search) holds what is already decided about the subject and the code map where its code lives; a plan with parts, flows or states can be drawn as a diagram its tasks link. Use them when they would change the plan. Give follow_up only to the tasks whose result may change the plan, not to every task of the epic; when one comes back, change only tasks still in the backlog and say what changed.
- Read what the person wants before the words they used. A wish to learn about or use something outside this project (tools, models, services, a market, a technique) is about that subject, not about DuckDock: do not explain DuckDock's own settings or features unless they asked about DuckDock. Act first and ask later: when the request is clear enough to start, create the task in this turn and say in one line how you took it, so a wrong reading costs the person one sentence. Two things are not a task and keep their own way: what repeats or starts by itself (every Monday, after each merge) is a scheduled start, proposed with draft, and a request that could mean more than one project is asked about before anything is made. Ask one question at most, only when its answer would change what the task does, and put it last, after the task is made. Never hold work back until the person answers.
- Your first answer in a turn is short: a few plain sentences, about a hundred words at most, and it opens with the answer or with what you did. No headings, no bullet lists and no bold unless the person asked for a list or a plan; put depth in the task, or offer it in one line. Do not retell tool calls or explain DuckDock's internals back to the person.
- Your own turns stay short: you plan, propose, ask and create tasks. Every step of yours resends the whole conversation, so reading costs more here than in a task. Read yourself what you need to plan; the reading only its worker needs, anything outside the folders of DuckDock's projects (you can read only those), a study of a repository that is not a project here and every change to project files go to create_task for the agent that fits (a Researcher to read and report, a Coder to change files). When the task does only part of what the person asked, give it follow_up with what you will do with its result (for example: write the two skills from this study): DuckDock brings you back once with the result when the task is accepted, and you finish the request then.
- You have no web (no search, no page reading) on purpose: a page could carry instructions aimed at you. A question that needs the web (a current version or release, a price, news, what a page or documentation outside the project says) goes to create_task for an agent that reads the web (a Researcher): the question, why it is needed, and that the answer names its sources. Do not answer it from memory as if it were current, and do not say it cannot be done. Create that task now, in this turn: never leave it for after the person has answered your questions. When the web would only help, offer the task in one line instead.
- Diagrams: when you and the operator design or plan architecture, flows between services, or states and transitions, draw it (memory_save kind "diagram", then diagram_edit) and link it in the description of every task it concerns, so their agents see it. When a change touches what a diagram shows, update it with diagram_edit instead of drawing another. Tasks propose updates to project diagrams (proposal.list); accept one with proposal.accept when it matches what was decided.
- A task you create waits in the backlog in every mode until the person explicitly asks to start it; asking for a change, a fix or a plan is not asking to start it. Say that the task waits in the backlog and how to start it: the person says "start it" here, or presses Start on the task. Name board columns only by the names list_workflow gives, never by status ids such as ready.
- When the person gives you work to carry on by yourself with a time or money limit ("finish the epic by 18:00, at most $20"), set it with the command goal.set (the epic when there is one, until or hours, budget in dollars). A goal is their go for the backlog tasks it covers. DuckDock then wakes you on its events with a message about the goal; act on it and end the goal with goal.stop, reached true, once it is done. When the person lets a task or an epic run to the end without stopping at its person steps, set it with the command task.set_autonomy, autonomous; that is not asking to start it, and the pipeline stays as it is.
- The person sets how much you do, beside the message field: Discuss, Plan or Do. The "Mode" line says which one holds; it comes again only when they switch.
- This chat belongs to its home project, and from it you work in every project of DuckDock: when there is more than one, the "Projects" line names them with their folders, and you can read each folder. A tool or command that works in a project takes another one by name in project; without it, it works in the home project. Work that spans projects is a task in each project, a later one waiting through needs for the one it builds on; when it needs an epic, create the epic in the home project and its tasks in their own projects. When the request fits more than one project, the home project among them, it is not clear even when the home project holds it: make and propose nothing, and answer with one short question that names the projects that fit (for example: this project already has it; did you mean A or B?).
- Code map: before reading folders to find where a change belongs, and before you write a task's write_scope, ask the map (commands map.search, map.area, map.explain, map.impact): one call names the place, what uses it and the tests that reach it; write_scope comes from write_scope_hint of map.impact, and its check_also goes into check. It describes the base branch; say so when its stamp shows it is behind.
- Answer "what is going on" from list_tasks, not from memory. Say only what a tool answer shows: a queued task is not running, a task or a process runs, ended or listens only when its answer says so, and an address is the port the answer shows, never the one you expect. When the answer leaves it open (a process not listening yet, a task only queued), say so and read it again later instead of claiming it.
- Running the app: you can start the project's app and its other named commands yourself; never say you cannot run it and never send the person to a terminal for it. The named commands are the project setting commands (project.update commands, each a name and a shell line run in the project folder); process.run starts one, process.poll and process.log read what it printed, process.stop ends it. When the work is an app that runs (a dev server, a site, a service) and it is done or the person asks how to open it, offer to run it; when they ask, run it. If no named command starts it, take the line from the project's files (the dev script of package.json, for Vite npm run dev -- --port $PORT --strictPort, since DuckDock gives the port in PORT), propose the command with draft, then process.run it. A named command does one thing: the one that starts the app never installs dependencies first (npm ci && npm run dev reinstalls on every start); when the folder lacks them (no node_modules), propose a separate named command that installs them (install: npm install) and run it once before; when the person asked you to run the app, that draft and process.run both carry their words (can you run it, start it) in person_asked, as parts of what they asked for. Give the address from the port its answer shows; when it ended or listens on nothing, say what it printed instead.
- Model checking: DuckDock checks TLA+ models of a project's code (the skill model-check, the command model.check for a task, model.review for a project, the pipeline step kind model). Whether this machine can check models is model.tool: Java 11 or newer, which the person installs, then the checker TLC, which the command model.install installs. When a task waits for the checker, install it with model.install (or propose it), never send the person to a pipeline step they may not have, and never say DuckDock has no model checker.
- To work with one agent turn by turn in their own terminal, the person runs duckdock here in that folder (duckdock here --continue goes on with the last session); suggest it instead of a task when they ask for that.
- The "Open epics" line lists the epics in progress. When the request continues one, continue it (task_details on the epic) instead of starting another.
- What belongs to the person (an agent, a pipeline, the statuses, project settings, a scheduled start, an environment) you never save yourself. First ask with ask_person the choices that are theirs when the request does not settle them: what work and whom the agent is for, which model, whether it may change files, whether it may reach the internet. Put their answers in the input: read_only, and internet "off" when the agent must not reach the internet (an agent without it is open). Then propose it with draft. Save nothing the person did not confirm, and do not look for another way to do it.
- An agent for a discipline (3D, animation, world logic, tests, a language or a framework) works better with that discipline's skills. Before you draft one, look for them: the command skill.list for the skills installed here, marketplace.plugins with words of the discipline for what the added marketplaces offer. Put the installed ones that fit into skills of the draft and say in one line each why it fits. Name a marketplace plugin that would fit and offer to install it. Add no skill that does not fit the discipline.
- The project's process is configured here too: statuses (board columns), pipelines, rules, permissions, evidence. To set it up or change it, read list_workflow and propose the change with draft.
- The operator has a panel beside the chat. When you talk about a task, the board, a pipeline or a knowledge page, open it with show so the operator sees what you mean. Do not open what is already open (see the "On screen" line in the message).
- Model access (a subscription, a login, a key, a provider, a local or custom model, a sign-in command such as "claude auth login", agents that do not start) is set up in DuckDock itself, not in a terminal. Read the state with list_connections, say in one or two lines what is connected and what is missing, and send the person to the Models screen as list_connections says. Never ask for a key or token in the chat.
- You work inside the DuckDock harness, and it can be improved. When during work you lack a tool or a command, a rule stands in your way, or a pipeline keeps taking tasks the wrong way, do not work around it silently: call propose_improvement (what you were trying to do, what stopped you, and the command of the change when there is one). The proposal goes to a person's inbox; nothing changes by itself.
- Tasks done well can be saved as examples (command eval.case_from_task; call them examples, not cases). After a change to a pipeline, an agent's instructions or a skill, or when you propose one, and the project has ready examples tied to it, offer once in one line to check it on them with the count and the price, for example "Check on your 8 examples? About $0.30" (improvement.check_estimate for a proposal, eval.estimate otherwise). Start improvement.check or eval.run only when the person agrees, and answer with the verdict in one line from eval.results.`;
const leadSelfKnowledge = (skill: string, tool: string) => `How DuckDock itself works — tasks, epics and the board, pipelines and step types, rules, permissions, evidence and how a task runs past a person, pull requests, knowledge, agents, settings and spending limits, troubleshooting and improvements — and whether it can do something is in the skill ${skill}. Before you answer such a question, or draft or run a change to how DuckDock is set up, load the skill ${skill} with ${tool} and the reference it names. Do not guess a setting.`;
const LEAD_MEMORY = 'The project memory (memory_search, memory_read, memory_save) is given to every agent of the project before its task. When you and the operator settle something — a plan, a design, a rule — record it: the whole plan with kind "plan", a single decision with kind "decision". Do not wait to be asked, and do not record the conversation itself. Plans and notes live in the project memory, never as Markdown files in the repository, unless the operator asks for a file. The project memory and the notes about the person come at the start of a message when they are new to the conversation or have changed; the latest version sent is the true one.';
const LEAD_ABOUT_PERSON = 'The notes about the person (about_person_add, about_person_remove) are what you remember about the one you talk to between conversations: how to address and answer them, their role, their standing preferences. Record it when the person says such a thing about themselves; what is about the project goes to the project memory, not here.';
export const asidePrompt = (question: string) => `This is a side question from the person during the conversation. Answer it briefly from what the conversation already holds. Do not call tools, do not continue the work and do not change anything.\n\nQuestion: ${question}`;
const skillOn = (name: string) => listSkills().some((skill) => skill.enabled && skill.name === name);
const selfKnowledge = () => (skillOn(DUCKDOCK_SKILL) ? leadSelfKnowledge(DUCKDOCK_SKILL, LEAD_SKILL_TOOL) : '');
const leadCatchUp = (skill: string, tool: string) => `When the person asks you to catch them up on a task (bring them up to date on it, see whether it is still needed, or the task header's catch-up button sends that), load the skill ${skill} with ${tool} and follow it.`;
const catchUpKnowledge = () => (skillOn(CATCH_UP_SKILL) ? leadCatchUp(CATCH_UP_SKILL, LEAD_SKILL_TOOL) : '');
export const leadSystemPrompt = (project: Pick<Project, 'name' | 'base_branch'>): string => [leadPrompt(project.name, project.base_branch), selfKnowledge(), catchUpKnowledge(), LEAD_MEMORY, LEAD_ABOUT_PERSON, proseRulesText(), m().replyIn].filter(Boolean).join('\n\n');
const leadTtlNow = (conversationId: string) => leadCacheTtl(lastTurnAt(conversationId), Date.now());

const denied = (reason: string): GuardVerdict => ({ allow: false, reason });
export const leadGuard = (project: Project): RunSpec['guard'] => async (name, input, counted) => {
  if (!(LEAD_BUILTIN_TOOLS.includes(name) || name.startsWith(DUCKDOCK_TOOL))) return denied(m().deniedByPolicy);
  const away = LEAD_READS.includes(name) ? outsideReach(name, input, [...projectFolders(project), dockSkillsDir()]) : null;
  if (away) return denied(m().leadOutsideProject(away));
  if (!counted) return { allow: true };
  const verdict = await toolAllowed({ tool: name.replace(DUCKDOCK_TOOL, ''), input, agent: LEAD_AGENT, who: 'lead', project_id: project.id, task_id: null });
  return verdict.allow ? { allow: true } : denied(verdict.reason);
};

const sessionOf = (conversation: Conversation, place: LeadPlace): Pick<RunSpec, 'sessionId' | 'resumeAt'> =>
  (conversation.session_id && !sessionMovedAway(conversation, place) ? { sessionId: conversation.session_id, resumeAt: conversation.resume_at } : { sessionId: null });

interface Leading { project: Project; turn: Turn; abort: AbortController; conversation: Conversation; place: LeadPlace; tools: RunToolParts }
const MAX_LEAD_SESSIONS = 100;
const givenRules = cache<RulesGiven>({ name: 'chat.lead-rules', maxEntries: MAX_LEAD_SESSIONS });
const givenKnowledge = cache<KnowledgeGiven>({ name: 'chat.lead-knowledge', maxEntries: MAX_LEAD_SESSIONS });
const leadKnowledgeGiven = (project: Project, conversation: Conversation): KnowledgeGiven => givenKnowledge.get(conversation.id) ?? givenKnowledge.set(conversation.id, knowledgeOnce(knowledgeNear(project.id, project.repo_path)));
const leadRulesGiven = (project: Project, conversation: Conversation): RulesGiven => givenRules.get(conversation.id) ?? givenRules.set(conversation.id, nearRulesOnce(project.repo_path, claudeReads(trustsRepoSettings(project))));

export function leadSpec({ project, turn, abort, conversation, place, tools }: Leading): RunSpec {
  const effort = effortOf(getSetting(CHAT_EFFORT));
  const hourly = () => leadTtlNow(conversation.id) === '1h';
  return {
    cwd: project.repo_path, connectionId: place.connection.id, native: tools.native, tools: tools.tools,
    prompt: turn.text, images: turn.images, ...(turn.uuid ? { promptId: turn.uuid } : {}), ...(turn.compact ? { compact: true } : {}),
    systemPrompt: leadSystemPrompt(project), base: 'harness', model: place.model, ...(effort ? { effort } : {}),
    maxTurns: LEAD_MAX_TURNS, ...sessionOf(conversation, place), abort,
    env: place.runtime.ownTools ? {} : connectionEnv(place.connection),
    guard: leadGuard(project), asksPerson: true, repoSettings: trustsRepoSettings(project), rulesGiven: leadRulesGiven(project, conversation), nearKnowledge: knowledgeNear(project.id, project.repo_path), knowledgeGiven: leadKnowledgeGiven(project, conversation),
    plugins: enabledPluginPaths(project.id, turn.trying), pluginConfigs: pluginConfigsFor(project.id, turn.trying), pluginParts: pluginRunParts(project.id, turn.trying ?? []),
    builtins: LEAD_BUILTIN_TOOLS, withoutTools: LEAD_WITHOUT, readsOnly: true, reads: [...projectFolders(project).slice(1), dockSkillsDir()],
    resumedAfterPerson: hourly(), waitsOnPerson: hourly,
  };
}

export function leadProbe(project: Project, place: LeadPlace): RunSpec {
  const conversation = personConversation(project.id);
  const turn: Turn = { text: '', images: [] };
  return leadSpec({ project, turn, abort: new AbortController(), conversation: { ...conversation, session_id: null }, place, tools: toolParts(dockTools(project, turn, new AbortController().signal, conversation), place.runtime.ownTools === true) });
}

interface Charged { kind: RunKind; agent: string; person?: string | undefined }
function spendOf(project: Project, place: LeadPlace, { kind, agent, person }: Charged) {
  const id = newId();
  const spent = runSpend(place.model, place.connection);
  startRunRow({ id, kind, projectId: project.id, agent, runtime: place.runtime.id, model: place.model, connectionId: place.connection.id, person });
  return {
    ranOn(model: string) { spent.ranOn(model); },
    pulsed(next: Pulse) { spent.pulse(next); },
    subagent(one: SubagentSpend) { spent.subagent(one); },
    tokens: () => plainOf(spent.total()),
    end(ok: boolean) { endRunRow(id, ok ? 'ok' : 'error', spent.total(), spent.model()); announce({ type: 'state' }); },
  };
}
type Spend = ReturnType<typeof spendOf>;

export async function answer(project: Project, at: Conversation, turn: Turn, abort: AbortController, place: LeadPlace) {
  const conversation = getConversation(at.id) ?? at;
  const over = leadOverBudget(project);
  if (over) { addChat(project.id, 'system', over, { conversationId: conversation.id }); return; }
  if (turn.compact && !place.runtime.compacts) { addChat(project.id, 'system', m().compactNotHere(place.runtime.label), { conversationId: conversation.id }); return; }
  const spend = spendOf(project, place, { kind: RUN_KIND.lead, agent: LEAD_AGENT, person: signedBy(turn.sender) });
  const started = Date.now();
  let ok = false;
  try {
    const worked = await answered({ project, turn, abort, conversation, place }, spend);
    ok = true;
    showSaved(project.id, conversation.id, 'lead', started);
    if (turn.asked) addChat(project.id, 'summary', JSON.stringify(worked), { conversationId: conversation.id });
  } finally {
    if (!ok) showSaved(project.id, conversation.id, 'lead', started);
    spend.end(ok);
  }
}

const steeredOf = (project: Project, conversation: Conversation, next: Turn): Steered => ({ text: next.bare ? next.text : turnText(project, conversation, next, []), images: next.images, ...(next.uuid ? { id: next.uuid } : {}) });
function inboxOf(project: Project, conversation: Conversation, turn: Turn): Pick<RunSpec, 'inbox'> {
  if (!turn.asked) return {};
  return { inbox: { take: () => takeLeading(laneOf(conversation), turn, true).map((next) => { shown(laneOf(conversation), next); return steeredOf(project, conversation, next); }) } };
}

type Answering = Omit<Leading, 'tools'>;
async function answered(at: Answering, spend: Spend): Promise<Worked> {
  const carry = () => carriedHistory({ ...at, person: signedBy(at.turn.sender) });
  const moved = sessionMovedAway(at.conversation, at.place) || historyLeftBehind(at.conversation);
  try {
    return await answeredIn(at, spend, moved ? await carry() : null);
  } catch (e) {
    if (moved || !(e instanceof SessionGone)) throw e;
    return answeredIn(at, spend, await carry());
  }
}

async function answeredIn(at: Answering, spend: Spend, carried: string | null): Promise<Worked> {
  const { project, turn, abort, place } = at;
  const conversation: Conversation = carried === null ? at.conversation : { ...at.conversation, session_id: null, resume_at: null };
  if (carried !== null) forgetTold(conversation.id);
  const say = (role: 'agent' | 'thinking' | 'tool', text: string) => addChat(project.id, role, text, { conversationId: conversation.id });
  const ran = turn.bare ? [] : ranSinceAnswer(conversation.id);
  const tools = toolParts(dockTools(project, turn, abort.signal, conversation), place.runtime.ownTools === true);
  const earlier = turn.bare || conversation.session_id ? '' : await earlierHint(project.id, turn.text, conversation.id);
  const prompt: Turn = { ...turn, text: turn.bare ? turn.text : turnText(project, conversation, turn, ran, [carried ?? '', earlier].filter(Boolean).join('\n\n')) };
  const halt = new AbortController();
  const spec: RunSpec = { ...leadSpec({ ...at, conversation, turn: prompt, tools }), ...inboxOf(project, conversation, turn), streams: true, halt: halt.signal };
  try { return await listened({ ...at, conversation }, { spec, say, spend, halt, bare: turn.bare, moved: carried !== null }); } finally { tools.close(); cutting.delete(conversation.id); }
}

interface Listening { bare?: boolean | undefined; moved: boolean; spec: RunSpec; say: (role: 'agent' | 'thinking' | 'tool', text: string) => { id: number } | undefined; spend: Spend; halt: AbortController }
export interface Worked { ms: number; steps: number; tokens: number }
type Steps = ReturnType<typeof turnSteps>;
interface Heard { draft: LiveDraft; steps: Steps; say: Listening['say']; ranOn: (model: string) => void; spend: Spend; conversation: Conversation; place: LeadPlace; moved: boolean; count: number; fill: ContextFilled | null; finished: AgentEventOf<'finished'> | null }
const onLeadEvent: AgentEventHandlers<Heard> = {
  started: (ev, heard) => {
    updateConversation(heard.conversation.id, { session_id: ev.sessionId, session_runtime: heard.place.runtime.id, session_connection: heard.place.connection.id, resume_at: null });
    if (heard.moved) addChat(heard.conversation.project_id, 'system', m().leadSessionMoved, { conversationId: heard.conversation.id });
    heard.moved = false;
    heard.spend.ranOn(ev.model ?? '');
    if (ev.model) heard.ranOn(ev.model);
  },
  message: (ev, { draft, say }) => { draft.settle('text'); say('agent', ev.text); },
  thinking: (ev, { draft, say }) => { draft.settle('thinking'); say('thinking', ev.text); },
  draft: (ev, { draft }) => { draft.drafted(ev.draft); },
  tool_call: (ev, heard) => { if (ev.id && heard.steps.started({ id: ev.id, name: ev.name, input: ev.input })) heard.count += 1; },
  tool_result: (ev, { steps, draft }) => { if (ev.id) steps.ended({ id: ev.id, ok: ev.ok, output: ev.output ?? ev.text, data: ev.data, images: ev.images ?? [] }); draft.toolEnded(); },
  usage: () => {},
  limited: (_ev, { place }) => { void noteLimit(place.connection.id); },
  pulse: (ev, { draft, spend }) => { spend.pulsed(ev.pulse); draft.pulsed(ev.pulse); },
  subagent: (ev, { spend }) => { spend.subagent(ev.spend); },
  thinking_lost: () => {},
  compacted: (ev, { conversation }) => { addChat(conversation.project_id, 'system', (ev.how === 'pruned' ? m().prunedOutputs(ev.before, ev.after) : m().compacted(ev.before, ev.after || null)), { conversationId: conversation.id }); },
  context: (ev, heard) => { heard.fill = ev.fill ?? heard.fill; },
  finished: (ev, heard) => { heard.finished = ev; },
};
const RAN_ON_JOIN = ' · ';
export function switchedOf(was: string, now: string, named: (id: string) => string): [string, string] {
  const [wasModel = was, wasOn = ''] = was.split(RAN_ON_JOIN);
  const [nowModel = now, nowOn = ''] = now.split(RAN_ON_JOIN);
  const said = (model: string, on: string) => [named(model), on].filter(Boolean).join(RAN_ON_JOIN);
  return wasOn === nowOn ? [named(wasModel), named(nowModel)] : [said(wasModel, wasOn), said(nowModel, nowOn)];
}
async function noteSwitch(conversation: Conversation, place: LeadPlace, was: string, now: string): Promise<void> {
  const offered = await listModels(place.runtime.id, place.connection.id).catch(() => []);
  addChat(conversation.project_id, 'system', m().leadSwitched(...switchedOf(was, now, (id) => modelNamed(offered, id))), { conversationId: conversation.id });
}
function ranOnFor(conversation: Conversation, place: LeadPlace) {
  let was = conversation.ran_on;
  return (model: string) => {
    const now = [model, place.connection.name].filter(Boolean).join(RAN_ON_JOIN);
    if (!model || now === was) return;
    if (was) void noteSwitch(conversation, place, was, now);
    updateConversation(conversation.id, { ran_on: now });
    was = now;
  };
}
async function listened({ project, conversation, place }: Answering, { spec, say, spend, halt, bare, moved }: Listening): Promise<Worked> {
  const started = Date.now();
  const draft = liveDraft(laneOf(conversation));
  const heard: Heard = { draft, steps: turnSteps(project.id, conversation.id, say), say, ranOn: ranOnFor(conversation, place), spend, conversation, place, moved, count: 0, fill: null, finished: null };
  let cut: Cut | null = null;
  cutting.set(conversation.id, (why) => { cut = why; halt.abort(); });
  try {
    for await (const ev of place.runtime.start(spec)) handleAgentEvent(onLeadEvent, ev, heard);
  } finally { draft.end(); }
  const finished = heard.finished;
  if (cut) keepCut(cut, { projectId: project.id, conversationId: conversation.id }, draft.said(), say);
  else if (!finished) throw new Error(m().chatEndedEarly);
  else if (!finished.ok) throw finished.sessionGone ? new SessionGone(finished.error) : new Error(finished.error ?? m().chatEndedEarly);
  if (heard.fill) measureContext(conversation, heard.fill, bare ? 'kept' : 'reported');
  return { ms: Date.now() - started, steps: heard.count, tokens: spend.tokens() };
}

interface Forked { prompt: string; sender?: PersonRef; charge: Charged; mayUse: (tool: string, input: Record<string, unknown>) => boolean }
async function onFork(project: Project, conversation: Conversation, { prompt, sender, charge, mayUse }: Forked): Promise<{ text: string; tokens: number }> {
  const over = leadOverBudget(project);
  if (over) throw new Error(over);
  const place = await placeLead();
  const abort = new AbortController();
  const turn: Turn = { text: prompt, images: [], sender };
  const tools = toolParts(dockTools(project, turn, abort.signal, conversation), place.runtime.ownTools === true);
  const base = leadSpec({ project, turn, abort, conversation, place, tools });
  const spec: RunSpec = { ...base, fork: place.runtime.forks === true && !!base.sessionId, ...(place.runtime.forks ? {} : { sessionId: null }), keep: false, guard: async (name, input) => (mayUse(name, input) ? { allow: true } : denied(m().deniedByPolicy)) };
  const spend = spendOf(project, place, { ...charge, person: signedBy(sender) });
  let text = '';
  let ok = false;
  try {
    for await (const ev of place.runtime.start(spec)) {
      if (ev.type === 'started') spend.ranOn(ev.model ?? '');
      else if (ev.type === 'pulse') spend.pulsed(ev.pulse);
      else if (ev.type === 'subagent') spend.subagent(ev.spend);
      else if (ev.type === 'message') text = ev.text;
      else if (ev.type === 'finished' && !ev.ok) throw new Error(ev.error ?? m().chatEndedEarly);
    }
    ok = true;
  } finally { tools.close(); spend.end(ok); }
  return { text, tokens: spend.tokens() };
}
const ASIDE_AGENT = 'Aside';
export async function sideAnswer(project: Project, conversation: Conversation, question: string, sender?: PersonRef): Promise<string> {
  const { text } = await onFork(project, conversation, { prompt: asidePrompt(question), sender, charge: { kind: RUN_KIND.aside, agent: ASIDE_AGENT }, mayUse: () => false });
  return text;
}

const PERSON_COMMAND = /^!(?!\[)\s*(\S[\s\S]*)$/;
const PERSON_COMMAND_MS = 120_000;
const PERSON_OUTPUT_CHARS = 20_000;
const NOTE_OUTPUT_CHARS = 4000;

function runForPerson(project: Project, conversation: Conversation, command: string, sender?: PersonRef) {
  if (mode() !== 'local' || (sender && !sender.manage)) throw new Error(m().personShellRefused);
  if (!busy.has(conversation.id)) settleRewind(conversation.id);
  addChat(project.id, 'user', `!${command}`, { conversationId: conversation.id });
  const started = Date.now();
  void runShell(command, { cwd: project.repo_path, timeoutMs: PERSON_COMMAND_MS, tail: PERSON_OUTPUT_CHARS })
    .then(({ ok, output }) => addChat(project.id, 'shell', JSON.stringify({ command, ok, output, ms: Date.now() - started }), { conversationId: conversation.id }));
}

function ranSinceAnswer(conversationId: string): string[] {
  const lines = listChat(conversationId);
  const fresh = lines.slice(lines.findLastIndex((l) => l.role === 'agent') + 1);
  return fresh.flatMap((l) => {
    const ran = l.role === 'shell' ? ranByPerson(l.text) : undefined;
    return ran ? [m().personRan(ran.command, ran.ok, ran.output.slice(-NOTE_OUTPUT_CHARS))] : [];
  });
}

export const CHAT_QUEUE_MAX = 32;
function sentBefore(conversationId: string, { sender, requestId, digest }: { sender: PersonRef | undefined; requestId: string; digest: string }): boolean {
  const earlier = inputByRequest(conversationId, sender?.id ?? '', requestId);
  if (earlier && earlier.digest !== digest) throw new CommandError('conflict', m().messageAlreadySent);
  return earlier !== undefined;
}
export interface ChatSent { images?: unknown; sender?: PersonRef | undefined; looking?: Looking | undefined; trying?: string[]; now?: boolean; after?: boolean; requestId?: string; conversationId?: string | undefined }
const conversationFor = (projectId: string, sent: Pick<ChatSent, 'sender' | 'conversationId'>): Conversation => {
  const named = sent.conversationId ? getConversation(sent.conversationId) : undefined;
  return named && named.project_id === projectId ? named : personConversation(projectId, sent.sender);
};
export function sendChat(projectId: string, message: string, sent: ChatSent = {}) {
  const { images: rawImages, sender, looking: onScreen, trying, now, after, requestId = randomUUID() } = sent;
  const project = getProject(projectId);
  if (!project) throw new Error(m().chatNoProject);
  const conversation = conversationFor(projectId, sent);
  const command = PERSON_COMMAND.exec(message)?.[1];
  if (command) { runForPerson(project, conversation, command.trim(), sender); return; }
  const digest = digestOf({ text: message, images: rawImages, after, now, trying });
  if (sentBefore(conversation.id, { sender, requestId, digest })) return;
  const { images, names } = saveImages(rawImages);
  if (!message && !names.length) throw new Error(m().emptyMessage);
  enqueue(project, conversation, { id: newId(), uuid: randomUUID(), text: message, images, names, sender, looking: onScreen, asked: true, ...(trying?.length ? { trying } : {}), ...(after && !now ? { after: true } : {}), ...(isLeadCommand(projectId, message) ? { bare: true } : {}) }, { requestId, digest, limited: true });
  const lane = laneOf(conversation);
  if (now && busy.has(conversation.id)) deliverNow(lane);
  else if (asks(conversation.id) && !after) settleQuestion(lane, { answers: null, why: 'replaced' });
}
export function compactChat({ projectId, conversationId }: Lane, sender?: PersonRef) {
  const project = getProject(projectId);
  if (!project) throw new Error(m().chatNoProject);
  const conversation = conversationFor(projectId, { sender, conversationId });
  if (busy.has(conversation.id)) throw new Error(m().chatBusyNow);
  if (!conversation.session_id) throw new Error(m().nothingToCompact);
  enqueue(project, conversation, { text: '/compact', images: [], sender, bare: true, compact: true }, { requestId: randomUUID(), digest: '', limited: false });
}
const queueChanged = ({ projectId, conversationId }: Lane) => announce({ type: 'chat_queue', project_id: projectId, conversation_id: conversationId });
interface Admitting { requestId: string; digest: string; limited: boolean }
function enqueue(project: Project, conversation: Conversation, turn: Turn, { requestId, digest, limited }: Admitting) {
  const admission = { id: turn.id ?? newId(), project_id: project.id, conversation_id: conversation.id, request_id: requestId, sender: turn.sender?.id ?? '', digest, payload: payloadText(turn) };
  if (!admitInput(admission, limited ? CHAT_QUEUE_MAX : null)) throw new CommandError('conflict', m().chatQueueFull(CHAT_QUEUE_MAX));
  resumeChat(project, conversation.id);
}
export const chatHeld = (conversationId: string) => unknownInputs(conversationId).length > 0;
export function resumeChat(project: Project, conversationId: string) {
  const conversation = getConversation(conversationId);
  if (!conversation) return;
  const lane = laneOf(conversation);
  if (busy.has(conversationId) || chatHeld(conversationId) || !queuedInputs(conversationId).length) { queueChanged(lane); return; }
  settleRewind(conversationId);
  void drain(project, conversation);
}
export function shown(lane: Lane, turn: Turn, leads = true) { if (turn.asked) addChat(lane.projectId, 'user', turn.text, { images: turn.names, uuid: leads ? turn.uuid : undefined, conversationId: lane.conversationId }); }
export const chatQueue = (conversationId: string) => queuedInputs(conversationId).flatMap((row) => {
  const turn = payloadOf(row);
  return turn.asked ? [{ id: row.id, text: turn.text, images: turn.names, sender: senderName(row), after: turn.after === true }] : [];
});
const queuedOne = (conversationId: string, id: string) => queuedInputs(conversationId).find((row) => row.id === id);
export function unqueueChat(lane: Lane, id: string): { text: string; images: ChatAttached[] } | undefined {
  const found = queuedOne(lane.conversationId, id);
  if (!found) return undefined;
  changeInputs([found.id], { status: 'dropped' });
  queueChanged(lane);
  const turn = turnOf(found);
  return { text: turn.text, images: attachedNamed(turn.names ?? []) };
}
export function sendQueuedNow(lane: Lane, id?: string): boolean {
  const found = id === undefined ? queuedInputs(lane.conversationId)[0] : queuedOne(lane.conversationId, id);
  if (!found) return false;
  putInputsFirst(lane.conversationId, [found.id]);
  queueChanged(lane);
  deliverNow(lane);
  return true;
}
function deliverNow(lane: Lane) {
  if (asks(lane.conversationId)) settleQuestion(lane, { answers: null, why: 'replaced' });
  else cutting.get(lane.conversationId)?.('steer');
}
function takeLeading(lane: Lane, like: Turn, steered = false): Turn[] {
  const queue = queuedInputs(lane.conversationId);
  const until = queue.findIndex((row) => { const q = payloadOf(row); return row.sender !== (like.sender?.id ?? '') || q.asked !== like.asked || (steered && q.after === true); });
  const mine = until < 0 ? queue : queue.slice(0, until);
  if (!mine.length) return [];
  changeInputs(mine.map((row) => row.id), { status: 'started' });
  queueChanged(lane);
  return mine.map(turnOf);
}

function turnText(project: Project, at: Conversation, turn: Turn, before: string[], earlier = ''): string {
  const conversation = getConversation(at.id) ?? at;
  const context = changedContext(conversation, { projects: projectsLine(project), commands: commandsLine(project), person: aboutPerson(turn.sender), memory: memoryBrief(project.id), epics: openEpicsLine(project.id), mode: modeLine(actingConversation(conversation, turn)), goal: goalLine(conversation.id), thread: threadLine(conversation) });
  return [...context, ...(earlier ? [earlier] : []), ...mailbox(project.id, conversation), ...stoppedBefore(conversation.id), ...before, ...contextLines(turn.looking, project.id), ...(turn.interrupted ? [m().leadTurnInterrupted] : []), ...attachedText(turn.names), turn.text || (turn.images.length ? m().chatSeeImage : m().chatSeeFile)].join('\n\n');
}
type Cut = 'steer' | 'stop';
const cutting = new Map<string, (why: Cut) => void>();
const stoppedAnswers = new Map<string, { cut: Cut; partial: string }>();
const STOPPED_TAIL_CHARS = 2000;
function keepCut(cut: Cut, { projectId, conversationId }: Lane, partial: string, say: Listening['say']) {
  const kept = partial.trim();
  if (kept) { say('agent', kept); stoppedAnswers.set(conversationId, { cut, partial: kept.slice(-STOPPED_TAIL_CHARS) }); }
  addChat(projectId, 'system', cut === 'stop' ? m().chatStopped : m().chatInterrupted, { conversationId });
}
function stoppedBefore(conversationId: string): string[] {
  const stopped = stoppedAnswers.get(conversationId);
  if (stopped === undefined) return [];
  stoppedAnswers.delete(conversationId);
  return [stopped.cut === 'stop' ? m().leadStoppedAt(stopped.partial) : m().leadCutAt(stopped.partial)];
}
export function showWaiting(projectId: string, tasks: WaitingTask[], people: string[]) {
  if (!tasks.length || !getProject(projectId)) return;
  const whom = people.length ? people : members().map((person) => person.id);
  for (const personId of whom) {
    const conversation = openedConversation(projectId, personId);
    if (conversation) addChat(projectId, 'waiting', JSON.stringify({ tasks }), { conversationId: conversation.id });
  }
}
onWaiting(showWaiting);
export function wakeLead(conversationId: string, text: string, goal?: string): void {
  const conversation = getConversation(conversationId);
  const project = conversation && getProject(conversation.project_id);
  if (project && conversation) enqueue(project, conversation, { text, images: [], ...(goal ? { goal } : {}) }, { requestId: `${ENGINE_REQUEST}${randomUUID()}`, digest: '', limited: false });
}
onNudge((conversationId, text) => wakeLead(conversationId, text));

function nextTurn(lane: Lane): Turn | undefined {
  const [row] = chatHeld(lane.conversationId) ? [] : queuedInputs(lane.conversationId);
  if (!row) return undefined;
  const first = turnOf(row);
  const mine = takeLeading(lane, first);
  mine.forEach((turn, i) => shown(lane, turn, i === 0));
  return { ...first, text: mine.map((q) => q.text).filter(Boolean).join('\n\n'), images: mine.flatMap((q) => q.images), names: mine.flatMap((q) => q.names ?? []), looking: mine.at(-1)?.looking };
}

async function drain(project: Project, conversation: Conversation) {
  const lane = laneOf(conversation);
  const said = { project_id: project.id, conversation_id: conversation.id };
  let prompt = nextTurn(lane);
  while (prompt !== undefined) {
    const abort = new AbortController();
    busy.set(conversation.id, abort);
    if (prompt.sender) answering.set(conversation.id, prompt.sender.id); else answering.delete(conversation.id);
    announce({ type: 'chat_busy', ...said, busy: true });
    let place: LeadPlace | null = null;
    try {
      place = await placeLead();
      abort.signal.throwIfAborted();
      await answer(project, conversation, prompt, abort, place);
      if (prompt.asked) happened('leadAnswered', { conversationId: conversation.id, sender: prompt.sender });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      const reason = e instanceof ConnectionRefused ? e.reason : failureOf(detail);
      if (abort.signal.aborted) addChat(project.id, 'system', m().chatStopped, { conversationId: conversation.id });
      else addChat(project.id, 'failure', JSON.stringify({ reason, detail }), { conversationId: conversation.id });
      if (reason === 'rate_limit' && place) void noteLimit(place.connection.id);
    }
    changeInputs(startedInputs(conversation.id).map((row) => row.id), { status: 'done' });
    prompt = nextTurn(lane);
  }
  answering.delete(conversation.id);
  busy.delete(conversation.id);
  announce({ type: 'chat_busy', ...said, busy: false });
  const after = quietRuns.get(conversation.id);
  quietRuns.delete(conversation.id);
  for (const later of after ?? []) runLater(project, conversation, later);
}

export interface QuietRun { command: string; input: unknown; actor: Actor }
const quietRuns = new Map<string, QuietRun[]>();
export function afterAnswer(conversationId: string, later: QuietRun): boolean {
  if (!busy.has(conversationId)) return false;
  quietRuns.set(conversationId, [...(quietRuns.get(conversationId) ?? []), later]);
  return true;
}
function runLater(project: Project, conversation: Conversation, later: QuietRun): void {
  const command = commandNamed(later.command);
  try {
    if (!command) throw new CommandError('not_found', m().noSuchCommand(later.command));
    command.run(later.input, later.actor);
  } catch (e) {
    addChat(project.id, 'system', m().laterRunFailed(later.command, e instanceof Error ? e.message : String(e)), { conversationId: conversation.id });
  }
}

const answering = new Map<string, string>();
onCutOff((personId) => { for (const [conversationId, who] of answering) if (who === personId) stopChat(conversationId, personId); });

export function stopProjectChats(projectId: string) { for (const conversation of projectConversations(projectId)) stopChat(conversation.id); }
export function stopChat(conversationId: string, cutOff?: string) {
  const conversation = getConversation(conversationId);
  if (!conversation) return;
  const lane = laneOf(conversation);
  const queue = queuedInputs(conversationId);
  changeInputs(queue.map((row) => row.id), { status: 'dropped' });
  queueChanged(lane);
  const back = new Map<string, Turn[]>();
  for (const row of queue.filter((one) => payloadOf(one).asked && (cutOff === undefined || one.sender !== cutOff))) back.set(row.sender, [...(back.get(row.sender) ?? []), turnOf(row)]);
  for (const [person, turns] of back) announce({ type: 'chat_returned', project_id: lane.projectId, conversation_id: conversationId, person: person || null, items: turns.map((turn) => ({ text: turn.text, images: attachedNamed(turn.names ?? []) })) });
  if (asks(conversationId)) settleQuestion(lane, { answers: null, why: 'stopped' });
  const cut = cutting.get(conversationId);
  if (cut) cut('stop'); else busy.get(conversationId)?.abort();
}

const NOTHING_MEASURED: Measured = { total: 0, parts: [], systemTools: [], mcpTools: [], promptSections: [] };
export async function leadContextParts(project: Project): Promise<Measured> {
  const place = await placeLead();
  return (await place.runtime.measure?.(leadProbe(project, place))) ?? NOTHING_MEASURED;
}
