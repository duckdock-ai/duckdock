import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';
import type { ToolSpec } from '../types.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import type { JsonObjectSchema, Picture } from './transcript.js';
import { APP_MIME, cspOf, uiResourceOf, type ToolApp } from '../../mcpApps.shared.js';

export const MCP_CONNECT_MS = 30_000;
export const MCP_CALL_MS = 120_000;
const CLIENT = { name: 'duckdock', version: '1' };
export const TOOL_NAME_CHARS = 64;
export const NAME_HASH_CHARS = 12;
const anyInput = z.record(z.string(), z.unknown());
const record = z.record(z.string(), z.unknown());
const names = z.array(z.string());
const UNSAFE = /[^a-zA-Z0-9_-]/g;
const REBUILT = new Set(['not', 'type', 'properties', 'required']);
const KIB = 1024;
const MAX_APP_KIB = 512;
export const MAX_APP_BYTES = MAX_APP_KIB * KIB;
const appContent = z.object({ mimeType: z.string().optional(), text: z.string().optional(), blob: z.string().optional(), _meta: z.unknown().optional() });

export interface McpLink { tools: LoopTool[]; failed: string[]; close(): Promise<void> }

export const mcpName = (server: string, tool: string) => `mcp__${server}__${tool}`;

const hashOf = (text: string) => new Bun.CryptoHasher('sha1').update(text).digest('hex').slice(0, NAME_HASH_CHARS);

export function callableName(real: string, taken: Set<string>): string {
  const clean = real.replace(UNSAFE, '_');
  let name = clean;
  for (let attempt = 0; name.length > TOOL_NAME_CHARS || taken.has(name); attempt += 1) {
    name = `${clean.slice(0, TOOL_NAME_CHARS - NAME_HASH_CHARS - 1)}_${hashOf(attempt ? `${real}\0${attempt}` : real)}`;
  }
  taken.add(name);
  return name;
}

export function objectSchema(listed: unknown): JsonObjectSchema {
  const schema = record.safeParse(listed).data ?? {};
  const required = names.safeParse(schema.required).data;
  const rest = Object.fromEntries(Object.entries(schema).filter(([key]) => !REBUILT.has(key)));
  return { ...rest, type: 'object', properties: record.safeParse(schema.properties).data ?? {}, ...(required?.length ? { required } : {}) };
}

function transportOf(spec: ToolSpec, env: Record<string, string>, cwd: string | undefined) {
  if ('url' in spec) return new StreamableHTTPClientTransport(new URL(spec.url), { requestInit: { headers: spec.headers } });
  return new StdioClientTransport({ command: spec.command, args: spec.args, env: { ...env, ...spec.env }, stderr: 'ignore', ...(cwd ? { cwd } : {}) });
}

interface Shown { type: string; text?: unknown; data?: unknown; mimeType?: unknown }
function answerOf(content: Shown[], isError: boolean): ToolAnswer {
  const text = content.flatMap((c) => (c.type === 'text' && typeof c.text === 'string' ? [c.text] : [])).join('\n');
  const pictures: Picture[] = content.flatMap((c) => (c.type === 'image' && typeof c.data === 'string' && typeof c.mimeType === 'string' ? [{ type: c.mimeType, data: c.data }] : []));
  return { text: text || (pictures.length ? '(picture)' : '(no output)'), isError, pictures };
}

const htmlOf = (content: z.infer<typeof appContent>): string => content.text ?? (content.blob ? Buffer.from(content.blob, 'base64').toString('utf8') : '');
const viewMissing = (): null => null;

async function appOf(client: Client, uri: string, input: unknown, result: unknown, link: Linked): Promise<ToolApp | null> {
  const read = await client.readResource({ uri }, { timeout: link.callMs });
  const found = read.contents.map((one) => appContent.safeParse(one).data).find((one) => one?.mimeType?.startsWith(APP_MIME));
  const html = found ? htmlOf(found) : '';
  if (!found || !html || Buffer.byteLength(html) > MAX_APP_BYTES) return null;
  return { uri, html, csp: cspOf(found._meta), input, result };
}

async function serverTools(server: string, client: Client, link: Linked): Promise<LoopTool[]> {
  const found: LoopTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const tool of page.tools) {
      const real = mcpName(server, tool.name);
      const view = uiResourceOf(tool._meta);
      found.push({
        name: callableName(real, link.taken), guardName: real, description: tool.description ?? '', input: anyInput, parallel: false, deferred: true,
        inputSchema: objectSchema(tool.inputSchema),
        run: async (input, signal) => {
          const result = await client.callTool({ name: tool.name, arguments: input }, { signal, timeout: link.callMs });
          const answer = answerOf(result.content, result.isError === true);
          const app = view && !answer.isError ? await appOf(client, view, input, { content: result.content, structuredContent: result.structuredContent }, link).catch(viewMissing) : null;
          return app ? { ...answer, app } : answer;
        },
      });
    }
    cursor = page.nextCursor;
  } while (cursor);
  return found;
}

interface Linked { taken: Set<string>; callMs: number }

export async function mcpTools(servers: Record<string, ToolSpec>, env: Record<string, string>, callMs = MCP_CALL_MS, cwd?: string): Promise<McpLink> {
  const clients: Client[] = [];
  const tools: LoopTool[] = [];
  const failed: string[] = [];
  const link: Linked = { taken: new Set(), callMs };
  for (const [server, spec] of Object.entries(servers)) {
    const client = new Client(CLIENT);
    try {
      await client.connect(transportOf(spec, env, cwd), { timeout: MCP_CONNECT_MS });
      clients.push(client);
      tools.push(...await serverTools(server, client, link));
    } catch (error) {
      failed.push(`${server}: ${error instanceof Error ? error.message : String(error)}`);
      await client.close().catch(() => undefined);
    }
  }
  return { tools, failed, close: async () => { await Promise.all(clients.map((c) => c.close().catch(() => undefined))); } };
}
