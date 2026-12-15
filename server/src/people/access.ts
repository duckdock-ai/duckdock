import { licenseActivate, licenseRemove, licenseShow } from '../settings/licenseCommands.js';
import type { Hono, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { CommandError, allows, mayManage, run, type Effect } from '../platform/command.js';
import { HTTP, OPERATOR_MCP_PATH, body, command, connectWith, refusal, type Ctx, type Env } from '../platform/http.js';
import { languageOfLocale, m, messagesIn } from '../platform/i18n.js';
import { KEY_FILE, SESSION_SECONDS, browserIdOf, browserKeyFor, peopleBrowsers, forgetBrowser, hasAccessKey, identify, openLink, joinByInvite, localKey, mode, ownerInvite, ACTIVITY, peopleAccessKey, peopleApprove, peopleInvite, peopleInviteRevoke, peopleList, peopleMode, peopleRemove, peopleRename, peopleRoles, peopleSignOutEverywhere, peopleUpdate, setActivity, setWhereabouts, signOut, waits } from './people.ee.js';
const MAX_WHERE_CHARS = 64;
const MAX_SECRET_CHARS = 256;
const JOIN_PATH = '/join/';
import { z } from 'zod';
import { openSignedIn } from './openBrowser.js';
import { openCommand } from './openCommand.js';
import { apiTokenCreate, apiTokenList, apiTokenRevoke } from './apiTokens.js';
import { LOCAL_HEADER, OPEN_LINK_PATH } from '../platform/request.shared.js';

const SESSION_COOKIE = 'duckdock_session';
const LOCAL_COOKIE = 'duckdock_local';
const LOCAL_SIGN_IN = '/api/session/local';
const OPEN_BROWSER = '/api/session/open-browser';
const OPEN = ['/api/session', LOCAL_SIGN_IN, OPEN_BROWSER, '/api/join', '/api/logout'];
const MACHINE_AREAS = ['fs', 'machine', 'auth', 'operator-access', 'logs', 'commands'];
const SETUP_AREAS = ['agents', 'connections', 'settings', 'config', 'backup', 'tool-servers', 'templates', 'pipelines', 'people'];
const PROJECTS = 'projects';
const OWN_AREA = 'me';
const READS = ['GET', 'HEAD', 'OPTIONS'];

export function needs(method: string, path: string): Effect | 'manage' {
  const [, , area = '', , sub] = path.split('/');
  if (MACHINE_AREAS.includes(area)) return 'manage';
  if (READS.includes(method) || area === OWN_AREA) return 'read';
  if (SETUP_AREAS.includes(area) || (area === PROJECTS && !sub)) return 'manage';
  return method === 'DELETE' ? 'destructive' : 'write';
}

const signedOutWords = (c: Ctx) => { const asked = c.req.header('accept-language'); return asked ? messagesIn(languageOfLocale(asked)) : m(); };
const who = (c: Ctx) => identify({ localKey: c.req.header(LOCAL_HEADER), browserKey: getCookie(c, LOCAL_COOKIE), session: getCookie(c, SESSION_COOKIE) });

export const gate: MiddlewareHandler<Env> = async (c, next) => {
  const actor = who(c);
  if (OPEN.includes(c.req.path)) return next();
  if (!actor) return c.json({ error: mode() === 'local' ? signedOutWords(c).needLocalKey : signedOutWords(c).needSignIn }, HTTP.unauthorized);
  const need = needs(c.req.method, c.req.path);
  if (need === 'manage' ? !mayManage(actor) : !allows(actor, need)) return c.json({ error: m().roleForbids }, HTTP.forbidden);
  c.set('actor', actor);
  return next();
};

const behindHttps = (c: Ctx) => c.req.header('x-forwarded-proto') === 'https';
function keep(c: Ctx, session: string) {
  setCookie(c, SESSION_COOKIE, session, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_SECONDS, secure: behindHttps(c) });
}

const LocalSignIn = z.object({ code: z.string().max(MAX_SECRET_CHARS).optional(), key: z.string().max(MAX_SECRET_CHARS).optional() });
function signInBrowser(c: Ctx, given: unknown) {
  const parsed = LocalSignIn.safeParse(given);
  const key = parsed.success ? browserKeyFor(parsed.data) : null;
  if (!key) return c.json({ error: parsed.success && parsed.data.key ? signedOutWords(c).notMachineKey : signedOutWords(c).needLocalKey }, HTTP.unauthorized);
  setCookie(c, LOCAL_COOKIE, key, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: SESSION_SECONDS, secure: behindHttps(c) });
  return c.json({ ok: true });
}

function openBrowserRoute(app: Hono<Env>) {
  app.post(OPEN_BROWSER, (c) => {
    if (mode() !== 'local') return c.json({ error: signedOutWords(c).openBrowserLocalOnly }, HTTP.conflict);
    try { return c.json(openSignedIn(new URL(c.req.url).origin, openLink)); } catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
}

function ownAccess(c: Ctx, key: string, issued: boolean) {
  const url = `${new URL(c.req.url).origin}${OPERATOR_MCP_PATH}`;
  return c.json({ key, command: key ? connectWith(url, key) : '', issued });
}

export function peopleRoutes(app: Hono<Env>) {
  app.get('/api/session', (c) => {
    const actor = who(c);
    const person = actor?.kind === 'operator' ? actor.person ?? null : null;
    return c.json({ mode: mode(), signed_in: actor !== null, waiting: actor === null && waits(getCookie(c, SESSION_COOKIE)), person, manage: actor !== null && mayManage(actor),
      ...(mode() === 'local' && !actor ? { open: { command: openCommand(), key_file: KEY_FILE } } : {}) });
  });
  openBrowserRoute(app);
  app.get('/api/people/browsers', (c) => {
    try { return c.json({ key_file: KEY_FILE, browsers: run(peopleBrowsers, {}, c.get('actor')).map((b) => ({ ...b, current: b.id === browserIdOf(getCookie(c, LOCAL_COOKIE)) })) }); }
    catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
  app.post(LOCAL_SIGN_IN, async (c) => signInBrowser(c, await c.req.json().catch(() => ({}))));
  app.post('/api/join', async (c) => {
    try { const { person, session } = joinByInvite(await c.req.json()); keep(c, session); return c.json({ id: person.id, name: person.name }); }
    catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
  app.post('/api/logout', (c) => {
    signOut(getCookie(c, SESSION_COOKIE));
    forgetBrowser(getCookie(c, LOCAL_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    deleteCookie(c, LOCAL_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.patch('/api/me', async (c) => command(c, peopleRename, await c.req.json()));
  app.post('/api/me/sign-out-everywhere', (c) => {
    try { keep(c, run(peopleSignOutEverywhere, {}, c.get('actor')).session); return c.json({ ok: true }); }
    catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
  app.get('/api/me/api-tokens', (c) => command(c, apiTokenList, {}));
  app.post('/api/me/api-tokens', async (c) => command(c, apiTokenCreate, await c.req.json()));
  app.delete('/api/me/api-tokens/:id', (c) => command(c, apiTokenRevoke, { id: c.req.param('id') }));
  app.get('/api/me/access-key', (c) => ownAccess(c, '', hasAccessKey(c.get('actor'))));
  app.post('/api/me/access-key', (c) => {
    try { return ownAccess(c, run(peopleAccessKey, {}, c.get('actor')).key, true); } catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
  app.post('/api/me/presence', async (c) => {
    const given = z.object({ state: z.enum(ACTIVITY).optional(), where: z.object({ project_id: z.string().max(MAX_WHERE_CHARS), view: z.string().max(MAX_WHERE_CHARS), task: z.string().max(MAX_WHERE_CHARS).nullable() }).optional() }).safeParse(await c.req.json());
    const actor = c.get('actor');
    if (given.success && actor.kind === 'operator' && actor.person) {
      if (given.data.state) setActivity(actor.person.id, given.data.state);
      if (given.data.where) setWhereabouts(actor.person.id, given.data.where);
    }
    return c.json({ ok: true });
  });
  app.get('/api/people', (c) => command(c, peopleList, {}));
  app.get('/api/license', (c) => command(c, licenseShow, {}));
  app.post('/api/license', async (c) => command(c, licenseActivate, await c.req.json()));
  app.delete('/api/license', (c) => command(c, licenseRemove, {}));
  app.post('/api/people/invites', async (c) => command(c, peopleInvite, await c.req.json()));
  app.delete('/api/people/invites/:id', (c) => command(c, peopleInviteRevoke, { id: c.req.param('id') }));
  app.post('/api/people/:id/approve', (c) => command(c, peopleApprove, { id: c.req.param('id') }));
  app.put('/api/people/roles', async (c) => command(c, peopleRoles, await c.req.json()));
  app.post('/api/people/mode', async (c) => {
    try {
      const out = run(peopleMode, await c.req.json(), c.get('actor'));
      if (out.session) keep(c, out.session);
      return c.json({ mode: out.mode });
    } catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
  });
  app.post('/api/people/owner-link', (c) => {
    if (c.req.header(LOCAL_HEADER) !== localKey()) return c.json({ error: m().needManage }, HTTP.forbidden);
    const invite = ownerInvite();
    return c.json({ path: invite ? `${JOIN_PATH}${invite}` : `${OPEN_LINK_PATH}${openLink()}` });
  });
  app.patch('/api/people/:id', async (c) => command(c, peopleUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.delete('/api/people/:id', (c) => command(c, peopleRemove, { id: c.req.param('id') }));
}
