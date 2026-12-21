import { EFFORT_LEVELS } from '../platform/effort.shared.js';
import { INTERNET } from './internet.shared.js';
import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { createAgent, deleteAgent, getAgent, agentNameTaken, getConnection, placeChoice, runningWork, updateAgent, type Agent } from '../db.js';
import { runtimes } from './adapters/index.js';
import { newerPrompt, takeDefaultPrompt } from './seededPrompts.js';
import { m } from '../platform/i18n.js';
import { skillNames } from '../db/skillNames.js';
import { MAX_SUBAGENTS } from './subagents.shared.js';
import { NEW_ITEM } from '../platform/draft.shared.js';
import { engineFor } from './connections.js';


const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };

const TEXT_FIELDS = ['about', 'role', 'runtime', 'model', 'prompt', 'look'] as const;
const MAX_ABOUT_CHARS = 400;
const MAX_LOOK_CHARS = 64;

const agentFields = {
  about: z.string().max(MAX_ABOUT_CHARS).optional(),
  read_only: z.union([z.boolean(), z.number()]).optional(),
  role: z.string().optional(),
  runtime: z.string().optional(),
  model: z.string().optional(),
  prompt: z.string().optional(),
  look: z.string().max(MAX_LOOK_CHARS).optional(),
  browser: z.union([z.boolean(), z.number()]).optional(),
  effort: z.enum(['', ...EFFORT_LEVELS]).optional().describe('How hard the agent thinks and works: low, medium, high, xhigh or max; empty leaves it to the model'),
  internet: z.enum(INTERNET).optional().describe('open: the agent may reach the internet (within the project list when the project is isolated); off: only this machine'),
  subagents: z.number().int().min(0).max(MAX_SUBAGENTS).optional().describe(`How many sub-agents one run may start (the Agent tool of Claude Code), 0 to ${MAX_SUBAGENTS}; 0, the default, turns them off. The agents of plugins turned on for the project are not counted here: they stay available, up to ${MAX_SUBAGENTS} a run, unless a step turns sub-agents off. A sub-agent repeats the whole context and multiplies the cost; allow them only for an agent whose work is split by design`),
  skills: z.union([z.string(), z.array(z.string())]).optional(),
  connection_id: z.string().nullish(),
  place_id: z.string().nullish().describe('Where this agent works: a place id from place.list, such as a Docker container; null or local for this machine. A step or a task may choose another place; a project\'s place applies when none is chosen.'),
  max_turns: z.number().int().min(1).nullish(),
};
const givenFields = z.object(agentFields);

function checked(given: z.infer<typeof givenFields>, name: string | undefined, id: string | null): void {
  if (name !== undefined && !name) throw new CommandError('invalid', m().agentNameRequired);
  if (name && agentNameTaken(name, id)) throw new CommandError('conflict', m().agentNameTaken(name));
  if (given.runtime && !(given.runtime in runtimes)) throw new CommandError('invalid', m().agentRuntimeUnknown(given.runtime, Object.keys(runtimes)));
  if (given.connection_id && !getConnection(given.connection_id)) throw new CommandError('not_found', m().agentConnectionUnknown(given.connection_id));
}

function columns(given: z.infer<typeof givenFields>): Partial<Omit<Agent, 'id' | 'created' | 'name'>> {
  const out: Partial<Omit<Agent, 'id' | 'created' | 'name'>> = {};
  for (const field of TEXT_FIELDS) { const value = given[field]; if (value !== undefined) out[field] = value; }
  if (given.browser !== undefined) out.browser = given.browser ? 1 : 0;
  if (given.internet !== undefined) out.internet = given.internet;
  if (given.effort !== undefined) out.effort = given.effort;
  if (given.read_only !== undefined) out.read_only = given.read_only ? 1 : 0;
  if (given.subagents !== undefined) out.subagents = given.subagents;
  if (given.skills !== undefined) out.skills = JSON.stringify(skillNames(given.skills));
  if (given.connection_id !== undefined) out.connection_id = given.connection_id || null;
  Object.assign(out, placeChoice(given.place_id));
  if (given.max_turns) out.max_turns = given.max_turns;
  return out;
}

export const agentCreate = define({
  name: 'agent.create',
  effect: 'write',
  lead: 'draft',
  form: () => ({ place: { view: 'agents', item: NEW_ITEM } }),
  description: 'Create a worker agent: its name, about (one or two sentences on when to give it work: the lead agent picks an agent by this), read_only (true: it may read and run but never change the project files), role (a free label), runtime (empty, the default, follows its connection: the engine that fits it, as agent.engine says), model, the prompt it works by, whether it gets a browser, internet (off: only this machine; open by default), how many sub-agents one run may start (subagents, 0 by default), the skills it always has, the connection it runs through (none: the first working connection in the order they were added) and how many turns one run may take.',
  input: z.object({ name: z.string().trim().default(''), ...agentFields }),
  run: ({ name, ...given }, actor) => {
    manage(actor);
    checked(given, name, null);
    return createAgent({ runtime: '', ...columns(given), name });
  },
  touches: (_, made) => [{ kind: 'agent', id: made.id, act: 'creates' }],
});

export const agentUpdate = define({
  name: 'agent.update',
  touches: ({ id }) => [{ kind: 'agent', id, act: 'changes' }],
  effect: 'write',
  lead: 'draft',
  form: ({ id }) => ({ place: { view: 'agents', item: id } }),
  description: 'Change a worker agent by id. Only the given fields change: name, about (when to give it work), read_only (may not change project files), role, runtime, model, prompt, browser, internet (off: only this machine), subagents, skills, connection_id (null for the first working connection in the order they were added), max_turns. An empty runtime follows the connection.',
  input: z.object({ id: z.string(), name: z.string().trim().optional(), ...agentFields }),
  run: ({ id, name, ...given }, actor) => {
    manage(actor);
    checked(given, name, id);
    updateAgent(id, { ...columns(given), ...(name === undefined ? {} : { name }) });
    return { ok: true };
  },
});

export const agentTakeDefaultPrompt = define({
  name: 'agent.take_default_prompt',
  touches: ({ id }) => [{ kind: 'agent', id, act: 'changes' }],
  effect: 'write',
  lead: 'draft',
  form: ({ id }) => {
    const agent = getAgent(id);
    return { place: { view: 'agents', item: id }, card: true, ...(agent ? { change: { field: 'prompt', before: agent.prompt, after: newerPrompt(agent) ?? agent.prompt } } : {}) };
  },
  description: 'Put the newer default prompt of a built-in agent (Coder, Reviewer, Researcher) in place of its prompt, which the person edited. The agent page says when a newer default is available.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    const agent = getAgent(id);
    if (!agent || !takeDefaultPrompt(agent)) throw new CommandError('invalid', m().agentHasNoDefault);
    return { ok: true };
  },
});

export const agentDelete = define({
  name: 'agent.delete',
  effect: 'destructive',
  description: 'Delete a worker agent. Tasks assigned to it stay and are left without an agent.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    deleteAgent(id);
    return { ok: true };
  },
});

export const agentWorking = define({
  name: 'agent.working',
  effect: 'read',
  description: 'What the agents are doing right now: the tasks an agent is running on (id and title) and how many answers the lead agents are writing in chats (lead_turns). Quitting DuckDock stops all of them mid-work.',
  input: z.object({}),
  run: () => runningWork(),
});

export const agentEngine = define({
  name: 'agent.engine',
  effect: 'read',
  description: 'Which engine (runtime) would run an agent that uses this connection, by the same rule a task and the lead agent are placed with: the wanted runtime when the connection serves it and it is installed, otherwise the one the connection fits. An OpenAI key runs on DuckDock\'s own engine unless Codex is wanted and installed. runtime is null when no installed engine can use the connection.',
  input: z.object({ connection_id: z.string(), runtime: z.string() }),
  run: async ({ connection_id, runtime }) => ({ runtime: await engineFor(connection_id, runtime) }),
});
