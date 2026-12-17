import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';
import type { ToolSpec } from '../types.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import type { JsonObjectSchema, Picture } from './transcript.js';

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

async function serverTools(server: string, client: Client, link: Linked): Promise<LoopTool[]> {
  const found: LoopTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const tool of page.tools) {
      const real = mcpName(server, tool.name);
      found.push({
        name: callableName(real, link.taken), guardName: real, description: tool.description ?? '', input: anyInput, parallel: false, deferred: true,
        inputSchema: objectSchema(tool.inputSchema),
        run: async (input, signal) => {
          const result = await client.callTool({ name: tool.name, arguments: input }, { signal, timeout: link.callMs });
          return answerOf(result.content, result.isError === true);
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
