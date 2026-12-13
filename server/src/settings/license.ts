import { createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import { getSetting, setSetting } from '../db.js';
import { readJson } from '../platform/stored.js';

export const FEATURES = { teams: 'feat:teams' } as const;
export const QUOTAS = { people: 'quota:people' } as const;
export type Feature = (typeof FEATURES)[keyof typeof FEATURES];
export type Quota = (typeof QUOTAS)[keyof typeof QUOTAS];
export const UNLIMITED = -1;
export const FREE_PLAN = 'Community';
export const LICENSE_STATES = ['none', 'valid', 'expired', 'invalid'] as const;

const ISSUER_KEYS = ['MCowBQYDK2VwAyEAYwHn74MxMEwc08JPdbp3SRbMm2HzLgKJnjIeIUD0Y6w='];
const STORED = 'license_cert';
const GIVEN = 'DUCKDOCK_LICENSE_CERT';
const MAX_CERT_CHARS = 8192;

const KNOWN_FEATURES: readonly string[] = Object.values(FEATURES);
const isFeature = (name: string): name is Feature => KNOWN_FEATURES.includes(name);
const KNOWN_QUOTAS = Object.values(QUOTAS);
type Quotas = Partial<Record<Quota, number>>;
const knownQuotas = (given: Record<string, number>): Quotas => Object.fromEntries(KNOWN_QUOTAS.flatMap((name) => (given[name] === undefined ? [] : [[name, given[name]]])));

const entitlement = z.object({
  holder: z.string(),
  plan: z.string(),
  features: z.array(z.string()).transform((names) => names.filter(isFeature)),
  quotas: z.record(z.string(), z.number()).default({}).transform(knownQuotas),
  issued: z.number(),
  expires: z.number(),
});
export type Entitlement = z.infer<typeof entitlement>;
export interface License { state: (typeof LICENSE_STATES)[number]; plan: string; holder: string; features: Feature[]; quotas: Quotas; expires: number | null; given: boolean }

const signedBy = (body: Buffer, signature: Buffer) => ISSUER_KEYS.some((key) => {
  try { return verify(null, body, createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), signature); } catch { return false; }
});

export function readCert(text: string): Entitlement | null {
  const [body = '', signature = '', ...rest] = text.trim().split('.');
  if (!body || !signature || rest.length || text.length > MAX_CERT_CHARS) return null;
  const bytes = Buffer.from(body, 'base64url');
  if (!signedBy(bytes, Buffer.from(signature, 'base64url'))) return null;
  return readJson(bytes.toString('utf8'), entitlement.nullable(), null);
}

const FREE: License = { state: 'none', plan: FREE_PLAN, holder: '', features: [], quotas: {}, expires: null, given: false };
const certGiven = () => (process.env[GIVEN] ?? '').trim();

export function license(now = Date.now()): License {
  const given = certGiven();
  const text = given || (getSetting(STORED) ?? '');
  if (!text) return FREE;
  const read = readCert(text);
  if (!read) return { ...FREE, state: 'invalid', given: !!given };
  const kept = { plan: read.plan, holder: read.holder, expires: read.expires, given: !!given };
  if (read.expires <= now) return { ...FREE, ...kept, state: 'expired' };
  return { ...kept, state: 'valid', features: read.features, quotas: read.quotas };
}

export const licensed = (feature: Feature) => license().features.includes(feature);
export const quotaOf = (name: Quota) => license().quotas[name] ?? UNLIMITED;
export const withinQuota = (name: Quota, used: number) => { const limit = quotaOf(name); return limit === UNLIMITED || used <= limit; };
export const keepCert = (text: string) => setSetting(STORED, text.trim());
export const certFromEnv = () => !!certGiven();
