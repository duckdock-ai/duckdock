import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { filled, type ServiceGrant, type ServiceOauth, type ServiceValues } from './services.shared.js';

const FLOW_MS = 600_000;
const EXCHANGE_MS = 20_000;
const EARLY_MS = 60_000;
const MS_IN_SECOND = 1000;
const RANDOM_BYTES = 32;
const DETAIL_CHARS = 300;
const REFUSED_GRANTS = ['bad_refresh_token', 'invalid_grant', 'unauthorized_client'];
interface Flow { connection: string; verifier: string; redirect: string; started: number }
const flows = new Map<string, Flow>();
export const grant = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(), expires_in: z.coerce.number().positive().optional() });
const refusal = z.object({ error: z.string().optional(), error_description: z.string().optional() });
const random = () => randomBytes(RANDOM_BYTES).toString('base64url');

export class OauthRefused extends Error {}
export class GrantRevoked extends OauthRefused {}

export function authorizeUrl(connection: string, oauth: ServiceOauth, given: ServiceValues, origin: string): string {
  for (const [state, flow] of flows) if (Date.now() - flow.started > FLOW_MS) flows.delete(state);
  const state = random();
  const verifier = random();
  const redirect = `${new URL(origin).origin}/api/oauth/callback`;
  flows.set(state, { connection, verifier, redirect, started: Date.now() });
  const url = new URL(filled(oauth.authUrl, given));
  const asked = { ...oauth.ask, response_type: 'code', client_id: given.client_id ?? '', redirect_uri: redirect, scope: filled(oauth.scope, given), state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
  for (const [key, value] of Object.entries(asked)) url.searchParams.set(key, value);
  return url.toString();
}

export function takeFlow(state: string): Flow {
  const flow = flows.get(state);
  flows.delete(state);
  if (!flow || Date.now() - flow.started > FLOW_MS) throw new OauthRefused(m().oauthStale);
  return flow;
}

export const grantedValues = (given: ServiceValues, got: z.infer<typeof grant>): ServiceValues => ({ access_token: got.access_token, refresh_token: got.refresh_token ?? given.refresh_token ?? '', expires_at: got.expires_in ? String(Date.now() + got.expires_in * MS_IN_SECOND) : '' });

async function grantFrom(url: string, given: ServiceValues, asked: Record<string, string>): Promise<ServiceValues> {
  const secret = given.client_secret;
  const reply = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(EXCHANGE_MS), headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...asked, client_id: given.client_id ?? '', ...(secret ? { client_secret: secret } : {}) }),
  }).catch((e: unknown) => { throw new OauthRefused(e instanceof Error ? e.message : String(e)); });
  const text = await reply.text();
  const told: unknown = readJson(text, z.unknown(), null);
  const got = grant.safeParse(told);
  if (reply.ok && got.success) return grantedValues(given, got.data);
  const why = refusal.safeParse(told);
  const code = why.success ? why.data.error ?? '' : '';
  if (REFUSED_GRANTS.includes(code)) throw new GrantRevoked(m().reconnectRequired);
  throw new OauthRefused(m().oauthNoToken((why.success && why.data.error_description) || text.slice(0, DETAIL_CHARS)));
}

export const exchanged = (oauth: ServiceOauth, given: ServiceValues, code: string, flow: Flow): Promise<ServiceValues> =>
  grantFrom(filled(oauth.tokenUrl, given), given, { grant_type: 'authorization_code', code, redirect_uri: flow.redirect, code_verifier: flow.verifier });

export const isStale = (given: ServiceValues) => !!given.expires_at && Number(given.expires_at) - EARLY_MS < Date.now();
export const renewed = (granting: ServiceGrant, given: ServiceValues) => grantFrom(filled(granting.tokenUrl, given), given, { grant_type: 'refresh_token', refresh_token: given.refresh_token ?? '', ...(granting.redirect ? { redirect_uri: granting.redirect } : {}) });
