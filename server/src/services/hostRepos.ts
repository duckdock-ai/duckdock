import { z } from 'zod';
import { getServiceConnection } from '../db.js';
import { cache } from '../platform/cache.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { changeable } from './connectionOwner.js';
import { installUrl } from './hostApps.js';
import { signedReply, storedOf } from './serviceCommands.js';

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const REPOS_FRESH_MS = 60_000;
const MAX_CONNECTIONS = 32;
const REFUSAL_CHARS = 300;

const installationRow = z.object({ id: z.number(), html_url: z.url(), repository_selection: z.enum(['all', 'selected']), account: z.object({ login: z.string() }).nullable() });
const installationsAnswer = z.object({ total_count: z.number(), installations: z.array(installationRow) });
const reposAnswer = z.object({ total_count: z.number(), repositories: z.array(z.object({ full_name: z.string() })) });

export interface Installation { id: number; account: string; html_url: string; all: boolean; repositories: string[]; total: number }
export interface Reach { installations: Installation[]; install_page: string }

async function read<T>(connection: string, path: string, shape: z.ZodType<T>): Promise<T> {
  const reply = await signedReply({ connection, viewer: getServiceConnection(connection)?.person_id ?? '', method: 'GET', path });
  const parsed = shape.safeParse(readJson(reply.text, z.unknown(), null));
  if (!reply.ok || !parsed.success) throw new CommandError('invalid', m().hostReachRefused(reply.status, reply.text.slice(0, REFUSAL_CHARS)));
  return parsed.data;
}

async function pages<T extends { total_count: number }>(next: (n: number) => Promise<T>, rows: (page: T) => unknown[]): Promise<T[]> {
  const first = await next(1);
  const got = [first];
  for (let n = 2; n <= MAX_PAGES && got.reduce((sum, one) => sum + rows(one).length, 0) < first.total_count; n += 1) got.push(await next(n));
  return got;
}

async function reachOf(connection: string): Promise<Reach> {
  const listed = await pages((n) => read(connection, `/user/installations?per_page=${PAGE_SIZE}&page=${n}`, installationsAnswer), (p) => p.installations);
  const installations = await Promise.all(listed.flatMap((p) => p.installations).map(async (row): Promise<Installation> => {
    const repos = await pages((n) => read(connection, `/user/installations/${row.id}/repositories?per_page=${PAGE_SIZE}&page=${n}`, reposAnswer), (p) => p.repositories);
    return { id: row.id, account: row.account?.login ?? '', html_url: row.html_url, all: row.repository_selection === 'all', repositories: repos.flatMap((p) => p.repositories.map((r) => r.full_name)), total: repos[0]?.total_count ?? 0 };
  }));
  return { installations, install_page: installUrl('github') };
}

const reaches = cache<Reach>({ name: 'services.host-reach', ttlMs: REPOS_FRESH_MS, maxEntries: MAX_CONNECTIONS });
const isAppConnection = (connection: string) => getServiceConnection(connection)?.service === 'github' && storedOf(connection).client_id !== undefined;
export const reachOfConnection = (connection: string, anew = false): Promise<Reach> => reaches.load(connection, () => reachOf(connection), { anew });

export interface Coverage { covered: boolean; add_page: string }
export async function coverage(connection: string, slug: string): Promise<Coverage | null> {
  if (!isAppConnection(connection)) return null;
  const reach = await reachOfConnection(connection).catch(() => null);
  if (!reach) return null;
  const wanted = slug.toLowerCase();
  const owner = wanted.split('/')[0] ?? '';
  const mine = reach.installations.find((one) => one.account.toLowerCase() === owner);
  const covered = !!mine && (mine.all || mine.repositories.some((name) => name.toLowerCase() === wanted));
  return { covered, add_page: mine?.html_url ?? reach.install_page };
}

export const hostRepositories = define({
  name: 'host.repositories',
  effect: 'read',
  description: 'The repositories a GitHub connection made with DuckDock\'s app can reach: every account or organisation the app is installed on that the person can see, whether it covers all repositories there or chosen ones, the repository names, and the GitHub page that changes the choice. anew reads GitHub again instead of the answer of the last minute. Nothing changes.',
  input: z.object({ id: z.string(), anew: z.boolean().default(false) }),
  run: ({ id, anew }, actor): Promise<Reach> => {
    changeable(id, actor);
    if (!isAppConnection(id)) throw new CommandError('not_found', m().connectionNotFound);
    return reachOfConnection(id, anew);
  },
});
