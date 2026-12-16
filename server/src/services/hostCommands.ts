import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getServiceConnection } from '../db.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { CONNECTION_OWNERS, changeable, ownerFor, viewerOf, type ConnectionOwner } from './connectionOwner.js';
import { builtInApp, HOST_SERVICES, installUrl, type HostService } from './hostApps.js';
import { grant, grantedValues } from './oauth.js';
import { serviceSpec } from './serviceRegistry.js';
import { checkService, keepValues, makeConnection } from './serviceCommands.js';
import { filled, type ServiceDevice, type ServiceValues } from './services.shared.js';

const CLI_MS = 10_000;
const DEVICE_MS = 15_000;
const SLOW_DOWN_S = 5;
const MS_IN_SECOND = 1000;
const FLOW_ID_BYTES = 12;
const DETAIL_CHARS = 300;
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const TOKEN_PAGES: Record<HostService, (site: string) => string> = {
  github: (site) => `${site}/settings/personal-access-tokens/new`,
  gitlab: (site) => `${site}/-/user_settings/personal_access_tokens?name=DuckDock&scopes=api,read_repository,write_repository`,
};
const CLIS: Record<HostService, { command: string; login: (host: string) => string[]; token: (host: string) => string[] }> = {
  github: { command: 'gh', login: (host) => ['api', 'user', '--hostname', host, '--jq', '.login'], token: (host) => ['auth', 'token', '--hostname', host] },
  gitlab: { command: 'glab', login: (host) => ['api', 'user', '--hostname', host], token: (host) => ['config', 'get', 'token', '--host', host] },
};

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
const run = (cmd: string, args: string[]) => new Promise<string>((ok, bad) => execFile(cmd, args, { timeout: CLI_MS, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (err, out) => (err ? bad(err) : ok(out.trim()))));
const hostOf = (site: string) => (URL.canParse(site) ? new URL(site).host : '');
const service = z.enum(HOST_SERVICES);
const siteOf = (host: HostService, site: string | undefined) => (site?.trim() || builtInApp(host).site).replace(/\/+$/, '');
const located = z.object({ service, site: z.string().optional() });
const whose = z.enum(CONNECTION_OWNERS).optional();
const labelOf = (host: HostService) => serviceSpec(host)?.name ?? host;
const nameFor = (host: HostService, site: string) => (site === builtInApp(host).site ? labelOf(host) : `${labelOf(host)} · ${hostOf(site)}`);

export function appReady(host: HostService, site: string): { ready: boolean; reason: string } {
  const app = builtInApp(host);
  if (site !== app.site) return { ready: true, reason: '' };
  const ready = !!app.clientId && (host !== 'github' || !!app.slug);
  return { ready, reason: ready ? '' : m().hostAppMissing(labelOf(host)) };
}

function clientFor(host: HostService, site: string, given: string | undefined): string {
  const app = builtInApp(host);
  const own = given?.trim();
  if (site !== app.site) {
    if (!own) throw new CommandError('invalid', m().hostAppForSite);
    return own;
  }
  if (!app.clientId) throw new CommandError('invalid', m().hostAppMissing(labelOf(host)));
  return app.clientId;
}

function deviceOf(host: HostService): ServiceDevice {
  const device = serviceSpec(host)?.device;
  if (!device) throw new CommandError('not_found', m().serviceUnknown);
  return device;
}

export async function cliLogin(host: HostService, site: string): Promise<string> {
  const cli = CLIS[host];
  const said = await run(cli.command, cli.login(hostOf(site))).catch(() => '');
  if (host === 'gitlab') return String(readJson(said, z.object({ username: z.string() }), { username: '' }).username);
  return said;
}

export const hostOptions = define({
  name: 'host.options',
  effect: 'read',
  description: 'The ways to give DuckDock access to a code host (github or gitlab, with site for a self-hosted GitLab): DuckDock\'s own app, where the person grants access on the host\'s own page and confirms with a short code (ready, or why not; for GitHub also the page that installs the app on chosen repositories), the sign-in of the host\'s command line tool already on this machine (with its login; only for someone whose role may manage DuckDock, since it is the machine\'s sign-in), the page that creates a token, and whether the person may make a connection shared by everyone. Nothing changes.',
  input: located,
  run: async ({ service: host, site }, actor) => {
    const at = siteOf(host, site);
    const manages = mayManage(actor);
    const login = manages ? await cliLogin(host, at) : '';
    return {
      site: at, own_site: at !== builtInApp(host).site,
      app: appReady(host, at),
      install_page: installUrl(host),
      may_share: manages,
      cli: login ? { tool: CLIS[host].command, login } : null,
      token_page: TOKEN_PAGES[host](at),
    };
  },
});

export const hostCliConnect = define({
  name: 'host.cli_connect',
  lead: 'never',
  effect: 'write',
  description: 'Connect a code host with the sign-in its command line tool (gh for GitHub, glab for GitLab) already has on this machine; only for someone whose role may manage DuckDock, since it is the machine\'s sign-in. for: me makes the connection the person\'s own, shared (the default) makes it everyone\'s. The token is copied into the connection, stored encrypted like every other key, so the connection keeps working when the tool signs out; connect again after signing the tool in with another account.',
  input: located.extend({ for: whose }),
  run: async ({ service: host, site, for: owned }, actor) => {
    manage(actor);
    const owner = ownerFor(owned, actor);
    const at = siteOf(host, site);
    const cli = CLIS[host];
    const token = await run(cli.command, cli.token(hostOf(at))).catch(() => '');
    if (!token) throw new CommandError('invalid', m().cliMissing(cli.command));
    const id = makeConnection(host, `${nameFor(host, at)} · ${cli.command}`, host === 'gitlab' ? { site: at, token } : { token }, owner);
    return { id, ...(await checkService(id)) };
  },
});

interface Device { host: HostService; site: string; clientId: string; code: string; tokenUrl: string; interval: number; until: number; connection: string | undefined; owner: string; by: string }
const devices = new Map<string, Device>();
const USER_CODE = /^[A-Za-z0-9-]{4,20}$/;
const deviceStart = z.object({ device_code: z.string().min(1), user_code: z.string().regex(USER_CODE), verification_uri: z.url(), verification_uri_complete: z.url().optional(), expires_in: z.coerce.number().positive(), interval: z.coerce.number().positive().default(SLOW_DOWN_S) });
const deviceRefusal = z.object({ error: z.string().optional(), error_description: z.string().optional(), interval: z.coerce.number().positive().optional() });
const sameHost = (a: string, b: string) => URL.canParse(a) && URL.canParse(b) && new URL(a).host === new URL(b).host;

async function posted(url: string, form: Record<string, string>) {
  const reply = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(DEVICE_MS), headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) })
    .catch((e: unknown) => { throw new CommandError('invalid', m().deviceRefused(e instanceof Error ? e.message : String(e))); });
  const text = await reply.text();
  return { ok: reply.ok, text, told: readJson(text, z.unknown(), null) };
}

function refusalText(host: HostService, error: string, detail: string): string {
  switch (error) {
    case 'expired_token': return m().deviceExpired;
    case 'access_denied': return m().deviceDenied(labelOf(host));
    case 'device_flow_disabled': return m().deviceFlowDisabled(labelOf(host));
    case 'incorrect_client_credentials':
    case 'invalid_client': return m().deviceClientUnknown(labelOf(host));
    case 'unverified_user_email': return m().deviceUnverifiedEmail(labelOf(host));
    default: return m().deviceRefused(detail);
  }
}

function ownedBy(host: HostService, connection: string | undefined, owned: ConnectionOwner | undefined, actor: Actor): { connection: string | undefined; owner: string } {
  if (!connection) return { connection: undefined, owner: ownerFor(owned, actor) };
  const found = changeable(connection, actor);
  if (found.service !== host) throw new CommandError('not_found', m().connectionNotFound);
  return { connection, owner: found.person_id };
}

function heldFlow(flow: string, actor: Actor): Device {
  const device = devices.get(flow);
  if (!device || device.by !== viewerOf(actor)) throw new CommandError('not_found', m().deviceGone);
  return device;
}

export const hostDeviceStart = define({
  name: 'host.device_start',
  lead: 'never',
  effect: 'write',
  description: 'Start giving DuckDock access to a code host with DuckDock\'s own app: answers a short code and the host\'s page where the person enters it, on this or any other device. Then call host.device_poll with the flow id every interval seconds until it is done. for: me makes the connection the person\'s own, seen only by them and used for their tasks; shared makes it everyone\'s and needs a role that may manage DuckDock; without it, it is shared when the person may manage and their own otherwise. client_id is only for a self-hosted GitLab with its own instance application; connection reconnects an existing connection, which keeps its owner, instead of making a new one.',
  input: z.object({ service, site: z.string().optional(), client_id: z.string().optional(), connection: z.string().optional(), for: whose }),
  run: async ({ service: host, site, client_id, connection, for: owned }, actor) => {
    const target = ownedBy(host, connection, owned, actor);
    const at = siteOf(host, site);
    const clientId = clientFor(host, at, client_id);
    const device = deviceOf(host);
    const values = { site: at, client_id: clientId };
    const reply = await posted(filled(device.codeUrl, values), { client_id: clientId, ...(device.scope ? { scope: device.scope } : {}) });
    const got = deviceStart.safeParse(reply.told);
    if (!reply.ok || !got.success || !sameHost(got.data.verification_uri, filled(device.page, values))) {
      const why = deviceRefusal.safeParse(reply.told);
      throw new CommandError('invalid', refusalText(host, why.success ? why.data.error ?? '' : '', (why.success && why.data.error_description) || reply.text.slice(0, DETAIL_CHARS)));
    }
    const flow = randomBytes(FLOW_ID_BYTES).toString('base64url');
    devices.set(flow, { host, site: at, clientId, code: got.data.device_code, tokenUrl: filled(device.tokenUrl, values), interval: got.data.interval, until: Date.now() + got.data.expires_in * MS_IN_SECOND, ...target, by: viewerOf(actor) });
    return { flow, user_code: got.data.user_code, verification_uri: got.data.verification_uri, verification_uri_complete: got.data.verification_uri_complete ?? '', interval: got.data.interval, expires_in: got.data.expires_in };
  },
});

function granted(device: Device, values: ServiceValues): string {
  const kept: ServiceValues = { ...(device.host === 'gitlab' ? { site: device.site } : {}), client_id: device.clientId, ...values };
  if (device.connection && getServiceConnection(device.connection)) { keepValues(device.connection, kept); return device.connection; }
  return makeConnection(device.host, nameFor(device.host, device.site), kept, device.owner);
}

export const hostDevicePoll = define({
  name: 'host.device_poll',
  lead: 'never',
  effect: 'write',
  description: 'Ask once whether the person has entered the code of a host.device_start flow. Answers pending (ask again after interval seconds), or done with the connection, or refuses when the code expired, access was declined or the host refused the app.',
  input: z.object({ flow: z.string() }),
  run: async ({ flow }, actor) => {
    const device = heldFlow(flow, actor);
    if (Date.now() > device.until) { devices.delete(flow); throw new CommandError('invalid', m().deviceExpired); }
    const reply = await posted(device.tokenUrl, { grant_type: DEVICE_GRANT, device_code: device.code, client_id: device.clientId });
    const got = grant.safeParse(reply.told);
    if (got.success) {
      devices.delete(flow);
      const id = granted(device, grantedValues({}, got.data));
      return { state: 'done' as const, id, ...(await checkService(id)) };
    }
    const why = deviceRefusal.safeParse(reply.told);
    const error = why.success ? why.data.error ?? '' : '';
    if (error === 'authorization_pending') return { state: 'pending' as const, interval: device.interval };
    if (error === 'slow_down') { device.interval = why.success && why.data.interval ? why.data.interval : device.interval + SLOW_DOWN_S; return { state: 'pending' as const, interval: device.interval }; }
    devices.delete(flow);
    throw new CommandError('invalid', refusalText(device.host, error, (why.success && why.data.error_description) || reply.text.slice(0, DETAIL_CHARS)));
  },
});

export const hostDeviceCancel = define({
  name: 'host.device_cancel',
  lead: 'never',
  effect: 'write',
  description: 'Stop waiting for the code of a host.device_start flow.',
  input: z.object({ flow: z.string() }),
  run: ({ flow }, actor) => { heldFlow(flow, actor); devices.delete(flow); return { ok: true }; },
});
