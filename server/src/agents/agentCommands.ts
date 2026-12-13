import { EFFORT_LEVELS } from '../platform/effort.shared.js';
import { INTERNET } from './internet.shared.js';
import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { createAgent, deleteAgent, updateAgent, type Agent } from '../db.js';
import { m } from '../platform/i18n.js';
import { skillNames } from '../db/skillNames.js';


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
  skills: z.union([z.string(), z.array(z.string())]).optional(),
  connection_id: z.string().nullish(),
  max_turns: z.number().nullish(),
};
const givenFields = z.object(agentFields);

function columns(given: z.infer<typeof givenFields>): Partial<Omit<Agent, 'id' | 'created' | 'name'>> {
  const out: Partial<Omit<Agent, 'id' | 'created' | 'name'>> = {};
  for (const field of TEXT_FIELDS) { const value = given[field]; if (value !== undefined) out[field] = value; }
  if (given.browser !== undefined) out.browser = given.browser ? 1 : 0;
  if (given.internet !== undefined) out.internet = given.internet;
  if (given.effort !== undefined) out.effort = given.effort;
  if (given.read_only !== undefined) out.read_only = given.read_only ? 1 : 0;
  if (given.skills !== undefined) out.skills = JSON.stringify(skillNames(given.skills));
  if (given.connection_id !== undefined) out.connection_id = given.connection_id || null;
  if (given.max_turns) out.max_turns = given.max_turns;
  return out;
}

export const agentCreate = define({
  name: 'agent.create',
  effect: 'write',
  description: 'Create a worker agent: its name, about (one or two sentences on when to give it work: the lead agent picks an agent by this), read_only (true: it may read and run but never change the project files), role (a free label), runtime (claude-code unless given), model, the prompt it works by, whether it gets a browser, the skills it always has, the connection it runs through and how many turns one run may take.',
  input: z.object({ name: z.string().default(''), ...agentFields }),
  run: ({ name, ...given }, actor) => {
    manage(actor);
    if (!name) throw new CommandError('invalid', m().agentNameRequired);
    return createAgent({ ...columns(given), name });
  },
  touches: (_, made) => [{ kind: 'agent', id: made.id, act: 'creates' }],
});

export const agentUpdate = define({
  name: 'agent.update',
  touches: ({ id }) => [{ kind: 'agent', id, act: 'changes' }],
  effect: 'write',
  description: 'Change a worker agent by id. Only the given fields change: name, about (when to give it work), read_only (may not change project files), role, runtime, model, prompt, browser, skills, connection_id (null for the first connection of the runtime), max_turns.',
  input: z.object({ id: z.string(), name: z.string().optional(), ...agentFields }),
  run: ({ id, name, ...given }, actor) => {
    manage(actor);
    if (name === '') throw new CommandError('invalid', m().agentNameRequired);
    updateAgent(id, { ...columns(given), ...(name === undefined ? {} : { name }) });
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
