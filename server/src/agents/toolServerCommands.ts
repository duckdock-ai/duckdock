import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { seal } from './connections.js';
import { createToolServer, deleteToolServer, getToolServer, setToolServer, type ToolServer } from '../db.js';
import { m } from '../platform/i18n.js';
import { checkToolServer } from './toolservers.js';


const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };

const kind = z.enum(['http', 'stdio']);

export const toolServerCreate = define({
  name: 'tool_server.create',
  lead: 'never',
  effect: 'write',
  description: 'Add an outside service agents can call: a name, its kind (http, the default, or stdio), its target (the URL for http, the command line for stdio) and its secrets as KEY=value lines.',
  input: z.object({ name: z.string().trim().default(''), kind: kind.default('http'), target: z.string().trim().default(''), secrets: z.string().trim().default('') }),
  run: ({ name, target, secrets, ...rest }, actor) => {
    manage(actor);
    if (!name || !target) throw new CommandError('invalid', m().toolServerFields);
    return { id: createToolServer({ name, kind: rest.kind, target, secrets: secrets ? seal(secrets) : '' }).id };
  },
});

export const toolServerUpdate = define({
  name: 'tool_server.update',
  lead: 'never',
  effect: 'write',
  description: 'Change an outside service by id: its name, kind, target, secrets (blank keeps the stored ones; clear_secrets removes them) and whether it is enabled. A changed address or credential has to be checked again.',
  input: z.object({ id: z.string(), name: z.string().trim().optional(), kind: kind.optional(), target: z.string().trim().optional(), secrets: z.string().trim().optional(), clear_secrets: z.boolean().optional(), enabled: z.union([z.boolean(), z.number()]).optional() }),
  run: (given, actor) => {
    manage(actor);
    const current = getToolServer(given.id);
    if (!current) throw new CommandError('not_found', m().toolServerNotFound);
    const f: Partial<Pick<ToolServer, 'name' | 'kind' | 'target' | 'secrets' | 'enabled' | 'checked' | 'ok' | 'detail'>> = {};
    if (given.name) f.name = given.name;
    if (given.kind) f.kind = given.kind;
    if (given.target) f.target = given.target;
    if (given.secrets) f.secrets = seal(given.secrets);
    if (given.clear_secrets) f.secrets = '';
    if (given.enabled !== undefined) f.enabled = given.enabled ? 1 : 0;
    if (f.kind !== undefined && f.kind !== current.kind || f.target !== undefined && f.target !== current.target || f.secrets !== undefined) Object.assign(f, { checked: null, ok: 0, detail: '' });
    setToolServer(current.id, f);
    return { ok: true };
  },
});

export const toolServerDelete = define({
  name: 'tool_server.delete',
  effect: 'destructive',
  description: 'Remove an outside service with its secrets. Agents no longer get its tools.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    deleteToolServer(id);
    return { ok: true };
  },
});

export const toolServerCheck = define({
  name: 'tool_server.check',
  effect: 'write',
  description: 'Connect to an outside service and store whether it answered and which tools it offers. No model request is made.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    manage(actor);
    if (!getToolServer(id)) throw new CommandError('not_found', m().toolServerNotFound);
    const { ok, detail } = await checkToolServer(id);
    return { ok: !!ok, detail };
  },
});
