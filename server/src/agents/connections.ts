import { agentEnv } from './adapters/hostEnv.js';
import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { claudeCodeRefusal, query } from './claudeCode.js';
import { budgetUsed, connectionSpend, inUnit, unitOf } from './connectionSpend.js';
import { getConnection, LIFTED_BY, liftProblemsOfConnection, listConnections, setConnection, type Agent, type Connection } from '../db.js';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { instanceKey as key } from '../platform/instanceKey.js';
import { accounts, claudeSignedIn, installHint, programOf, programRuns, settingsAt, type Provider } from '../people/auth.js';
import { z } from 'zod';
import { m } from '../platform/i18n.js';
import { DUCKDOCK_RUNTIME, failureOf, isFailure, modelIds, MODEL_PROVIDERS, type Failure } from './providers.shared.js';
import { ModelError, type ModelErrorKind } from './adapters/duckdock/transcript.js';
import type { AgentEventOf } from './adapters/types.js';
import { directApiOf, type DirectApi } from './directApi.js';
import { present } from '../platform/present.shared.js';
import { checkRun, claudeSpent, codexSpent, type Checked } from './checkRuns.js';
import { leadRuntime, roleRun } from '../settings/config.js';

const IV_BYTES = 12;
const PROBE_TIMEOUT_MS = 90_000;
const PROBE_ERROR_CHARS = 300;
const DETAIL_CHARS = 400;
export const NO_KEY = 'none';

export function seal(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
export function open(sealed: string): string {
  const [iv, tag, body] = sealed.split('.').map((p) => Buffer.from(p, 'base64'));
  if (!iv || !tag || !body) throw new Error('stored secret is damaged');
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

const SECRET_ENV: Record<string, Partial<Record<Connection['auth'], string>>> = {
  'claude-code': { token: 'CLAUDE_CODE_OAUTH_TOKEN', api_key: 'ANTHROPIC_API_KEY' },
  codex: { api_key: 'OPENAI_API_KEY' },
};
const OWN_ENDPOINT: Record<string, Connection['auth'][]> = { 'claude-code': ['endpoint'], [DUCKDOCK_RUNTIME]: ['endpoint'] };
export const authModes = (runtime: string): Connection['auth'][] => ['local', ...(Object.keys(SECRET_ENV[runtime] ?? {}) as Connection['auth'][]), ...(OWN_ENDPOINT[runtime] ?? [])];

export const envKeyName = (runtime: string): string => SECRET_ENV[runtime]?.api_key ?? '';
export const envKey = (runtime: string): string => process.env[envKeyName(runtime)] ?? '';

export function connectionEnv(c: Connection | undefined): Record<string, string> {
  if (!c || c.runtime === DUCKDOCK_RUNTIME) return {};
  if (c.auth === 'local') return { ...(envKeyName(c.runtime) ? { [envKeyName(c.runtime)]: '' } : {}), ...settingsAt(c.config_dir) };
  if (c.auth === 'endpoint') {
    const first = modelIds(c.models)[0] ?? '';
    return { ANTHROPIC_BASE_URL: c.base_url, ANTHROPIC_AUTH_TOKEN: c.secret ? open(c.secret) : NO_KEY, ANTHROPIC_API_KEY: '', ANTHROPIC_MODEL: first, ANTHROPIC_SMALL_FAST_MODEL: first, ANTHROPIC_DEFAULT_HAIKU_MODEL: first };
  }
  if (!c.secret) return {};
  const name = SECRET_ENV[c.runtime]?.[c.auth];
  return name ? { [name]: open(c.secret) } : {};
}

export const runtimesOf = (c: Connection): string[] => [...new Set([c.runtime, ...(directApiOf(c) ? [DUCKDOCK_RUNTIME] : [])])];
const serves = (c: Connection, runtime: string) => runtimesOf(c).includes(runtime);

export function connectionFor(agent: Pick<Agent, 'runtime' | 'connection_id'>): Connection | undefined {
  const fitting = listConnections().filter((c) => serves(c, agent.runtime));
  return getConnection(agent.connection_id) ?? fitting.find((c) => c.ok && !limitedUntil(c)) ?? fitting.find((c) => c.ok) ?? fitting[0];
}

export function modelFor(c: Connection | undefined, wanted: string): string {
  if (c?.auth !== 'endpoint') return wanted;
  const served = modelIds(c.models);
  return served.includes(wanted) ? wanted : served[0] ?? wanted;
}

const exec = (program: () => string, args: string[]) => new Promise<string>((resolve, reject) =>
  execFile(program(), args, { timeout: 15000 }, (err, stdout) => (err ? reject(err) : resolve(stdout.trim()))));

const PROGRAMS: Record<string, { program: Provider; name: string }> = { 'claude-code': { program: 'claude', name: 'Claude Code' }, codex: { program: 'codex', name: 'Codex' } };
export const runtimeRuns = (runtime: string): Promise<boolean> => { const own = PROGRAMS[runtime]; return own ? programRuns(own.program) : Promise.resolve(true); };
export const runtimeInstall = (runtime: string): string => { const own = PROGRAMS[runtime]; return own ? installHint(own.program) : ''; };
const programMissing = (runtime: string): string => { const own = PROGRAMS[runtime]; return own ? m().programMissing(own.name, installHint(own.program)) : m().unknownRuntime(runtime); };

async function cliInfo(c: Connection): Promise<{ version: string; account: string }> {
  const own = PROGRAMS[c.runtime];
  if (!own) return { version: '', account: '' };
  const version = await exec(programOf(own.program), ['--version']).catch(() => '');
  let account = '';
  if (c.runtime === 'claude-code' && c.auth === 'local' && version) {
    account = await claudeSignedIn(c.config_dir).then((signedIn) => signedIn.account, () => '');
  }
  return { version, account };
}

const LOCAL_PROBE_MS = 1500;
const REACH_MS = 5000;
const answers = (url: string, within: number) => fetch(url, { signal: AbortSignal.timeout(within) }).then(() => true, () => false);
class Unreachable extends Error {}
class Missing extends Error {}

const listed = z.object({ data: z.array(z.object({ id: z.string() })) }).transform((l) => l.data.map((x) => x.id));
const tagged = z.object({ models: z.array(z.object({ name: z.string() })) }).transform((l) => l.models.map((x) => x.name));
const MODEL_LISTS = [{ path: '/models', shape: listed }, { path: '/v1/models', shape: listed }, { path: '/api/tags', shape: tagged }];
export async function servedModels(baseUrl: string, secret: string): Promise<string[]> {
  const headers = secret ? { authorization: `Bearer ${secret}`, 'x-api-key': secret } : undefined;
  let reached = false;
  for (const { path, shape } of MODEL_LISTS) {
    const reply = await fetch(`${baseUrl}${path}`, { headers, signal: AbortSignal.timeout(REACH_MS) }).catch(() => undefined);
    reached ||= !!reply;
    const ids = reply?.ok ? shape.safeParse(await reply.json().catch(() => undefined)) : undefined;
    if (ids?.success && ids.data.length) return ids.data;
  }
  throw new Error(reached ? m().noModelList : m().nothingListens(baseUrl));
}

const PROBE_PROMPT = 'Reply with the single word OK.';
const servedModel = async (c: Connection, api: DirectApi): Promise<string> => modelIds(c.models)[0] ?? (await api.listed(c))[0]?.id ?? '';

async function probeDirect(c: Connection, api: DirectApi): Promise<void> {
  const model = await servedModel(c, api);
  if (!model) throw new Error(m().endpointModelRequired);
  await checkRun(c, DUCKDOCK_RUNTIME, model, async () => ({ spent: (await api.ask(c, { system: 'Answer briefly.', prompt: PROBE_PROMPT }, model)).spent, model }));
}

export const codexProbeEnv = (c: Connection): Record<string, string> => agentEnv(connectionEnv(c));

async function probe(c: Connection, runs: boolean): Promise<void> {
  if (c.auth === 'endpoint' && !(await answers(c.base_url, REACH_MS))) throw new Unreachable(m().nothingListens(c.base_url));
  const api = directApiOf(c);
  if (api) await probeDirect(c, api);
  else if (c.runtime === DUCKDOCK_RUNTIME) throw new Error(m().needsDirectApi);
  if (c.runtime === DUCKDOCK_RUNTIME || (api && !runs)) return;
  if (!runs) throw new Missing(programMissing(c.runtime));
  const outdated = c.runtime === 'claude-code' ? await claudeCodeRefusal() : null;
  if (outdated) throw new Missing(outdated);
  if (c.runtime === 'codex') {
    await checkRun(c, c.runtime, '', () => new Promise<Checked>((resolve, reject) => execFile('codex', ['exec', '--json', PROBE_PROMPT],
      { timeout: PROBE_TIMEOUT_MS, env: codexProbeEnv(c) }, (err, out, stderr) => (err ? reject(new Error(stderr.trim().slice(-PROBE_ERROR_CHARS) || err.message)) : resolve({ spent: codexSpent(out), model: '' })))));
    return;
  }
  await checkRun(c, c.runtime, '', () => claudeProbe(c));
}

async function claudeProbe(c: Connection): Promise<Checked> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  let model = '';
  try {
    for await (const msg of query({
      prompt: PROBE_PROMPT,
      options: { abortController: abort, maxTurns: 1, settingSources: [], allowedTools: [], env: agentEnv(connectionEnv(c)) },
    })) {
      if (msg.type === 'system' && msg.subtype === 'init') model = msg.model;
      if (msg.type === 'result') {
        if (msg.subtype !== 'success' || msg.is_error) throw new Error(msg.subtype === 'success' ? msg.result : msg.subtype);
        return { spent: claudeSpent(msg.usage), model };
      }
    }
    throw new Error(m().sessionNoResult);
  } finally { clearTimeout(timer); }
}

const KIND_FAILURE: Record<ModelErrorKind, Failure> = {
  auth: 'rejected', billing: 'billing', rate_limit: 'rate_limit', model_not_found: 'model', network: 'unreachable', timeout: 'timeout',
  overloaded: 'unknown', server: 'unknown', context_overflow: 'unknown', too_large: 'unknown', thinking_binding: 'unknown', invalid: 'unknown', unknown: 'unknown',
};
function modelErrorFailure(error: ModelError): Failure {
  const kind = KIND_FAILURE[error.kind];
  return kind === 'unknown' ? failureOf(error.message) : kind;
}
export const errorFailure = (error: unknown): Failure => (error instanceof ModelError ? modelErrorFailure(error) : failureOf(error instanceof Error ? error.message : String(error)));
export const runFailure = (ev: AgentEventOf<'finished'>): Failure => (ev.kind ? KIND_FAILURE[ev.kind] : failureOf(ev.error ?? ''));

const checking = new Map<string, Promise<Connection>>();
export const LIMIT_REASON = 'rate_limit';
const staleLimit = (c: Connection) => !c.ok && c.reason === LIMIT_REASON;
export function checkConnection(id: string): Promise<Connection> {
  const running = checking.get(id);
  if (running) return running;
  const job = (async () => {
    const c = getConnection(id);
    if (!c) throw new Error(m().connectionNotFound);
    const { version, account } = await cliInfo(c);
    let ok = true;
    let detail = account;
    let reason = '';
    try { await probe(c, !PROGRAMS[c.runtime] || !!version); } catch (e) {
      ok = false;
      detail = (e instanceof Error ? e.message : String(e)).slice(0, DETAIL_CHARS);
      reason = e instanceof Unreachable ? 'unreachable' : e instanceof Missing ? 'missing' : errorFailure(e);
    }
    const limited = reason === LIMIT_REASON;
    const checked = present(setConnection(id, { checked: Date.now(), ok: ok || limited ? 1 : 0, detail, version, reason, account, ...(ok ? { limited_until: null } : {}) }), 'connection');
    if (ok) liftProblemsOfConnection(id, LIFTED_BY.check);
    return checked;
  })().finally(() => checking.delete(id));
  checking.set(id, job);
  return job;
}

export const limitedUntil = (c: Connection): number | null => (c.limited_until && c.limited_until > Date.now() ? c.limited_until : null);
export const markLimited = (id: string, until: number | null) => { if ((getConnection(id)?.limited_until ?? null) !== until) setConnection(id, { limited_until: until }); };

interface Refusal { text: string; reason: Failure }
const BROKEN: Failure = 'unknown';
function refusalOf(c: Connection): Refusal | null {
  if (!c.ok) return { text: m().connectionFailed(c.name, c.detail), reason: isFailure(c.reason) ? c.reason : BROKEN };
  const until = limitedUntil(c);
  if (until) return { text: m().connectionLimited(c.name, until), reason: 'rate_limit' };
  const spent = connectionBudgetSpent(c);
  return spent ? { text: spent, reason: 'budget' } : null;
}
export function connectionBudgetSpent(c: Connection): string {
  const used = budgetUsed(c, Date.now());
  const unit = unitOf(c);
  return used && used.spent >= used.limit ? m().budgetSpent(c.name, inUnit(unit, used.spent), inUnit(unit, used.limit), unit) : '';
}

export class ConnectionRefused extends Error {
  constructor(message: string, readonly reason: Failure = BROKEN) { super(message); }
}
export class ConnectionLimited extends ConnectionRefused {}
export const ACCOUNT_FAILURES = new Set(['sign_in', 'rejected', 'billing']);
export function markFailed(id: string, said: string, reason: Failure): Connection | null {
  if (!ACCOUNT_FAILURES.has(reason)) return null;
  return setConnection(id, { ok: 0, checked: Date.now(), reason, detail: said.slice(0, DETAIL_CHARS) }) ?? null;
}

const usesClaudeLogin = (c: Connection) => c.runtime === 'claude-code' && c.auth === 'local';
async function signedInElsewhere(c: Connection): Promise<boolean> {
  if (!usesClaudeLogin(c) || (c.ok && !limitedUntil(c))) return false;
  const now = await claudeSignedIn(c.config_dir).then((signedIn) => signedIn.account, () => '');
  return now !== c.account;
}

type Placed = Pick<Agent, 'runtime' | 'connection_id' | 'model'>;
const works = (c: Connection): boolean => c.checked === null || !refusalOf(c);
function addedOrder(runtime: string, skip = ''): Connection[] {
  const all = listConnections().filter((c) => c.id !== skip);
  return [...all.filter((c) => serves(c, runtime)), ...all.filter((c) => !serves(c, runtime))];
}

export interface LeadPlaceShown { connection: Connection; model: string }
export function leadFollowed(): LeadPlaceShown | null {
  const lead = roleRun('lead');
  const connection = getConnection(lead.connectionId) ?? addedOrder(leadRuntime()).find(works);
  return connection && works(connection) ? { connection, model: lead.model } : null;
}
function followsLead(agent: Placed): LeadPlaceShown | null {
  if (getConnection(agent.connection_id) || agent.model) return null;
  const lead = leadFollowed();
  return lead && (!agent.runtime || serves(lead.connection, agent.runtime)) ? lead : null;
}

const leadModelOf = (lead: LeadPlaceShown): string => lead.model || modelIds(lead.connection.models)[0] || '';
export const shownLeadPlace = () => { const lead = leadFollowed(); return lead ? { connection_id: lead.connection.id, connection: lead.connection.name, runtimes: runtimesOf(lead.connection), model: leadModelOf(lead) } : null; };
export function agentModelSaid(agent: Placed): string {
  if (agent.model) return agent.model;
  const lead = followsLead(agent);
  return lead ? m().sameAsLead(leadModelOf(lead), lead.connection.name) : m().firstWorkingModel;
}

function poolOf(agent: Placed): Connection[] {
  const own = getConnection(agent.connection_id);
  if (own) return limitedUntil(own) ? [own, ...addedOrder(agent.runtime, own.id).filter((c) => c.provider === own.provider)] : [own];
  const lead = followsLead(agent);
  return lead ? [lead.connection, ...addedOrder(agent.runtime, lead.connection.id)] : addedOrder(agent.runtime);
}

export async function requireConnection(agent: Placed): Promise<Connection> {
  const pool = poolOf(agent);
  let refusal: Refusal = { text: m().noConnection, reason: BROKEN };
  for (const [at, candidate] of pool.entries()) {
    const c = candidate.checked === null || staleLimit(candidate) || await signedInElsewhere(candidate) ? await checkConnection(candidate.id) : candidate;
    const why = refusalOf(c);
    if (!why) return c;
    if (at === 0) refusal = why;
  }
  throw pool.some((c) => limitedUntil(c)) ? new ConnectionLimited(refusal.text, 'rate_limit') : new ConnectionRefused(refusal.text, refusal.reason);
}

export interface Place { connection: Connection; runtime: string; model: string }
export const TASK_RUNTIME_ORDER = (c: Connection): string[] => (directApiOf(c) ? [DUCKDOCK_RUNTIME, c.runtime] : [c.runtime, DUCKDOCK_RUNTIME]);
async function runtimeFor(c: Connection, wanted: string, order: (c: Connection) => string[]): Promise<string | null> {
  for (const runtime of new Set([wanted, ...order(c)])) if (serves(c, runtime) && await runtimeRuns(runtime)) return runtime;
  return null;
}
export async function engineFor(connectionId: string, wanted: string): Promise<string | null> {
  const connection = getConnection(connectionId);
  return connection ? runtimeFor(connection, wanted, TASK_RUNTIME_ORDER) : null;
}
const modelChosenFor = (agent: Placed, connection: Connection, runtime: string): boolean => runtime === agent.runtime || (!agent.runtime && !!agent.model && (!agent.connection_id || connection.id === agent.connection_id));

export async function expectedPlace(agent: Placed): Promise<Omit<Place, 'model'>> {
  const pool = poolOf(agent);
  const connection = pool.find((c) => c.ok && !limitedUntil(c)) ?? pool[0];
  if (!connection) throw new ConnectionRefused(m().noConnection);
  const runtime = await runtimeFor(connection, agent.runtime, TASK_RUNTIME_ORDER);
  if (!runtime) throw new ConnectionRefused(programMissing(connection.runtime), 'missing');
  return { connection, runtime };
}

export async function placeAgent(agent: Placed, order = TASK_RUNTIME_ORDER): Promise<Place> {
  const lead = followsLead(agent);
  const connection = await requireConnection(agent);
  const runtime = await runtimeFor(connection, agent.runtime, order);
  if (!runtime) throw new ConnectionRefused(programMissing(connection.runtime), 'missing');
  const chosen = lead?.connection.id === connection.id ? { ...agent, model: lead.model } : agent;
  if (modelChosenFor(chosen, connection, runtime)) return { connection, runtime, model: modelFor(connection, chosen.model) };
  const api = directApiOf(connection);
  return { connection, runtime, model: api && runtime === DUCKDOCK_RUNTIME ? await servedModel(connection, api) : modelIds(connection.models)[0] ?? '' };
}


export function limitLiftsAt(agent: Placed): number | null {
  const pool = poolOf(agent);
  const lifts = pool.flatMap((c) => limitedUntil(c) ?? []);
  if (!lifts.length) return null;
  return pool.some((c) => c.ok && !limitedUntil(c)) ? Date.now() : Math.min(...lifts);
}

export const accountsDir = join(DUCKDOCK_HOME, 'accounts');
export const publicConnections = () => listConnections().map(({ secret, config_dir, admin_secret, ...c }) => ({ ...c, limited_until: limitedUntil({ ...c, secret, config_dir, admin_secret }), own_account: !!config_dir, has_secret: !!secret, has_admin_secret: !!admin_secret, spend: connectionSpend({ ...c, secret, config_dir, admin_secret }), auth_modes: authModes(c.runtime), runtimes: runtimesOf({ ...c, secret, config_dir, admin_secret }) }));

export async function providerCatalog() {
  const signedIn = await accounts();
  return Promise.all(MODEL_PROVIDERS.map(async (p) => {
    const account = signedIn.find((a) => a.provider === p.signIn);
    return { ...p, account: account ?? null, env_key: envKey(p.runtime) && p.ways.includes('api_key') ? envKeyName(p.runtime) : '', found: p.onThisMachine && p.baseUrl ? await answers(p.baseUrl, LOCAL_PROBE_MS) : false };
  }));
}
