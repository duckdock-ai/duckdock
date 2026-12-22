import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { findServer } from './serverKinds.js';
import { runtimes } from './adapters/index.js';
import { PROVIDERS, cancelLogin, loginInput, loginWithLink, signOutAt, startLogin } from '../people/auth.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { accountsDir, authModes, checkConnection, envKey, LIMIT_REASON, open, providerCatalog, seal, servedModels } from './connections.js';
import { noteLimit } from './usage.js';
import { modelIds, providerSpec, readsOrganizationCosts, signInProvider } from './providers.shared.js';
import { organizationCosts } from './organizationCosts.js';
import { WAYS, type Way } from '../shapes/ways.shared.js';
import { BUDGET_PERIODS } from '../shapes/budget.shared.js';
import { connectionSpend, unitOf, weightedOfAmount } from './connectionSpend.js';
import { planUsage } from './usage.js';
import { createConnection, deleteConnection, getConnection, setConnection, type Connection } from '../db.js';
import { m } from '../platform/i18n.js';
import { directApiOf } from './directApi.js';
import { chosenProperties } from './modelLimits.js';
import type { ChosenProperties, ModelProperties } from './modelProperties.shared.js';


const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };


const connectionForm = {
  name: z.string().trim().optional(),
  auth: z.enum(WAYS).optional(),
  secret: z.string().trim().optional(),
  provider: z.string().trim().optional(),
  base_url: z.string().trim().optional(),
  models: z.string().trim().optional(),
  budget: z.object({ amount: z.number().min(0), period: z.enum(BUDGET_PERIODS).default('none'), since: z.string().regex(ISO_DAY).nullish() }).nullish(),
  admin_secret: z.string().trim().nullish(),
  runs_here: z.boolean().optional(),
};
const givenForm = z.object(connectionForm);

const dayOf = (iso: string): number => { const [year = 0, month = 1, day = 1] = iso.split('-').map(Number); return new Date(year, month - 1, day).getTime(); };
function budgetFields(budget: z.infer<typeof givenForm>['budget'], auth: Way): Partial<Pick<Connection, 'budget' | 'budget_period' | 'budget_since'>> {
  if (budget === undefined) return {};
  if (!budget) return { budget: 0, budget_period: 'none', budget_since: null };
  return { budget: weightedOfAmount(unitOf({ auth }), budget.amount), budget_period: budget.period, budget_since: budget.since ? dayOf(budget.since) : null };
}

function adminFields(admin: string | null | undefined, c: Pick<Connection, 'provider' | 'auth'>): Partial<Pick<Connection, 'admin_secret'>> {
  if (admin === undefined || admin === '') return {};
  if (admin === null) return { admin_secret: '' };
  if (!readsOrganizationCosts(c)) throw new CommandError('invalid', m().adminKeyNotHere);
  return { admin_secret: seal(admin) };
}

function connectionFields(given: z.infer<typeof givenForm>, runtime: string, auth: Way) {
  const f: Partial<Pick<Connection, 'name' | 'auth' | 'secret' | 'budget' | 'budget_period' | 'budget_since' | 'provider' | 'base_url' | 'models' | 'runs_here'>> = {};
  if (given.provider !== undefined && providerSpec(given.provider)) f.provider = given.provider;
  if (given.base_url !== undefined) f.base_url = given.base_url.replace(/\/+$/, '');
  if (given.models !== undefined) f.models = modelIds(given.models).join(', ');
  if (given.name) f.name = given.name;
  if (given.auth && authModes(runtime).includes(given.auth)) f.auth = given.auth;
  if (given.secret) f.secret = seal(given.secret);
  if (given.runs_here !== undefined) f.runs_here = given.runs_here ? 1 : 0;
  return { ...f, ...budgetFields(given.budget, f.auth ?? auth) };
}

function requireWhole(c: Pick<Connection, 'auth' | 'secret' | 'base_url' | 'models'>) {
  if (c.auth === 'endpoint') {
    if (!URL.canParse(c.base_url)) throw new CommandError('invalid', m().endpointAddressRequired);
    if (!modelIds(c.models).length) throw new CommandError('invalid', m().endpointModelRequired);
    return;
  }
  if (c.auth !== 'local' && !c.secret) throw new CommandError('invalid', m().secretRequired);
}

export const providerList = define({
  name: 'provider.list',
  effect: 'read',
  description: 'The model providers DuckDock can connect, each with the ways in it offers (local: the login its own CLI keeps on this machine; token; api_key; endpoint: an address with model ids, for a compatible or local server), whether its CLI is installed and signed in here, and whether a local server answers right now.',
  input: z.object({}),
  run: (_input, actor) => { manage(actor); return providerCatalog(); },
});

export const endpointModels = define({
  name: 'endpoint.models',
  effect: 'read',
  description: 'Ask a model server which models it serves: base_url, and its key when it needs one (secret, or id of a saved connection to use its stored key). Answers with the model ids.',
  input: z.object({ base_url: z.string().trim(), secret: z.string().trim().default(''), id: z.string().optional() }),
  run: async ({ base_url, secret, id }, actor) => {
    manage(actor);
    if (!URL.canParse(base_url)) throw new CommandError('invalid', m().endpointAddressRequired);
    const stored = getConnection(id ?? null)?.secret;
    return servedModels(base_url.replace(/\/+$/, ''), secret || (stored ? open(stored) : '')).catch((e: unknown) => { throw new CommandError('invalid', e instanceof Error ? e.message : String(e)); });
  },
});

export const endpointFind = define({
  name: 'endpoint.find',
  effect: 'read',
  description: 'Find out what answers at an address a person gives, with its key when it needs one: Ollama, LM Studio, a llama.cpp server, an OpenAI-compatible API or an Anthropic-compatible one. Answers with the kind, the address to save (with /v1 added when the server answers there, and added_v1 true), the runtime that speaks to it, and the models it serves; or found false with why: nothing answers, it wants a key, or it answers without a model list. Use its answer for connection.create.',
  input: z.object({ base_url: z.string().trim().min(1), secret: z.string().trim().default('') }),
  run: async ({ base_url, secret }, actor) => {
    manage(actor);
    if (!URL.canParse(base_url)) throw new CommandError('invalid', m().endpointAddressRequired);
    return findServer(base_url, secret);
  },
});

export const connectionCreate = define({
  name: 'connection.create',
  lead: 'never',
  effect: 'write',
  description: 'Create a connection to a model provider: a name, the runtime it is for, the provider from provider.list, how it signs in (local: the CLI\'s own login on this machine; token or api_key: with a secret; endpoint: base_url and models, the model ids the server serves, with a secret only when the server asks for one) and an optional budget: amount (dollars for a connection billed per use, api_key or endpoint; weighted tokens for a subscription, local or token), period (none, day or month; a month renews on the day of the start date) and since (YYYY-MM-DD, the day spend starts to count); null removes it. from_env: true takes the API key from the server\'s own environment instead of secret. own_account: true (local way) gives the connection its own settings folder, so another account of the same provider can be signed in for it beside the machine\'s own login.',
  input: z.object({ ...connectionForm, name: z.string().trim().default(''), runtime: z.string().default(''), from_env: z.boolean().default(false), own_account: z.boolean().default(false) }),
  run: ({ name, runtime, from_env, own_account, ...given }, actor) => {
    manage(actor);
    if (!name || !Object.hasOwn(runtimes, runtime)) throw new CommandError('invalid', m().connectionNameRequired);
    const f = connectionFields(from_env ? { ...given, auth: 'api_key', secret: envKey(runtime) } : given, runtime, 'local');
    requireWhole({ auth: f.auth ?? 'local', secret: f.secret ?? '', base_url: f.base_url ?? '', models: f.models ?? '' });
    const { id } = createConnection({ name, runtime, ...f, provider: f.provider ?? signInProvider(runtime, f.auth ?? 'local') });
    if (own_account && (f.auth ?? 'local') === 'local') {
      const config_dir = join(accountsDir, id);
      mkdirSync(config_dir, { recursive: true, mode: OWNER_FOLDER });
      setConnection(id, { config_dir });
    }
    return { id };
  },
});

export const connectionUpdate = define({
  name: 'connection.update',
  lead: 'never',
  effect: 'write',
  description: 'Change a connection by id: its name, how it signs in, its secret (blank keeps the stored one), its base_url and models, its budget as in connection.create, admin_secret: an OpenAI Admin key that only reads the organization costs (connection.costs) and is never used for model calls; blank keeps the stored one, null removes it; and runs_here: true when the models behind its address run on this computer, so its runs cost nothing (a local proxy to a paid service stays false). Only a connection whose provider reports organization costs (OpenAI with an API key) takes one. A changed sign-in or address has to be checked again.',
  input: z.object({ id: z.string(), ...connectionForm }),
  run: ({ id, ...given }, actor) => {
    manage(actor);
    const current = getConnection(id);
    if (!current) throw new CommandError('not_found', m().connectionNotFound);
    const f = { ...connectionFields(given, current.runtime, current.auth), ...adminFields(given.admin_secret, { provider: given.provider ?? current.provider, auth: given.auth ?? current.auth }) };
    const auth = f.auth ?? current.auth;
    requireWhole({ auth, secret: f.secret ?? (auth === current.auth ? current.secret : ''), base_url: f.base_url ?? current.base_url, models: f.models ?? current.models });
    const changed = f.secret !== undefined || auth !== current.auth || (f.base_url !== undefined && f.base_url !== current.base_url) || (f.models !== undefined && f.models !== current.models);
    setConnection(current.id, { ...f, ...(f.auth === 'local' ? { secret: '' } : {}), ...(changed ? { checked: null, ok: 0, detail: '' } : {}) });
    return { ok: true };
  },
});

export const connectionDelete = define({
  name: 'connection.delete',
  effect: 'destructive',
  description: 'Delete a connection with its secret and, when it has its own account, sign that account out and remove its settings folder. Agents that ran through it fall back to the first connection of their runtime.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    manage(actor);
    const own = getConnection(id)?.config_dir;
    deleteConnection(id);
    if (own?.startsWith(accountsDir)) {
      cancelLogin('claude', own);
      await signOutAt(own);
      rmSync(own, { recursive: true, force: true });
    }
    return { ok: true };
  },
});

export const connectionCheck = define({
  name: 'connection.check',
  effect: 'write',
  description: 'Verify a connection with one short real request and store the outcome. Answers whether it works and, when not, why.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    manage(actor);
    if (!getConnection(id)) throw new CommandError('not_found', m().connectionNotFound);
    const checked = await checkConnection(id);
    if (checked.reason === LIMIT_REASON) await noteLimit(id);
    queueChanged();
    return { ok: !!checked.ok, detail: checked.detail, reason: checked.reason };
  },
});

export const connectionSpendOf = define({
  name: 'connection.spend',
  effect: 'read',
  description: 'What DuckDock itself spent through a connection: today, this calendar month and in total, in dollars at the list prices of the model catalog for a connection billed per use (api_key, endpoint) and in weighted tokens for a subscription. here is true for a connection whose models run on this computer (a local engine kind such as Ollama or LM Studio at an address on this machine, This computer, or a connection marked runs_here), which costs nothing; unpriced names the other models with no known price, an estimate at the price of the reference model. budget, when one is set, gives limit, spent, left, period, since and when it renews (resets, null for none). The provider does not report the remaining credit of an ordinary API key, so spend made outside DuckDock is not in these figures.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const c = getConnection(id);
    if (!c) throw new CommandError('not_found', m().connectionNotFound);
    return connectionSpend(c);
  },
});

export const connectionCosts = define({
  name: 'connection.costs',
  effect: 'read',
  description: 'What the whole organization spent at the provider this calendar month, read with the connection\'s Admin key from the provider\'s costs report (OpenAI with an API key only). total is in dollars, since is the start of the month; both are null when the connection has no Admin key. failed: true with detail when the provider refused or could not be reached. The figure includes spend made outside DuckDock. Only for those who manage DuckDock.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    const c = getConnection(id);
    if (!c) throw new CommandError('not_found', m().connectionNotFound);
    return organizationCosts(c);
  },
});

export const connectionUsage = define({
  name: 'connection.usage',
  effect: 'read',
  description: 'How much of the provider plan a connection has used: the plan windows (five hours, seven days, per model) with the percentage used and when each resets. Answers no windows when the connection has no plan limits (an API key, an own server) or is not working, and failed: true when the provider could not be asked.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => planUsage(id).then((usage) => usage ?? { windows: [], failed: false }).catch((e: unknown) => { throw new CommandError('not_found', e instanceof Error ? e.message : String(e)); }),
});

async function propertiesOf(c: Connection): Promise<ModelProperties[]> {
  const port = directApiOf(c)?.port(c);
  if (!port?.properties) throw new CommandError('conflict', m().connectionNoProperties);
  const read = port.properties;
  return Promise.all(modelIds(c.models).map((model) => read(model)));
}

export const connectionModelProperties = define({
  name: 'connection.model_properties',
  effect: 'read',
  description: "What DuckDock knows about each model of a connection that DuckDock's own runtime speaks to: its context window, whether it calls tools, and whether it reads images, each with where the value comes from: user (set with connection.model_property_set), server (the server said so), catalog (the model catalog) or assumed (nobody said; a window of 32K is assumed until it is set).",
  input: z.object({ id: z.string() }),
  run: async ({ id }) => {
    const c = getConnection(id);
    if (!c) throw new CommandError('not_found', m().connectionNotFound);
    return propertiesOf(c);
  },
});

export const connectionModelPropertySet = define({
  name: 'connection.model_property_set',
  effect: 'write',
  description: "Set what a model of a connection can do when its server does not say, or says it wrongly: window (context window in tokens), tools (whether it calls tools; off makes DuckDock write tool calls as text), images (whether it reads images; off leaves them out of what it is sent). null returns a property to what the server or the catalog says. Answers the model's properties as connection.model_properties gives them.",
  input: z.object({ id: z.string(), model: z.string().trim().min(1), window: z.number().int().positive().nullable().optional(), tools: z.boolean().nullable().optional(), images: z.boolean().nullable().optional() }),
  run: async ({ id, model, ...change }, actor) => {
    manage(actor);
    const c = getConnection(id);
    if (!c) throw new CommandError('not_found', m().connectionNotFound);
    if (!modelIds(c.models).includes(model)) throw new CommandError('not_found', m().connectionNoModel(model));
    const all = chosenProperties(c.properties);
    const next: ChosenProperties = { ...all[model] };
    for (const key of ['window', 'tools', 'images'] as const) {
      const value = change[key];
      if (value === null) delete next[key];
      else if (value !== undefined) Object.assign(next, { [key]: value });
    }
    const saved = setConnection(id, { properties: JSON.stringify({ ...all, [model]: next }) });
    if (!saved) throw new CommandError('not_found', m().connectionNotFound);
    const one = (await propertiesOf(saved)).find((p) => p.model === model);
    if (!one) throw new CommandError('not_found', m().connectionNoModel(model));
    return one;
  },
});

const OWNER_FOLDER = 0o700;
const provider = z.enum(PROVIDERS);
const signIn = { provider, connection_id: z.string().optional() };
const dirOf = (connectionId: string | undefined) => getConnection(connectionId ?? null)?.config_dir ?? '';
const signsIn = (actor: Actor) => { if (!mayManage(actor) && !(actor.kind === 'lead' && (!actor.behalf || actor.behalf.manage))) throw new CommandError('forbidden', m().needManage); };

export const signInLink = define({
  name: 'signin.link',
  lead: 'never',
  effect: 'write',
  description: 'Start the sign-in of a provider\'s own CLI on this machine (claude, github or codex) and wait until it shows the page to open: answers with the page address, the code to type there when there is one, and what the CLI printed. A sign-in already running is answered as it is.',
  input: z.object(signIn),
  run: (input, actor) => {
    signsIn(actor);
    return loginWithLink(input.provider, dirOf(input.connection_id));
  },
});

export const signInStart = define({
  name: 'signin.start',
  lead: 'never',
  effect: 'write',
  description: 'Start the sign-in of a provider\'s own CLI on this machine (claude, github or codex), or answer with the one already running: its page, its code and what it printed.',
  input: z.object(signIn),
  run: (input, actor) => {
    manage(actor);
    return startLogin(input.provider, dirOf(input.connection_id));
  },
});

export const signInInput = define({
  name: 'signin.input',
  lead: 'never',
  effect: 'write',
  description: 'Pass a line to a running sign-in, for example the code its page shows. Answers ok: false when no sign-in of this provider is running.',
  input: z.object({ ...signIn, text: z.string().default('') }),
  run: (input, actor) => {
    signsIn(actor);
    return { ok: loginInput(input.provider, input.text, dirOf(input.connection_id)) };
  },
});

export const signInCancel = define({
  name: 'signin.cancel',
  lead: 'never',
  effect: 'write',
  description: 'Stop a running sign-in of a provider and forget what it printed. Who is signed in does not change.',
  input: z.object(signIn),
  run: (input, actor) => {
    manage(actor);
    cancelLogin(input.provider, dirOf(input.connection_id));
    return { ok: true };
  },
});
