import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { checkedValues } from '../platform/fieldCheck.js';
import { m } from '../platform/i18n.js';
import { createToolServer } from '../db.js';
import { seal } from './connections.js';
import { checkToolServer } from './toolservers.js';
import { launchOf, offerOf, RegistryEntry, RegistryPage } from './registryServers.js';

export const MCP_REGISTRY = 'https://registry.modelcontextprotocol.io/v0.1';
const PAGE_SIZE = 30;
const FETCH_MS = 15_000;
const MIN_SEARCH = 3;
const HTTP_NOT_FOUND = 404;
const SHOWN = new Set(['active', 'deprecated']);

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };

async function registryJson(path: string): Promise<unknown> {
  const reply = await fetch(`${MCP_REGISTRY}${path}`, { signal: AbortSignal.timeout(FETCH_MS), headers: { accept: 'application/json' } }).catch((e: Error) => { throw new Error(m().registryUnreachable(e.message)); });
  if (reply.status === HTTP_NOT_FOUND) throw new CommandError('not_found', m().registryUnreachable(String(reply.status)));
  if (!reply.ok) throw new Error(m().registryUnreachable(String(reply.status)));
  return reply.json();
}

export const registrySearch = define({
  name: 'mcp_registry.search',
  effect: 'read',
  description: `Search the public MCP Registry for MCP servers by name (at least ${MIN_SEARCH} letters; empty lists the first page). Each server comes with the ways to run it: a remote address or a local command, and the settings each way asks for.`,
  input: z.object({ search: z.string().trim().default(''), cursor: z.string().default('') }),
  run: async ({ search, cursor }) => {
    const query = new URLSearchParams({ version: 'latest', limit: String(PAGE_SIZE) });
    if (search.length >= MIN_SEARCH) query.set('search', search);
    if (cursor) query.set('cursor', cursor);
    const page = RegistryPage.parse(await registryJson(`/servers?${query}`));
    return { servers: page.servers.map(offerOf).filter((offer) => SHOWN.has(offer.status) && offer.ways.length), next: page.metadata?.nextCursor ?? '' };
  },
});

export const registryInstall = define({
  name: 'mcp_registry.install',
  effect: 'write',
  lead: 'ask',
  grants: true,
  description: 'Add an MCP server from the MCP Registry as an outside tool for agents: its registry name, the way to run it (an id from mcp_registry.search) and the values of the settings that way asks for. Secrets are stored encrypted; the server is then checked.',
  input: z.object({ name: z.string().min(1), version: z.string().default('latest'), way: z.string().min(1), values: z.record(z.string(), z.unknown()).default({}), title: z.string().trim().default('') }),
  run: async ({ name, version, way, values, title }, actor) => {
    manage(actor);
    const entry = RegistryEntry.parse(await registryJson(`/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`));
    const planned = launchOf(entry.server, way, {});
    if (!planned) throw new CommandError('invalid', m().registryNoWay(way));
    const checked = planned.settings ? checkedValues(planned.settings, values) : {};
    const launch = launchOf(entry.server, way, Object.fromEntries(Object.entries(checked).map(([key, value]) => [key, String(value)])));
    if (!launch) throw new CommandError('invalid', m().registryNoWay(way));
    const { id } = createToolServer({ name: title || offerOf(entry).title, kind: launch.kind, target: launch.target, secrets: launch.secrets ? seal(launch.secrets) : '' });
    const { ok, detail } = await checkToolServer(id);
    return { id, ok: !!ok, detail };
  },
});
