import { hostEnv } from './adapters/hostEnv.js';
import { z } from 'zod';
import { getConnection, type Connection } from '../db.js';
import { m } from '../platform/i18n.js';
import { withIdleSession } from './adapters/idleSession.js';
import { connectionEnv, markLimited } from './connections.js';
import { cache } from '../platform/cache.js';
import { MODEL_WINDOWS, NAMED_MODEL_WINDOW, WHOLE_WINDOWS, type PlanUsage, type UsageWindow } from './providers.shared.js';

const USAGE_FRESH_MS = 300_000;
const MAX_CONNECTIONS = 50;
const USAGE_TIMEOUT_MS = 30_000;
const reported = z.object({ rate_limits: z.record(z.string(), z.unknown()).nullable() });
const reading = z.object({ utilization: z.number(), resets_at: z.string().nullable() });
const byModel = z.array(reading.extend({ display_name: z.string() }).nullable().catch(null));
const usages = cache<PlanUsage>({ name: 'agents.plan-usage', ttlMs: USAGE_FRESH_MS, maxEntries: MAX_CONNECTIONS, dropOn: (drop) => ({ state: (event) => { if (event.area === 'connections') drop(); }, auth: () => drop() }) });

const ahead = (iso: string | null): number | null => { const at = iso ? Date.parse(iso) : NaN; return at > Date.now() ? at : null; };
const hasPlan = (c: Connection) => c.runtime === 'claude-code' && (c.auth === 'local' || c.auth === 'token');

async function read(c: Connection): Promise<PlanUsage> {
  const env = { ...hostEnv(), ...connectionEnv(c) };
  const raw = await withIdleSession({ env }, USAGE_TIMEOUT_MS, (session) => session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }));
  const limits = reported.parse(raw).rate_limits ?? {};
  const fixed = (labels: readonly (typeof WHOLE_WINDOWS | typeof MODEL_WINDOWS)[number][]) => labels.flatMap((label): UsageWindow[] => {
    const one = reading.safeParse(limits[label]);
    return one.success ? [{ label, used: one.data.utilization, resets: ahead(one.data.resets_at) }] : [];
  });
  const named = byModel.safeParse(limits.model_scoped);
  const models = named.success
    ? named.data.flatMap((one): UsageWindow[] => (one ? [{ label: NAMED_MODEL_WINDOW, model: one.display_name, used: one.utilization, resets: ahead(one.resets_at) }] : []))
    : fixed(MODEL_WINDOWS);
  return { windows: [...fixed(WHOLE_WINDOWS), ...models], failed: false };
}

const WHOLE = 100;
function limitFrom(usage: PlanUsage): number | null {
  const ends = usage.windows.filter((w) => w.used >= WHOLE && w.resets).map((w) => w.resets ?? 0);
  return ends.length ? Math.max(...ends) : null;
}

export const noteLimit = (id: string) => planUsage(id, true).then(() => undefined, () => undefined);

export async function planUsage(id: string, anew = false): Promise<PlanUsage | null> {
  const c = getConnection(id);
  if (!c) throw new Error(m().connectionNotFound);
  if (!hasPlan(c) || !c.ok) return null;
  return usages.load(id, async () => {
    const usage = await read(c).catch((): PlanUsage => ({ windows: [], failed: true }));
    if (!usage.failed) markLimited(id, limitFrom(usage));
    return usage;
  }, { anew });
}
