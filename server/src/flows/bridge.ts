import { Server, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { DUCKDOCK_SERVER } from '../platform/toolServer.js';
import { randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import type { NativeTool, ToolReply, ToolSpec } from '../agents/adapters/types.js';
import { memoryTools, type DockTool, type ToolContext } from '../knowledge/memory.js';
import { diagramTools } from '../knowledge/diagramTools.js';
import { modelTools, processTools, runTools, serviceTools, type SlowTool } from './runtools.js';
import { HTTP, localUrl } from '../platform/http.js';
import { z } from 'zod';
import { extensionRunTools } from './extensionPoints.js';
import { loadedAtStart, ofOtherRole, runMayHave, STEP_RESULT } from './runToolSets.js';
import { m } from '../platform/i18n.js';
import { rateLimit } from '../platform/rateLimit.js';
import { withLeakedParameters } from './leakedParameters.js';

const RUN_TOKEN_BYTES = 24;
export const RPC_UNAUTHORIZED = -32001;
export const RPC_RATE_LIMITED = -32029;
export const MCP_CALLS_PER_WINDOW = 300;
export const MCP_RATE_WINDOW_MS = 60_000;
const calls = rateLimit(MCP_CALLS_PER_WINDOW, MCP_RATE_WINDOW_MS);

const runs = new Map<string, ToolContext>();
const tools = (): (DockTool | SlowTool)[] => [...memoryTools, ...diagramTools, ...runTools(), ...processTools, ...modelTools, ...serviceTools];
const refusedHere = (name: string, ctx: ToolContext) => (): never => { throw new Error(m().toolOfOtherStep(name, STEP_RESULT[ctx.role])); };
const missingOf = (tool: Pick<McpTool<ToolContext>, 'inputSchema'>, args: Record<string, unknown>) => (tool.inputSchema.required ?? []).filter((key) => args[key] === undefined || args[key] === null || args[key] === '');
function withRequired<T extends Pick<McpTool<ToolContext>, 'name' | 'inputSchema' | 'run'>>(tool: T): T {
  return { ...tool, run: (given, ctx) => {
    const args = withLeakedParameters(given, tool.inputSchema.properties);
    const missing = missingOf(tool, args);
    return missing.length ? m().toolInputMissing(tool.name, missing, Object.keys(args), JSON.stringify(tool.inputSchema)) : tool.run(args, ctx);
  } };
}
export const runToolsOf = (ctx: ToolContext): McpTool<ToolContext>[] => [...tools(), ...extensionRunTools(ctx)].filter((tool) => runMayHave(tool, ctx)).map((tool) => ({ ...withRequired(tool), loaded: loadedAtStart(tool), ...(ofOtherRole(tool, ctx) ? { run: refusedHere(tool.name, ctx) } : {}) }));

export interface RunToolParts { tools: Record<string, ToolSpec>; native: NativeTool[]; close: () => void }
export function runToolParts(ctx: ToolContext, ownTools: boolean): RunToolParts {
  if (ownTools) return { tools: {}, native: runToolsOf(ctx).map((tool) => ({ ...tool, run: (args: Record<string, unknown>) => tool.run(args, ctx) })), close: () => {} };
  const bridge = openBridge(ctx);
  return { tools: { [DUCKDOCK_SERVER]: bridge.spec }, native: [], close: bridge.close };
}

const bridged = (token: string): ToolSpec => ({ type: 'http', url: localUrl('/mcp'), headers: { Authorization: `Bearer ${token}` } });
export function openBridge(ctx: ToolContext): { spec: ToolSpec; close: () => void } {
  const token = randomBytes(RUN_TOKEN_BYTES).toString('hex');
  runs.set(token, ctx);
  return { spec: bridged(token), close: () => { runs.delete(token); } };
}

export type SharedTool = NativeTool & { loaded?: boolean };
const toolSets = new Map<string, SharedTool[]>();
export function toolParts(tools: SharedTool[], ownTools: boolean): RunToolParts {
  if (ownTools) return { tools: {}, native: tools, close: () => {} };
  const token = randomBytes(RUN_TOKEN_BYTES).toString('hex');
  toolSets.set(token, tools);
  return { tools: { [DUCKDOCK_SERVER]: bridged(token) }, native: [], close: () => { toolSets.delete(token); } };
}

const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } });
const SERVER_VERSION = '1';
const jsonProperties = z.record(z.string(), z.json());

export interface McpTool<Who = string> extends Omit<NativeTool, 'run'> {
  loaded?: boolean;
  run(args: Record<string, unknown>, who: Who): ToolReply | Promise<ToolReply>;
}

const ALWAYS_LOAD = 'anthropic/alwaysLoad';
const loadedMeta = (loaded: boolean | undefined) => (loaded ? { _meta: { [ALWAYS_LOAD]: true } } : {});
const annotationsOf = (effect: McpTool['effect']) => (effect ? { annotations: { readOnlyHint: effect === 'read', destructiveHint: effect === 'destructive', openWorldHint: false } } : {});
const said = (text: string, isError = false) => ({ content: [{ type: 'text' as const, text }], ...(isError ? { isError } : {}) });
const replied = (reply: ToolReply) => (typeof reply === 'string' ? said(reply) : { content: [{ type: 'text' as const, text: reply.text }, ...reply.pictures.map((p) => ({ type: 'image' as const, data: p.data, mimeType: p.type }))] });

function mcpServer<Who>(tools: McpTool<Who>[], who: Who, name: string): Server {
  const server = new Server({ name, version: SERVER_VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler('tools/list', () => ({ tools: tools.map(({ name: tool, description, inputSchema, effect, loaded }) => ({ name: tool, description, inputSchema: { ...inputSchema, properties: jsonProperties.parse(inputSchema.properties) }, ...annotationsOf(effect), ...loadedMeta(loaded) })) }));
  server.setRequestHandler('tools/call', async (request) => {
    const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) return said(`unknown tool ${request.params.name}`, true);
    try { return replied(await tool.run(request.params.arguments ?? {}, who)); }
    catch (e) { return said(e instanceof Error ? e.message : String(e), true); }
  });
  return server;
}

export async function serveMcp<Who>(c: Context, tools: McpTool<Who>[], who: Who, name: string): Promise<Response> {
  const server = mcpServer(tools, who, name);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try { return await transport.handleRequest(c.req.raw); }
  finally { await server.close(); }
}

export function overRate(c: Context, caller: string): Response | null {
  const wait = calls.take(caller);
  return wait === null ? null : c.json(fail(RPC_RATE_LIMITED, m().mcpRateLimited(wait)), HTTP.tooMany, { 'retry-after': String(wait) });
}

export async function handleBridge(c: Context): Promise<Response> {
  const token = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const ctx = runs.get(token);
  const set = toolSets.get(token);
  if (set) return overRate(c, token) ?? serveMcp(c, set.map((tool): McpTool<null> => ({ ...tool, run: (args) => tool.run(args) })), null, DUCKDOCK_SERVER);
  if (!ctx) return c.json(fail(RPC_UNAUTHORIZED, 'unknown or expired run token'), HTTP.unauthorized);
  return overRate(c, token) ?? serveMcp(c, runToolsOf(ctx), ctx, DUCKDOCK_SERVER);
}
