import { DUCKDOCK_SERVER } from '../platform/toolServer.js';
import { createSdkMcpServer, tool as sdkTool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { getTask, lineSaid, listAgents, type Project } from '../db.js';
import { m } from '../platform/i18n.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { commandNamed, commands, ConsentNeeded, LEAD_MODES, type LeadMode, type Listed } from '../platform/command.js';
import { pluginToolsFor, withinTime } from '../plugins/tools.js';
import { type Conversation } from '../db.js';
import { Turn } from './chatTurn.js';
import { ask } from './chatQuestions.js';
import { draftConfirmed, MAX_DRAFT_ITEMS, propose, type Change } from './drafts.js';
import { PLAN_TOOLS } from './turnSteps.js';
import { Desk, MakeTool, agentTools, attempt, boardTools, memoryTools, operatorTools, taskTools, text, workflowTools } from './leadDesk.js';

const MAX_COMMAND_INPUT_SHOWN = 600;
const MAX_FIELD_SHOWN = 120;
const HIDDEN_FIELDS = ['project_id'];
export const empty = (value: unknown) => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length);
function shownInput(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const fields = Object.entries(input).filter(([key, value]) => !HIDDEN_FIELDS.includes(key) && !empty(value));
  const named = (id: string) => getTask(id)?.title ?? listAgents().find((agent) => agent.id === id)?.name;
  const shown = (value: unknown) => {
    const said = typeof value === 'string' ? value : JSON.stringify(value);
    const name = typeof value === 'string' ? named(value) : undefined;
    if (name) return `«${name}» (${said})`;
    return said.length > MAX_FIELD_SHOWN ? `${said.slice(0, MAX_FIELD_SHOWN)}…` : said;
  };
  return fields.map(([key, value]) => `${key}: ${shown(value)}`).join('; ').slice(0, MAX_COMMAND_INPUT_SHOWN);
}
async function agreed({ project, turn, signal }: Desk, command: Listed, input: unknown): Promise<boolean> {
  if (!turn.asked) return false;
  const question = m().leadAsks(command.name, shownInput(input));
  const answers = await ask(project.id, { questions: [{ question, header: m().leadAsksHeader, multiSelect: false, options: [{ label: m().leadAllow, description: command.description }, { label: m().leadRefuse, description: '' }] }] }, signal);
  return answers?.[question] === m().leadAllow;
}

function commandTools(desk: Desk) {
  const { tool } = desk;
  const open = () => commands().filter((c) => c.lead !== 'never');
  return [
    tool('commands', 'Everything DuckDock can do, as named commands: every form and button of the interface is one of them. Gives name, effect (read, write, destructive), whether the person is asked first, whether it belongs to the person and goes through draft, and what it does. Narrow the list with a word. Prefer a dedicated tool when one fits; use these for the rest.', { about: z.string().optional().describe('A word to look for in names and descriptions') }, async ({ about }) => {
      const word = about?.toLowerCase();
      return text(open().filter((c) => !word || c.name.toLowerCase().includes(word) || c.description.toLowerCase().includes(word)).map((c) => ({ name: c.name, effect: c.effect, asks_person: c.lead === 'ask', draft: c.lead === 'draft' || undefined, does: c.description })));
    }),
    tool('command_shape', 'The input one command takes, as a JSON schema. Read it before running a command for the first time.', { name: z.string() }, async ({ name }) => {
      const command = open().find((c) => c.name === name);
      return text(command ? command.shape() : m().noSuchCommand(name));
    }),
    tool('command', 'Run one command of DuckDock by name with its input. A command that removes something is put before the person first; if they refuse, do not try another way. A command marked draft is not run here: propose it with draft.', { name: z.string(), input: z.record(z.string(), z.unknown()).optional() }, async ({ name, input }) => {
      const command = commandNamed(name);
      if (!command || command.lead === 'never') return text(m().noSuchCommand(name));
      if (command.lead === 'draft') return text(m().draftOnly(name));
      return runAsLead(desk, command, input ?? {}, attempt);
    }),
    draftTool(desk),
  ];
}

const shapeWithProject = z.object({ properties: z.object({ project_id: z.unknown() }) });
const takesProject = (command: Listed) => shapeWithProject.safeParse(command.shape()).success;
const DRAFT_DESCRIPTION = 'Propose changes of what belongs to the person instead of saving them: the commands marked draft (agents with their prompt and skills, skills and their text, pipelines, statuses, project settings such as allowed hosts, starts, environments). DuckDock opens the real form or the skill text beside the chat, fills it field by field in front of the person (an edit of a text shows what changes), and asks them to save it or say what to change; several changes go in one call and are shown as one list the person takes or leaves item by item. Give for each change the command, its whole input (read command_shape first when unsure; for an edit give the id or name and every field you change) and a short title, and one summary: two or three sentences in the person\'s language that say what you propose and why. The result is their answer: what was saved, nothing saved, or what to change; on a change propose again with it.';
const draftChange = z.object({ command: z.string(), input: z.record(z.string(), z.unknown()), title: z.string().describe('A few words naming this change, as a list row') });
function draftTool(desk: Desk) {
  return desk.tool('draft', DRAFT_DESCRIPTION, {
    summary: z.string(), changes: z.array(draftChange).min(1).max(MAX_DRAFT_ITEMS),
  }, async ({ summary, changes }) => {
    if (desk.lead.mode === 'read') return text(m().leadReadOnly('draft'));
    if (!desk.turn.asked) return text(m().draftNobody);
    const checked = changes.map(({ command: name, input, title }): Change | { refused: unknown } => {
      const command = commandNamed(name);
      if (!command || command.lead === 'never') return { refused: m().noSuchCommand(name) };
      if (command.effect === 'read') return { refused: m().draftNotNeeded(name) };
      const given: Record<string, unknown> = { ...input, ...(takesProject(command) ? { project_id: desk.project.id } : {}) };
      const problem = command.problem(given);
      return problem ? { refused: { problem, shape: command.shape() } } : { command, input: given, title };
    });
    const refused = checked.flatMap((one) => ('refused' in one ? [one.refused] : []));
    if (refused.length) return text(refused);
    return attempt(() => propose(desk, summary, checked.flatMap((one) => ('refused' in one ? [] : [one]))));
  });
}

async function runAsLead(desk: Desk, command: Listed, input: Record<string, unknown>, guard: (work: () => unknown) => Promise<ReturnType<typeof text>>) {
  if (command.lead !== 'ask') return guard(() => command.run(input, desk.lead));
  if (desk.lead.mode === 'read') return text(m().leadReadOnly(command.name));
  if (!await agreed(desk, command, input)) return text(m().leadRefused);
  return guard(() => command.run(input, { kind: 'operator', person: desk.turn.sender }));
}

const pluginAttempt = (name: string) => async (work: () => unknown) => {
  try { return text(await withinTime(Promise.resolve(work()), name)); } catch (e) {
    if (e instanceof ConsentNeeded) throw e;
    return text(e instanceof Error ? e.message : String(e));
  }
};

function pluginTools(desk: Desk) {
  return pluginToolsFor('lead').flatMap((entry) => {
    const command = commandNamed(entry.command);
    return command ? [desk.tool(entry.mcpName, command.description.slice(0, PLUGIN_DESCRIPTION_CHARS), entry.input.shape, async (args) => runAsLead(desk, command, args, pluginAttempt(entry.mcpName)))] : [];
  });
}

const agreedAlways = new Map<string, Set<string>>();
const agreedOnce = new AsyncLocalStorage<true>();
const modeOf = (conversation: Conversation): LeadMode => LEAD_MODES.find((mode) => mode === conversation.mode) ?? 'auto';

interface Asked { project: Project; turn: Turn; signal: AbortSignal; conversation: Conversation }
async function consent({ project, turn, signal, conversation }: Asked, asked: ConsentNeeded): Promise<string | null> {
  if (!turn.asked) return m().leadNobody;
  const question = m().leadAsks(asked.command, shownInput(asked.input));
  const options = [{ label: m().leadAllowOnce, description: commandNamed(asked.command)?.description ?? '' }, { label: m().leadAllowAlways, description: m().leadAllowAlwaysHint(asked.command) }, { label: m().leadRefuse, description: '' }];
  const answer = (await ask(project.id, { questions: [{ question, header: m().leadAsksHeader, multiSelect: false, options }] }, signal))?.[question];
  if (answer === m().leadAllowAlways) agreedAlways.set(conversation.id, new Set([...(agreedAlways.get(conversation.id) ?? []), asked.command]));
  if (answer === m().leadAllowAlways || answer === m().leadAllowOnce) return null;
  return !answer || answer === m().leadRefuse ? m().leadRefused : m().leadRefusedWhy(answer);
}

const LEAD_ALWAYS_LOADED = new Set(['list_tasks', 'create_task', 'update_task', 'task_details', 'waiting_tasks', 'message_task', 'show', 'memory_search', 'memory_read', 'commands', 'command', 'draft']);
const PLUGIN_DESCRIPTION_CHARS = 1024;
export const alwaysLoaded = (name: string): boolean => LEAD_ALWAYS_LOADED.has(name);
export const LEAD_BUILTIN_TOOLS = ['Read', 'Grep', 'Glob', 'ToolSearch', ...PLAN_TOOLS];
const askingTool = (at: Asked): MakeTool => (name, description, shape, handler) => sdkTool(name, description, shape, async (args, extra) => {
  try { return await handler(args, extra); } catch (e) {
    if (!(e instanceof ConsentNeeded)) throw e;
    const refusal = await consent(at, e);
    return refusal ? text(refusal) : agreedOnce.run(true, () => handler(args, extra));
  }
}, { alwaysLoad: alwaysLoaded(name) });

export const leadToolList = (desk: Desk) => [...boardTools(desk), ...taskTools(desk), ...agentTools(desk), ...memoryTools(desk), ...workflowTools(desk), ...operatorTools(desk), ...commandTools(desk), ...pluginTools(desk)];
export function dockTools(project: Project, turn: Turn, signal: AbortSignal, conversation: Conversation) {
  const { sender } = turn;
  const agreed = (command: string) => agreedOnce.getStore() === true || (agreedAlways.get(conversation.id)?.has(command) ?? false);
  const desk: Desk = { project, turn, signal, lead: { kind: 'lead', projectId: project.id, conversationId: conversation.id, behalf: sender, mode: modeOf(conversation), agreed, confirmed: draftConfirmed, message: () => (turn.uuid ? lineSaid(conversation.id, turn.uuid) : undefined) }, tool: askingTool({ project, turn, signal, conversation }) };
  return createSdkMcpServer({ name: DUCKDOCK_SERVER, tools: leadToolList(desk) });
}
