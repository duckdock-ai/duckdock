import { z } from 'zod';
import { addChat, getTask, lineSaid, listAgents, listProjects, noteSkillLoaded, type Project } from '../db.js';
import type { ToolReply } from '../agents/adapters/types.js';
import type { SharedTool } from '../flows/bridge.js';
import { m } from '../platform/i18n.js';
import { askedByPerson, commandNamed, commands, consentedTo, personAsked, ConsentNeeded, LEAD_MODES, ProposeInstead, type ConsentRisk, type LeadMode, type Listed } from '../platform/command.js';
import { PERSON_ASKED, proposeChange, type ProposalPlace } from './proposals.js';
import { requestVerdict, type RequestVerdict } from './requestCheck.js';
import { pluginToolsFor, withinTime } from '../plugins/tools.js';
import { type Conversation } from '../db.js';
import { Turn } from './chatTurn.js';
import { leadAllowed, leadConsent, type ConsentPlace } from './leadConsent.js';
import { actionCards } from './actionCards.js';
import { draftConfirmed, MAX_DRAFT_ITEMS, propose, type Change } from './drafts.js';
import { ASK_TOOL } from './turnSteps.js';
import { PLAN_TOOLS } from '../agents/plan.js';
import { asking } from './chatQuestions.js';
import { actingFor } from '../people/people.ee.js';
import { listSkills, readSkill } from '../knowledge/skills.js';
import { Desk, MakeTool, PROJECT_FIELD, inputProblem, projectNamed, unknownProject, type LeadTool, type Said, agentTools, attempt, boardTools, memoryTools, operatorTools, taskTools, text, workflowTools } from './leadDesk.js';

const MAX_COMMAND_INPUT_SHOWN = 600;
const MAX_FIELD_SHOWN = 120;
const PROJECT_ID = 'project_id';
export const empty = (value: unknown) => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length);
export function shownInput(input: unknown, home: string): string {
  if (!input || typeof input !== 'object') return '';
  const fields = Object.entries(input).filter(([key, value]) => !(key === PROJECT_ID && value === home) && !empty(value));
  const named = (id: string) => getTask(id)?.title ?? listAgents().find((agent) => agent.id === id)?.name ?? listProjects().find((project) => project.id === id)?.name;
  const shown = (key: string, value: unknown) => {
    const name = typeof value === 'string' ? named(value) : undefined;
    if (name) return `«${name}»`;
    const said = typeof value === 'string' ? value : JSON.stringify(value);
    return `${key}: ${said.length > MAX_FIELD_SHOWN ? `${said.slice(0, MAX_FIELD_SHOWN)}…` : said}`;
  };
  return fields.map(([key, value]) => shown(key, value)).join('; ').slice(0, MAX_COMMAND_INPUT_SHOWN);
}
const recordOf = (input: unknown): Record<string, unknown> => (input && typeof input === 'object' && !Array.isArray(input) ? Object.fromEntries(Object.entries(input)) : {});
const titleOf = (command: string, input: Record<string, unknown>): string => (typeof input.title === 'string' && input.title ? input.title : command);
function proposeCall(place: ProposalPlace, command: string, given: unknown, title?: string, elsewhere = false) {
  const input = recordOf(given);
  const { title: _title, description, ...rest } = input;
  const shown = typeof description === 'string' && description.trim() ? description.trim() : shownInput(rest, place.projectId);
  return text(proposeChange(place, { command, title: title || titleOf(command, input), shown, input }, elsewhere));
}
const proposalPlace = (project: Project, turn: Turn, conversationId: string): ProposalPlace => ({ projectId: project.id, conversationId, turn });
const placeOf = ({ project, turn, signal }: Pick<Desk, 'project' | 'turn' | 'signal'>, conversationId: string): ConsentPlace => ({ project, asked: turn.asked === true, sender: turn.sender, signal, conversationId });

const COMMANDS_PAGE = 40;
const FIRST_LINE_CHARS = 140;
const SENTENCE_END = /^(.+?[.!?])(\s|$)/;
const COMMANDS_DESCRIPTION = 'Everything DuckDock can do, as named commands: every form and button of the interface is one of them. Gives a page of names with their effect (read, write, destructive), whether the person is asked first, whether it belongs to the person and goes through draft, and the first line of what each does; command_shape gives the whole description and the input. Narrow the list with words, or read the next page. Prefer a dedicated tool when one fits; use these for the rest.';
function firstLine(description: string): string {
  const line = SENTENCE_END.exec(description)?.[1] ?? description;
  return line.length > FIRST_LINE_CHARS ? `${line.slice(0, FIRST_LINE_CHARS)}…` : line;
}
const useOf = (c: Listed) => ({ asks_person: c.lead === 'ask', draft: c.lead === 'draft' || undefined });
const leadCommands = () => commands().filter((c) => c.lead !== 'never');
export function commandsPage({ about, page }: { about?: string | undefined; page?: number | undefined }) {
  const words = (about ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found = leadCommands().filter((c) => words.every((word) => c.name.toLowerCase().includes(word) || c.description.toLowerCase().includes(word)));
  const pages = Math.max(1, Math.ceil(found.length / COMMANDS_PAGE));
  const at = Math.min(page ?? 1, pages);
  return { total: found.length, page: at, pages, commands: found.slice((at - 1) * COMMANDS_PAGE, at * COMMANDS_PAGE).map((c) => ({ name: c.name, effect: c.effect, ...useOf(c), does: firstLine(c.description) })) };
}
export function commandShape(name: string) {
  const command = leadCommands().find((c) => c.name === name);
  return command ? { name: command.name, effect: command.effect, ...useOf(command), does: command.description, input: command.shape() } : m().noSuchCommand(name);
}

function commandTools(desk: Desk) {
  const { tool } = desk;
  return [
    tool('commands', COMMANDS_DESCRIPTION, { about: z.string().optional().describe('Words to look for in names and descriptions; a command matches when it has every word'), page: z.number().int().min(1).optional().describe('Which page of the list, from 1') }, async (asked) => text(commandsPage(asked))),
    tool('command_shape', 'One command in full: what it does, its effect, whether the person is asked first or it goes through draft, and its input as a JSON schema. Read it before running a command for the first time.', { name: z.string() }, async ({ name }) => text(commandShape(name))),
    tool('command', 'Run one command of DuckDock by name with its input. A command that removes something is put before the person first; if they refuse, do not try another way. A command marked draft is not run here: propose it with draft. A command whose input has project_id works in the home project of this chat unless you name another in project.', { name: z.string(), input: z.record(z.string(), z.unknown()).optional(), project: z.string().optional().describe(PROJECT_FIELD) }, async ({ name, input, project }) => {
      const command = commandNamed(name);
      if (!command || command.lead === 'never') return text(m().noSuchCommand(name));
      if (command.lead === 'draft') return text(m().draftOnly(name));
      const placed = placedInput(desk.project, command, input ?? {}, project);
      return 'unknown' in placed ? text(unknownProject(placed.unknown)) : runAsLead(desk, command, placed.input, attempt);
    }),
    draftTool(desk),
  ];
}

const shapeWithProject = z.object({ properties: z.object({ project_id: z.unknown() }) });
const takesProject = (command: Listed) => shapeWithProject.safeParse(command.shape()).success;
type Placed = { input: Record<string, unknown> } | { unknown: string };
function placedInput(home: Project, command: Listed, input: Record<string, unknown>, named: string | undefined): Placed {
  if (!takesProject(command)) return { input };
  const given = input[PROJECT_ID];
  const ref = named ?? (typeof given === 'string' && given ? given : undefined);
  const project = ref ? projectNamed(ref) : home;
  return project ? { input: { ...input, [PROJECT_ID]: project.id } } : { unknown: ref ?? '' };
}
const DRAFT_DESCRIPTION = 'Propose changes of what belongs to the person instead of saving them: the commands marked draft (agents with their prompt and skills, skills and their text, pipelines, statuses, project settings such as allowed hosts, starts, environments). DuckDock opens the real form or the skill text beside the chat, fills it field by field in front of the person (an edit of a text shows what changes), and asks them to save it or say what to change; several changes go in one call and are shown as one list the person takes or leaves item by item. Give for each change the command, its whole input (read command_shape first when unsure; for an edit give the id or name and every field you change) and a short title, and one summary: two or three sentences in the person\'s language that say what you propose and why. A change that needs what an earlier change of the same draft makes, such as the epic of a task or a task to wait for, gives that change a ref and writes ref:<its ref> where the id goes; DuckDock puts in the id when it saves. The result is their answer: what was saved, nothing saved, or what to change; on a change propose again with it.';
const draftChange = z.object({ command: z.string(), input: z.record(z.string(), z.unknown()), title: z.string().describe('A few words naming this change, as a list row'), ref: z.string().optional().describe('A short name later changes of this draft use as ref:<name> in place of the id this change makes'), project: z.string().optional().describe(PROJECT_FIELD) });
function draftTool(desk: Desk) {
  return desk.tool('draft', DRAFT_DESCRIPTION, {
    summary: z.string(), changes: z.array(draftChange).min(1).max(MAX_DRAFT_ITEMS),
  }, async ({ summary, changes }) => {
    const checked = changes.map(({ command: name, input, title, ref, project }): Change | { refused: unknown } => {
      const command = commandNamed(name);
      if (!command || command.lead === 'never') return { refused: m().noSuchCommand(name) };
      if (command.effect === 'read') return { refused: m().draftNotNeeded(name) };
      const placed = placedInput(desk.project, command, input, project);
      if ('unknown' in placed) return { refused: unknownProject(placed.unknown) };
      const problem = command.problem(placed.input);
      return problem ? { refused: { problem, shape: command.shape() } } : { command, input: placed.input, title, ref };
    });
    const refused = checked.flatMap((one) => ('refused' in one ? [one.refused] : []));
    if (refused.length) return text(refused);
    const valid = checked.flatMap((one) => ('refused' in one ? [] : [one]));
    if (desk.lead.mode === 'read' && !personAsked()) return valid.map((change) => proposeCall(proposalPlace(desk.project, desk.turn, desk.lead.conversationId ?? ''), change.command.name, change.input, change.title)).at(-1) ?? text(summary);
    if (!desk.turn.asked) return text(m().draftNobody);
    return attempt(() => propose(desk, summary, valid));
  });
}

async function runAsLead(desk: Desk, command: Listed, input: Record<string, unknown>, guard: (work: () => unknown) => Promise<ReturnType<typeof text>>) {
  if (command.lead !== 'ask') return guard(() => command.run(input, desk.lead));
  if (desk.lead.mode === 'read' && !personAsked()) return proposeCall(proposalPlace(desk.project, desk.turn, desk.lead.conversationId ?? ''), command.name, input);
  const refusal = await leadConsent(placeOf(desk, desk.lead.conversationId ?? ''), { command: command.name, shown: shownInput(input, desk.project.id), about: riskText(command.grants ? 'grants' : command.effect), lasting: false });
  if (refusal) return text(refusal);
  return guard(() => command.run(input, { kind: 'operator', person: desk.turn.sender }));
}

const pluginAttempt = (name: string) => async (work: () => unknown) => {
  try { return text(await withinTime(Promise.resolve(work()), name)); } catch (e) {
    if (e instanceof ConsentNeeded || e instanceof ProposeInstead) throw e;
    return text(e instanceof Error ? e.message : String(e));
  }
};

function pluginTools(desk: Desk) {
  return pluginToolsFor('lead').flatMap((entry) => {
    const command = commandNamed(entry.command);
    return command ? [desk.tool(entry.mcpName, command.description.slice(0, PLUGIN_DESCRIPTION_CHARS), entry.input.shape, async (args) => runAsLead(desk, command, args, pluginAttempt(entry.mcpName)))] : [];
  });
}

const modeOf = (conversation: Pick<Conversation, 'mode'>): LeadMode => LEAD_MODES.find((mode) => mode === conversation.mode) ?? 'read';
const MODE_LINES: Record<LeadMode, string> = {
  read: `Mode: Discuss. What the person asks you to do in their message (add this, fix it, create a task for it, start it) you do, giving their words in ${PERSON_ASKED}. A change that is your own idea, or one they only describe or consider (something like X would be nice, I am thinking of Y, which is better?), you call without ${PERSON_ASKED}: DuckDock does not make it and puts it on a proposal card the person runs once with Do it.`,
  ask: `Mode: Plan. What the person asks you to do in their message (add this, fix it, create a task for it, start it) you do, giving their words in ${PERSON_ASKED}. Every other change you propose with draft (a task as the command task.create), and so is a plan they ask for, its epic and tasks included; nothing of it is saved until the person saves it.`,
  auto: 'Mode: Do. You act on your own and still ask before what removes something or belongs to the person.',
};
export const modeLine = (conversation: Pick<Conversation, 'mode'>): string => MODE_LINES[modeOf(conversation)];

interface Asked { project: Project; turn: Turn; signal: AbortSignal; conversation: Conversation }
const riskText = (risk: ConsentRisk): string => (risk === 'grants' ? m().ask.riskGrants : risk === 'destructive' ? m().ask.riskDestructive : m().ask.riskWrite);
const consent = (at: Asked, asked: ConsentNeeded): Promise<string | null> =>
  leadConsent(placeOf(at, at.conversation.id), { command: asked.command, shown: shownInput(asked.input, at.project.id), about: riskText(asked.risk), lasting: asked.lasting });

const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 6;
const askShape = {
  questions: z.array(z.object({
    question: z.string().describe('The whole question, ending with a question mark'),
    header: z.string().describe('A label of one or two words shown above it'),
    multiSelect: z.boolean().default(false).describe('Whether the person may pick several options'),
    options: z.array(z.object({ label: z.string(), description: z.string().default('') })).min(1).max(MAX_OPTIONS),
  })).min(1).max(MAX_QUESTIONS),
};
const ASK_DESCRIPTION = 'Ask the person you are answering when you need their choice to go on: one to four questions, each with options to pick from (they can always write their own answer instead). The result is their answers. Ask only what you cannot find out with your tools.';
function askTool({ project, turn, signal, tool, lead }: Desk) {
  return tool(ASK_TOOL, ASK_DESCRIPTION, askShape, async (input) => {
    if (!turn.asked) return text(m().showNobody);
    const { answers, why } = await asking({ projectId: project.id, conversationId: lead.conversationId ?? '' }, input, signal);
    if (!answers) return text(m().unanswered[why ?? 'stopped']);
    const said = Object.entries(answers).map(([question, answer]) => `${question}\n→ ${answer}`).join('\n\n');
    if (lead.conversationId) addChat(project.id, 'user', said, { conversationId: lead.conversationId });
    return text(said);
  });
}

export const LEAD_SKILL_TOOL = 'skill_read';
const SKILL_READ_DESCRIPTION = 'Load a skill of the library by name: its instructions and the list of its other files. Pass file to read one of those files.';
function skillTool({ project, tool }: Desk) {
  return tool(LEAD_SKILL_TOOL, SKILL_READ_DESCRIPTION, { name: z.string(), file: z.string().optional().describe('A path from the skill\'s file list; omit to get the skill itself') }, async ({ name, file }) => {
    const skill = listSkills(project.repo_path).find((one) => one.enabled && one.name === name);
    if (!skill) return text(m().skillNotFound(name));
    if (!file) noteSkillLoaded(skill.name);
    return text(readSkill(skill, file));
  });
}

const LEAD_ALWAYS_LOADED = new Set(['list_agents', 'list_tasks','create_task', 'update_task', 'task_details', 'waiting_tasks', 'message_task', 'show', 'memory_search', 'memory_read', 'commands', 'command', 'draft', LEAD_SKILL_TOOL, ASK_TOOL]);
const PLUGIN_DESCRIPTION_CHARS = 1024;
export const alwaysLoaded = (name: string): boolean => LEAD_ALWAYS_LOADED.has(name);
export const LEAD_READS = ['Read', 'Grep', 'Glob'];
export const LEAD_BUILTIN_TOOLS = [...LEAD_READS, 'ToolSearch', ...PLAN_TOOLS];
const MIN_ASKED_CHARS = 2;
const personAskedField = z.string().optional().describe('The words of the person\'s message that ask you to make this change, copied exactly (for example: add a timezone column, fix it, create a task for this, start it). The epic and every task of a chain you make for such a request carry the words of that request. A wish they only describe or consider, a choice among options, a question or a request for a plan is not asking for the change: when the only words you could copy say what would be nice or what they think of (X would be nice, maybe Y), leave it out, as when the change is your own idea.');
const plainWords = (said: string) => said.normalize('NFKC').toLowerCase().replace(/[\s"'«»“”.,!?;:]+/g, ' ').trim();
export const saidInMessage = (words: string, message: string): boolean => { const plain = plainWords(words); return plain.length >= MIN_ASKED_CHARS && plainWords(message).includes(plain); };
const toldFirst = (told: string, said: Said): Said => ({ content: [{ type: 'text', text: told }, ...said.content] });
const gatedMode = (conversation: Pick<Conversation, 'mode'>) => modeOf(conversation) !== 'auto';
const VERDICT_TOLD: Record<Exclude<RequestVerdict, 'request'>, (words: string) => string> = { not_request: (words) => m().personAskedNotRequest(words), unchecked: (words) => m().personAskedUnchecked(words) };
async function askedVerdict(at: Asked, words: unknown): Promise<{ asked: boolean; told: string | null }> {
  if (typeof words !== 'string') return { asked: false, told: null };
  if (!saidInMessage(words, at.turn.text)) return { asked: false, told: m().personAskedNotSaid(words) };
  if (modeOf(at.conversation) !== 'read') return { asked: true, told: null };
  const verdict = await requestVerdict(at.turn, { projectId: at.project.id, message: at.turn.text, person: at.turn.sender?.id }, words);
  return verdict === 'request' ? { asked: true, told: null } : { asked: false, told: VERDICT_TOLD[verdict](words) };
}
const askingTool = (at: Asked): MakeTool => (name, description, shape, handler) => ({
  name, description, shape: gatedMode(at.conversation) ? { ...shape, [PERSON_ASKED]: personAskedField } : shape,
  handler: async (args) => {
    const { [PERSON_ASKED]: words, ...rest } = args;
    const parsed = z.strictObject(shape).safeParse(rest);
    if (!parsed.success) return inputProblem(parsed.error);
    const { asked, told } = await askedVerdict(at, words);
    const answer = asked ? await askedByPerson(() => answered(at, handler, parsed.data)) : await answered(at, handler, parsed.data);
    return told ? toldFirst(told, answer) : answer;
  },
});
async function answered<A>(at: Asked, handler: (args: A) => Promise<Said>, args: A): Promise<Said> {
  try { return await handler(args); } catch (e) {
    if (e instanceof ProposeInstead) return proposeCall(proposalPlace(at.project, at.turn, at.conversation.id), e.command, e.input, undefined, e.elsewhere);
    if (!(e instanceof ConsentNeeded)) throw e;
    const refusal = await consent(at, e);
    return refusal ? text(refusal) : consentedTo(e.command, () => handler(args));
  }
}

const jsonObject = z.object({ type: z.literal('object'), properties: z.record(z.string(), z.unknown()), required: z.array(z.string()).optional() }).loose();
const saidText = (said: Said): ToolReply => { const joined = said.content.map((part) => part.text).join('\n'); return said.pictures?.length ? { text: joined, pictures: said.pictures } : joined; };
export const sharedLeadTool = (tool: LeadTool): SharedTool => ({
  name: tool.name, description: tool.description, loaded: alwaysLoaded(tool.name),
  inputSchema: jsonObject.parse(z.toJSONSchema(z.object(tool.shape), { io: 'input' })),
  run: async (args) => saidText(await tool.handler(args)),
});

export const leadToolList = (desk: Desk) => [...boardTools(desk), ...taskTools(desk), ...agentTools(desk), ...memoryTools(desk), ...workflowTools(desk), ...operatorTools(desk), ...commandTools(desk), skillTool(desk), ...pluginTools(desk), askTool(desk)];
export const actingConversation = <C extends Pick<Conversation, 'mode'>>(conversation: C, turn: Pick<Turn, 'goal'>): C => (turn.goal ? { ...conversation, mode: GOAL_MODE } : conversation);
const GOAL_MODE: LeadMode = 'auto';
export function dockTools(project: Project, turn: Turn, signal: AbortSignal, given: Conversation): SharedTool[] {
  const { sender } = turn;
  const conversation = actingConversation(given, turn);
  const agreed = (command: string) => leadAllowed(placeOf({ project, turn, signal }, conversation.id), command);
  const acting = sender ?? actingFor(conversation.person_id);
  const desk: Desk = { project, turn, signal, lead: { kind: 'lead', projectId: project.id, conversationId: conversation.id, behalf: acting, mode: modeOf(conversation), agreed, confirmed: draftConfirmed, did: actionCards(project.id, conversation.id, acting), message: () => (turn.uuid ? lineSaid(conversation.id, turn.uuid) : undefined) }, tool: askingTool({ project, turn, signal, conversation }) };
  return leadToolList(desk).map(sharedLeadTool);
}
