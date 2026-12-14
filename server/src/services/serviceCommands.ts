import { actionEffect, type ActionEffect } from './services.shared.js';
import { listPipelines } from '../db.js';
import { valueAt } from '../platform/heldValue.js';
import { shownNameKey } from '../platform/names.shared.js';
import { z } from 'zod';
import { open, seal } from '../agents/connections.js';
import { failureOf, type Failure } from '../agents/providers.shared.js';
import { createServiceConnection, deleteServiceConnection, getServiceConnection, setServiceConnection, type ServiceConnection } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { CONNECTION_OWNERS, SHARED_ONLY, changeable, findConnection, ownerFor, viewerOf, visibleConnections } from './connectionOwner.js';
import { HTTP } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { GrantRevoked, OauthRefused, authorizeUrl, exchanged, isStale, renewed, takeFlow } from './oauth.js';
import { listOf, products, serviceSpec, services, signInOf, surfaceOf } from './serviceRegistry.js';
import { GRANT_FIELDS, SERVICE_FIELDS, authorService, fieldsOf, filled, filledPath, grantOf, listAgreed, optionsFrom, type ServiceGrant, type ServiceSpec, type ServiceValues } from './services.shared.js';

const TEST_TIMEOUT_MS = 15_000;
const DETAIL_CHARS = 300;
const REJECTED: number[] = [HTTP.unauthorized, HTTP.forbidden];

const values = z.partialRecord(z.enum(SERVICE_FIELDS), z.string().trim());
const kept = z.partialRecord(z.enum([...SERVICE_FIELDS, ...GRANT_FIELDS]), z.string());
const stored = (c: ServiceConnection): ServiceValues => (c.fields ? readJson(open(c.fields), kept, {}) : {});
const keep = (id: string, given: ServiceValues) => setServiceConnection(id, { fields: seal(JSON.stringify(given)) });

const renewing = new Map<string, Promise<ServiceValues>>();
async function renew(id: string, granting: ServiceGrant, given: ServiceValues): Promise<ServiceValues> {
  try {
    const next = { ...given, ...(await renewed(granting, given)) };
    keep(id, next);
    return next;
  } catch (e) {
    if (e instanceof GrantRevoked) setServiceConnection(id, { checked: Date.now(), ok: 0, detail: e.message, reason: 'sign_in' });
    throw e;
  } finally { renewing.delete(id); }
}

function current(c: ServiceConnection, spec: ServiceSpec): Promise<ServiceValues> {
  const given = stored(c);
  const granting = grantOf(spec, given);
  if (!granting || !isStale(given) || !given.refresh_token) return Promise.resolve(given);
  const running = renewing.get(c.id) ?? renew(c.id, granting, given);
  renewing.set(c.id, running);
  return running;
}

function authHeaders(spec: ServiceSpec, given: ServiceValues): Record<string, string> {
  if (grantOf(spec, given)) return { authorization: `Bearer ${given.access_token ?? ''}` };
  if (spec.auth.kind === 'basic') return { authorization: `Basic ${Buffer.from(`${given[spec.auth.user] ?? ''}:${given[spec.auth.password] ?? ''}`).toString('base64')}` };
  if (spec.auth.kind === 'address') return {};
  return Object.fromEntries(Object.entries(spec.auth.headers).map(([name, value]) => [filled(name, given), filled(value, given)]));
}

async function tested(spec: ServiceSpec, given: ServiceValues): Promise<{ ok: boolean; detail: string; reason: Failure | ''; account?: string }> {
  if (grantOf(spec, given) && !given.access_token) return { ok: false, detail: m().oauthSignIn, reason: 'sign_in' };
  const url = filled(spec.test.url, given);
  if (!URL.canParse(url)) return { ok: false, detail: m().endpointAddressRequired, reason: 'unreachable' };
  const reply = await fetch(url, {
    method: spec.test.method, body: spec.test.body, signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    headers: { accept: 'application/json', 'user-agent': 'DuckDock', ...(spec.test.body ? { 'content-type': 'application/json' } : {}), ...authHeaders(spec, given) },
  }).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
  if (reply instanceof Error) return { ok: false, detail: m().nothingListens(new URL(url).origin), reason: reply.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  const whole = await reply.text().catch(() => '');
  const text = whole.slice(0, DETAIL_CHARS);
  if (REJECTED.includes(reply.status)) return { ok: false, detail: text, reason: 'rejected' };
  if (!reply.ok) return { ok: false, detail: `${reply.status} ${text}`, reason: failureOf(String(reply.status)) };
  const answer = readJson(whole, z.record(z.string(), z.unknown()), {});
  const said = spec.test.mustBeTrue ? answer[spec.test.mustBeTrue] : true;
  return said ? { ok: true, detail: '', reason: '', account: spec.test.account ? valueAt(answer, spec.test.account) : '' } : { ok: false, detail: text, reason: 'rejected' };
}

async function check(id: string) {
  const c = getServiceConnection(id);
  const spec = c && serviceSpec(c.service);
  if (!c || !spec) throw new CommandError('not_found', m().connectionNotFound);
  const outcome = await current(c, spec).then((given) => tested(spec, given), (e: unknown) => { if (e instanceof OauthRefused) return { ok: false, detail: e.message, reason: 'sign_in' as const }; throw e; });
  setServiceConnection(id, { checked: Date.now(), ok: outcome.ok ? 1 : 0, detail: outcome.detail, reason: outcome.reason, ...('account' in outcome && outcome.account !== undefined ? { account: outcome.account } : {}) });
  return outcome;
}

function shown(c: ServiceConnection) {
  const spec = serviceSpec(c.service);
  const has = stored(c);
  const open_values = Object.fromEntries((spec ? fieldsOf(spec, has) : []).filter((f) => !f.secret).map((f) => [f.key, has[f.key] ?? '']));
  return { id: c.id, service: c.service, name: c.name, values: open_values, oauth: !!spec && !!grantOf(spec, has), signed_in: !!has.access_token, checked: c.checked, ok: c.ok, detail: c.detail, reason: c.reason, account: c.account, shared: !c.person_id };
}
export const shownServiceConnections = (viewer: string) => visibleConnections(viewer).map(shown);
export const makeConnection = (service: string, name: string, values: ServiceValues, owner: string): string => createServiceConnection({ service, name, fields: seal(JSON.stringify(values)), person_id: owner });
export const checkService = (id: string) => check(id);
export const keepValues = (id: string, given: ServiceValues) => keep(id, given);
export const storedOf = (id: string): ServiceValues => { const c = getServiceConnection(id); return c ? stored(c) : {}; };
export function connectionValues(c: ServiceConnection): Promise<ServiceValues> {
  const spec = serviceSpec(c.service);
  return spec ? current(c, spec) : Promise.resolve({});
}

function whole(spec: ServiceSpec, given: ServiceValues, had: ServiceValues = {}): ServiceValues {
  const fields = fieldsOf(spec, given);
  const merged: ServiceValues = Object.fromEntries(fields.map((f) => [f.key, given[f.key] || had[f.key] || f.fallback || '']));
  const missing = fields.find((f) => !merged[f.key]);
  if (missing) throw new CommandError('invalid', m().serviceFieldRequired(missing.key));
  const sameApp = !!grantOf(spec, merged) && merged.client_id === had.client_id;
  return sameApp ? { ...merged, access_token: had.access_token, refresh_token: had.refresh_token, expires_at: had.expires_at } : merged;
}

export const serviceList = define({
  name: 'service.list',
  effect: 'read',
  description: 'The outside services DuckDock can connect (each with the fields it asks for) and the connections already made that you may use, the shared ones and your own, with their state: ok, failed with a reason, or not checked yet. Secrets are never answered.',
  input: z.object({}),
  run: (_, actor) => ({ services: services(), products: products(), connections: shownServiceConnections(viewerOf(actor)) }),
});

function abilitiesOf(service: string): Record<ActionEffect, string[]> {
  const actions = [serviceSpec(service), ...products().filter((product) => product.account === service)].flatMap((surface) => surface?.actions ?? []);
  const of = (effect: ActionEffect) => actions.filter((action) => actionEffect(action) === effect).map((action) => action.id);
  return { read: of('read'), write: of('write'), destructive: of('destructive') };
}
const usesOf = (c: { id: string; name: string }) => listPipelines().flatMap((pipeline) => pipeline.stages.filter((stage) => [c.id, c.name].includes(stage.settings?.connection ?? '')).map((stage) => `${pipeline.name} › ${stage.name}`));

export const serviceConnections = define({
  name: 'service.connections',
  effect: 'read',
  description: 'The outside services connected to DuckDock that you may use: the shared ones and the own ones of the person you work for. Each connection with its id, name, the service it is for, whether it is shared or that person\'s own, its state (ok, failed with a reason, or not checked), the account it is connected as, the actions it can do by level (read, write, destructive) and the pipeline steps that use it. Use a name from here in service_request. Connecting and disconnecting is for a person: suggest it, do not do it.',
  input: z.object({}),
  run: (_, actor) => shownServiceConnections(viewerOf(actor)).map((c) => ({ id: c.id, name: c.name, service: c.service, owner: c.shared ? 'shared' : 'own', state: c.ok ? 'ok' : c.checked ? 'failed' : 'not checked', reason: c.reason, account: c.account, can: abilitiesOf(c.service), used_in: usesOf(c) })),
});

export const serviceConnect = define({
  name: 'service.connect',
  lead: 'never',
  effect: 'write',
  description: 'Connect an outside service: its id from service.list, a name, and values for its fields. for: me makes the connection the person\'s own, seen only by them and used only for their work; shared makes it everyone\'s and needs a role that may manage DuckDock; without it, it is shared when the person may manage and their own otherwise. The connection is tested against the service at once and the outcome is stored.',
  input: z.object({ service: z.string(), name: z.string().trim().min(1), values, for: z.enum(CONNECTION_OWNERS).optional() }),
  run: async ({ service, name, values: given, for: whose }, actor) => {
    const owner = ownerFor(whose, actor);
    const spec = serviceSpec(service);
    if (!spec) throw new CommandError('invalid', m().serviceUnknown);
    const first = whole(spec, given);
    const id = createServiceConnection({ service, name, fields: seal(JSON.stringify(first)), person_id: owner });
    return { id, shared: !owner, ...(await check(id)) };
  },
});

export const serviceUpdate = define({
  name: 'service.update',
  lead: 'never',
  effect: 'write',
  description: 'Change a service connection by id: its name and field values (a blank secret keeps the stored one). It is tested again.',
  input: z.object({ id: z.string(), name: z.string().trim().min(1).optional(), values: values.default({}) }),
  run: async ({ id, name, values: given }, actor) => {
    const c = changeable(id, actor);
    const spec = serviceSpec(c.service);
    if (!spec) throw new CommandError('not_found', m().connectionNotFound);
    setServiceConnection(id, { ...(name ? { name } : {}), fields: seal(JSON.stringify(whole(spec, given, stored(c)))) });
    return check(id);
  },
});

export const serviceAuthorize = define({
  name: 'service.authorize',
  lead: 'never',
  effect: 'write',
  description: 'Start the sign-in of a service connection that uses OAuth: answers the address of the service page to open in a browser. origin is the address DuckDock is opened at; the service sends the person back to it.',
  input: z.object({ id: z.string(), origin: z.url() }),
  run: ({ id, origin }, actor) => {
    const c = changeable(id, actor);
    const spec = serviceSpec(c.service);
    const given = stored(c);
    const oauth = spec && given.client_id !== undefined ? signInOf(spec) : undefined;
    if (!oauth) throw new CommandError('not_found', m().connectionNotFound);
    return { url: authorizeUrl(c.id, oauth, given, origin) };
  },
});

export const serviceAuthorized = define({
  name: 'service.authorized',
  lead: 'never',
  effect: 'write',
  description: 'Finish the OAuth sign-in of a service connection with the code and state the service sent back. Called by the callback page, not by hand.',
  input: z.object({ code: z.string().min(1), state: z.string().min(1) }),
  run: async ({ code, state }, actor) => {
    try {
      const flow = takeFlow(state);
      const c = changeable(flow.connection, actor);
      const spec = serviceSpec(c.service);
      const given = stored(c);
      if (!spec?.oauth || given.client_id === undefined) throw new OauthRefused(m().connectionNotFound);
      keep(c.id, { ...given, ...(await exchanged(spec.oauth, given, code, flow)) });
      return { name: c.name, ...(await check(c.id)) };
    } catch (e) { if (e instanceof OauthRefused) throw new CommandError('invalid', e.message); throw e; }
  },
});

export const serviceCheck = define({
  name: 'service.check',
  effect: 'write',
  description: 'Test a service connection against the service now and store the outcome.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { changeable(id, actor); return check(id); },
});

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type Method = (typeof METHODS)[number];
const REQUEST_TIMEOUT_MS = 30_000;
const REPLY_CHARS = 20_000;
const REFUSAL_SHOWN = 300;
const HIDDEN = '***';
const SHORTEST_SECRET = 6;

function baseOf(spec: ServiceSpec, given: ServiceValues): string {
  const base = spec.base ? filled(spec.base, given) : new URL(filled(spec.test.url, given)).origin;
  return base.replace(/\/+$/, '');
}
const unsecret = (text: string, spec: ServiceSpec, given: ServiceValues) =>
  spec.fields.filter((f) => f.secret).map((f) => given[f.key] ?? '').filter((v) => v.length >= SHORTEST_SECRET).reduce((out, secret) => out.split(secret).join(HIDDEN), text);

export const requestShape = { connection: z.string().trim().min(1), method: z.enum(METHODS).default('GET'), path: z.string().trim().startsWith('/'), body: z.string().optional() };

export const serviceRequest = define({
  name: 'service.request',
  effect: 'write',
  description: 'Send one HTTP request to a connected outside service. DuckDock signs it with the stored key, so the key is never needed and never shown. Give the connection by its name or id from service.list, the method, a path on that service starting with "/" (for example /repos/owner/name/issues), and a JSON body when the method takes one. The request can only go to the address of the connected service. Answers the status and the reply text.',
  input: z.object(requestShape),
  run: (asked, actor) => signedRequest({ ...asked, viewer: viewerOf(actor) }),
});

export const connectionService = (connection: string, viewer: string): string | undefined => authorService(connection) ?? findConnection(connection, viewer)?.service;
export interface StepConnection { ref: string; name: string; viewer: string }
export function stepConnection(settings: Record<string, string> | undefined, author: string): StepConnection {
  const asked = settings?.connection?.trim() ?? '';
  const viewer = authorService(asked) === undefined ? SHARED_ONLY : author;
  const found = asked ? findConnection(asked, viewer) : undefined;
  return { ref: found?.id ?? asked, name: found?.name || settings?.[shownNameKey('connection')] || asked, viewer };
}

const REPLY_HEADERS = ['location', 'etag', 'last-modified', 'retry-after', 'x-poll-interval', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'ratelimit-remaining', 'ratelimit-reset', 'ratelimit-resettime'] as const;
export type ReplyHeader = (typeof REPLY_HEADERS)[number];
export type ReplyHeaders = Partial<Record<ReplyHeader, string>>;
const REDIRECTS = { from: 300, to: 399 } as const;
const isRedirect = (status: number): boolean => status >= REDIRECTS.from && status <= REDIRECTS.to && status !== HTTP.notModified;
const headersOf = (reply: Response): ReplyHeaders => Object.fromEntries(REPLY_HEADERS.flatMap((name) => { const value = reply.headers.get(name); return value === null ? [] : [[name, value]]; }));

interface Asked { connection: string; viewer: string; method: Method; path: string; body?: string; product?: string | undefined; headers?: Record<string, string>; keepRedirect?: boolean }
export interface SignedReply { status: number; ok: boolean; text: string; headers: ReplyHeaders }
export async function signedReply({ connection, viewer, method, path, body, product, headers, keepRedirect }: Asked): Promise<SignedReply> {
    const c = findConnection(connection, viewer);
    const spec = c && serviceSpec(c.service);
    if (!c || !spec) throw new CommandError('not_found', m().connectionNotFound);
    const given = await current(c, spec).catch((e: unknown) => { throw new CommandError('invalid', e instanceof Error ? e.message : String(e)); });
    const part = product ? surfaceOf(c.service, product) : undefined;
    if (product && !part?.base) throw new CommandError('not_found', m().serviceProductUnknown);
    const base = part?.base ? part.base.replace(/\/+$/, '') : baseOf(spec, given);
    const url = new URL(`${base}${path}`);
    if (url.origin !== new URL(base).origin) throw new CommandError('invalid', m().serviceOtherAddress);
    const reply = await fetch(url, {
      method, body: method === 'GET' ? undefined : body, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: 'manual',
      headers: { accept: 'application/json', 'user-agent': 'DuckDock', ...(body ? { 'content-type': 'application/json' } : {}), ...headers, ...authHeaders(spec, given) },
    }).catch((e: unknown) => { throw new CommandError('invalid', m().serviceNoReply(c.name, e instanceof Error ? e.message : String(e))); });
    if (isRedirect(reply.status) && keepRedirect) return { status: reply.status, ok: false, text: '', headers: headersOf(reply) };
    if (isRedirect(reply.status)) throw new CommandError('invalid', m().serviceNoReply(c.name, m().serviceRedirected(reply.status)));
    return { status: reply.status, ok: reply.ok, text: unsecret(await reply.text(), spec, given), headers: headersOf(reply) };
}

export async function signedRequest(asked: Asked) {
  const { status, ok, text } = await signedReply(asked);
  return { status, ok, body: text.slice(0, REPLY_CHARS), cut: text.length > REPLY_CHARS };
}

export const serviceOptions = define({
  name: 'service.options',
  effect: 'read',
  description: 'List what a connected service offers for one field of a ready action: repositories, workflows, branches, channels. Give the connection, the id of the list from the action field, and the values of the fields the list depends on.',
  input: z.object({ connection: z.string().trim().min(1), product: z.string().optional(), list: z.string(), values: z.record(z.string(), z.string()).default({}) }),
  run: async ({ connection, product, list: asked, values: given }, actor) => {
    const viewer = viewerOf(actor);
    const list = listOf(connectionService(connection, viewer), { product, id: asked });
    if (!list) throw new CommandError('not_found', m().serviceListUnknown);
    const lacking = (list.needs ?? []).find((id) => !given[id]?.trim());
    if (lacking) return { options: [], needs: lacking };
    const reply = await signedReply({ connection, viewer, product, method: 'GET', path: filledPath(list.path, given, list.whole) });
    const answer: unknown = readJson(reply.text, z.unknown(), null);
    if (!reply.ok || !listAgreed(list, answer)) throw new CommandError('invalid', m().serviceListRefused(reply.status, reply.text.slice(0, REFUSAL_SHOWN)));
    const options = optionsFrom(list, answer);
    return { options, needs: '' };
  },
});

export const serviceDelete = define({
  name: 'service.delete',
  lead: 'never',
  effect: 'destructive',
  description: 'Delete a service connection with its secrets.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { changeable(id, actor); deleteServiceConnection(id); return { ok: true }; },
});
