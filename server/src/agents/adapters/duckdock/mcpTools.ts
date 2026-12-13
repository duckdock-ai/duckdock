import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';
import type { ToolSpec } from '../types.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import type { Picture } from './transcript.js';

export const MCP_CONNECT_MS = 30_000;
const CLIENT = { name: 'duckdock', version: '1' };
const anyInput = z.record(z.string(), z.unknown());
const listedSchema = z.object({ properties: z.record(z.string(), z.unknown()).optional(), required: z.array(z.string()).optional() });

export interface McpLink { tools: LoopTool[]; failed: string[]; close(): Promise<void> }

export const mcpName = (server: string, tool: string) => `mcp__${server}__${tool}`;

function transportOf(spec: ToolSpec, env: Record<string, string>) {
  if ('url' in spec) return new StreamableHTTPClientTransport(new URL(spec.url), { requestInit: { headers: spec.headers } });
  return new StdioClientTransport({ command: spec.command, args: spec.args, env: { ...env, ...spec.env }, stderr: 'ignore' });
}

interface Shown { type: string; text?: unknown; data?: unknown; mimeType?: unknown }
function answerOf(content: Shown[], isError: boolean): ToolAnswer {
  const text = content.flatMap((c) => (c.type === 'text' && typeof c.text === 'string' ? [c.text] : [])).join('\n');
  const pictures: Picture[] = content.flatMap((c) => (c.type === 'image' && typeof c.data === 'string' && typeof c.mimeType === 'string' ? [{ type: c.mimeType, data: c.data }] : []));
  return { text: text || (pictures.length ? '(picture)' : '(no output)'), isError, pictures };
}

async function serverTools(server: string, client: Client): Promise<LoopTool[]> {
  const found: LoopTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const tool of page.tools) {
      const schema = listedSchema.parse(tool.inputSchema);
      found.push({
        name: mcpName(server, tool.name), description: tool.description ?? '', input: anyInput, parallel: tool.annotations?.readOnlyHint === true,
        inputSchema: { type: 'object', properties: schema.properties ?? {}, ...(schema.required?.length ? { required: schema.required } : {}) },
        run: async (input, signal) => {
          const result = await client.callTool({ name: tool.name, arguments: input }, { signal });
          return answerOf(result.content, result.isError === true);
        },
      });
    }
    cursor = page.nextCursor;
  } while (cursor);
  return found;
}

export async function mcpTools(servers: Record<string, ToolSpec>, env: Record<string, string>): Promise<McpLink> {
  const clients: Client[] = [];
  const tools: LoopTool[] = [];
  const failed: string[] = [];
  for (const [server, spec] of Object.entries(servers)) {
    const client = new Client(CLIENT);
    try {
      await client.connect(transportOf(spec, env), { timeout: MCP_CONNECT_MS });
      clients.push(client);
      tools.push(...await serverTools(server, client));
    } catch (error) {
      failed.push(`${server}: ${error instanceof Error ? error.message : String(error)}`);
      await client.close().catch(() => undefined);
    }
  }
  return { tools, failed, close: async () => { await Promise.all(clients.map((c) => c.close().catch(() => undefined))); } };
}
