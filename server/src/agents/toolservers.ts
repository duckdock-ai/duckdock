import { withIdleSession } from './adapters/idleSession.js';
import { open } from './connections.js';
import { getToolServer, listToolServers, setToolServer, type ToolServer } from '../db.js';
import { m } from '../platform/i18n.js';
import type { ToolSpec } from './adapters/types.js';
import { present } from '../platform/present.shared.js';

const CHECK_TIMEOUT_MS = 45_000;
const STATUS_WAIT_MS = 750;
const STATUS_TRIES = 40;
const MAX_TOOLS_CHARS = 600;
const MAX_ERROR_CHARS = 400;

export function parsePairs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const at = line.search(/[=:]/);
    if (at > 0 && line.slice(at + 1).trim()) out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

export function splitCommand(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((p) => p[1] ?? p[2] ?? p[3] ?? '');
}

export function toolSpec(s: ToolServer): ToolSpec | undefined {
  const secrets = s.secrets ? parsePairs(open(s.secrets)) : {};
  if (s.kind === 'http') return s.target ? { type: 'http', url: s.target, headers: secrets } : undefined;
  const [command, ...args] = splitCommand(s.target);
  return command ? { command, args, env: { ...(process.env as Record<string, string>), ...secrets } } : undefined;
}

export function sharedTools(): Record<string, ToolSpec> {
  const out: Record<string, ToolSpec> = {};
  for (const s of listToolServers()) {
    const spec = s.enabled && s.ok ? toolSpec(s) : undefined;
    if (spec) out[s.slug] = spec;
  }
  return out;
}

export async function checkToolServer(id: string): Promise<ToolServer> {
  const s = getToolServer(id);
  if (!s) throw new Error(m().toolServerNotFound);
  const spec = toolSpec(s);
  let ok = false;
  let detail = '';
  if (!spec) detail = m().toolServerEmpty;
  else {
    try {
      const status = await withIdleSession({ mcpServers: { [s.slug]: spec } }, CHECK_TIMEOUT_MS, async (session) => {
        const now = async () => (await session.mcpServerStatus()).find((x) => x.name === s.slug);
        let seen = await now();
        for (let i = 0; i < STATUS_TRIES && seen?.status === 'pending'; i++) {
          await new Promise((resolve) => setTimeout(resolve, STATUS_WAIT_MS));
          seen = await now();
        }
        return seen;
      });
      ok = status?.status === 'connected';
      detail = ok
        ? (status?.tools ?? []).map((tool) => tool.name).join(', ').slice(0, MAX_TOOLS_CHARS)
        : status?.status === 'needs-auth' ? m().toolServerNeedsAuth : status?.error ?? status?.status ?? m().sessionNoResult;
    } catch (e) {
      detail = (e instanceof Error ? e.message : String(e)).slice(0, MAX_ERROR_CHARS);
    }
  }
  return present(setToolServer(id, { checked: Date.now(), ok: ok ? 1 : 0, detail }), 'tool server');
}

export const publicToolServers = () => listToolServers().map(({ secrets, ...s }) => ({ ...s, has_secrets: !!secrets }));
