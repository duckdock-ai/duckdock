import OpenAI from 'openai';
import type { Connection } from '../db.js';
import { open } from './connections.js';
import { readsOrganizationCosts } from './providers.shared.js';
import type { OrganizationCosts } from '../shapes/budget.shared.js';

const SECOND_MS = 1000;
const BUCKETS_PER_PAGE = 31;
const MAX_PAGES = 12;
const USD = 'usd';
const NOTHING: OrganizationCosts = { failed: false, detail: '', total: null, since: null };

const monthStartUtc = (now: number): number => { const at = new Date(now); return Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1); };
const localMonthStart = (now: number): number => { const at = new Date(now); return new Date(at.getFullYear(), at.getMonth(), 1).getTime(); };

async function summed(client: OpenAI, start: number): Promise<number> {
  let total = 0;
  let page: string | undefined;
  for (let read = 0; read < MAX_PAGES; read += 1) {
    const answer = await client.admin.organization.usage.costs({ start_time: Math.floor(start / SECOND_MS), bucket_width: '1d', limit: BUCKETS_PER_PAGE, ...(page ? { page } : {}) });
    for (const bucket of answer.data) for (const one of bucket.results) if (one.object === 'organization.costs.result' && one.amount?.currency === USD) total += one.amount.value ?? 0;
    if (!answer.has_more || !answer.next_page) return total;
    page = answer.next_page;
  }
  return total;
}

export async function organizationCosts(c: Pick<Connection, 'provider' | 'auth' | 'admin_secret'>, now = Date.now()): Promise<OrganizationCosts> {
  if (!readsOrganizationCosts(c) || !c.admin_secret) return NOTHING;
  const client = new OpenAI({ apiKey: null, adminAPIKey: open(c.admin_secret), maxRetries: 0 });
  return summed(client, monthStartUtc(now))
    .then((total): OrganizationCosts => ({ failed: false, detail: '', total, since: localMonthStart(now) }))
    .catch((e: unknown): OrganizationCosts => ({ failed: true, detail: e instanceof Error ? e.message : String(e), total: null, since: null }));
}
