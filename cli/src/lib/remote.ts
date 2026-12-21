import { Command } from 'commander';
import { z } from 'zod';
import { COMMAND, serverUrl } from './env.js';
import { TIMEOUT_MS, headers, reach } from './http.js';
import { Expected, Transport, printJson } from './output.js';

const property = z.object({ type: z.string().optional(), description: z.string().optional(), enum: z.array(z.string()).optional() }).loose();
const tool = z.object({
  name: z.string(), description: z.string().default(''),
  inputSchema: z.object({ properties: z.record(z.string(), property).default({}), required: z.array(z.string()).default([]) }),
});
type Tool = z.infer<typeof tool>;
const reply = z.object({
  result: z.object({ tools: z.array(tool).optional(), content: z.array(z.object({ text: z.string().default('') })).optional(), isError: z.boolean().optional() }).optional(),
  error: z.object({ message: z.string() }).optional(),
});
const AUTHOR = 'duckdock cli';
const MCP_ACCEPT = 'application/json, text/event-stream';
const OPERATOR_PATH = '/mcp/operator';

let calls = 0;
async function rpc(method: string, params: Record<string, unknown>, timeout?: number) {
  const res = await reach(`${serverUrl()}${OPERATOR_PATH}`, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json', accept: MCP_ACCEPT, 'x-duckdock-author': AUTHOR }, body: JSON.stringify({ jsonrpc: '2.0', id: ++calls, method, params }) }, timeout);
  if (!(res instanceof Response)) throw new Transport(serverUrl(), res, []);
  const answer = reply.parse(await res.json());
  if (answer.error) throw new Expected(answer.error.message, [], 'server_refusal');
  return answer.result ?? {};
}

const flag = (name: string) => name.replaceAll('_', '-');
function typed(name: string, raw: unknown, kind: string | undefined): unknown {
  if (typeof raw !== 'string') return raw;
  if (kind === 'number' || kind === 'integer') { const n = Number(raw); if (Number.isNaN(n)) throw new Expected(`--${flag(name)} takes a number`); return n; }
  if (kind === 'boolean') return raw !== 'false';
  if (kind === 'array' || kind === 'object') { try { return JSON.parse(raw); } catch { throw new Expected(`--${flag(name)} takes JSON`); } }
  return raw;
}

function describe(cmd: Command, t: Tool) {
  cmd.description(t.description).argument('[values...]', 'Values of the required options, in order').option('--json', 'Print JSON');
  const required = new Set(t.inputSchema.required);
  for (const [name, p] of Object.entries(t.inputSchema.properties)) {
    const kind = p.enum ? p.enum.join('|') : p.type ?? 'value';
    cmd.option(p.type === 'boolean' ? `--${flag(name)}` : `--${flag(name)} <${kind}>`, `${required.has(name) ? '(required) ' : ''}${p.description ?? ''}`.trim());
  }
  cmd.action(async (values: string[], opts: Record<string, unknown>) => {
    const props = t.inputSchema.properties;
    const args: Record<string, unknown> = {};
    for (const name of Object.keys(props)) { const given = opts[flag(name).replace(/-(\w)/g, (_, c: string) => c.toUpperCase())]; if (given !== undefined) args[name] = typed(name, given, props[name]?.type); }
    const open = [...t.inputSchema.required, ...Object.keys(props).filter((n) => !required.has(n))].filter((n) => !(n in args));
    values.forEach((word, i) => { const name = open[i]; if (!name) throw new Expected(`Unexpected "${word}".`, [`${COMMAND} ${t.name.replaceAll('_', ' ')} --help`]); args[name] = typed(name, word, props[name]?.type); });
    const missing = t.inputSchema.required.filter((n) => !(n in args));
    if (missing.length) throw new Expected(`Missing: ${missing.map((n) => `--${flag(n)}`).join(', ')}`, [`${COMMAND} ${t.name.replaceAll('_', ' ')} --help`]);
    const result = await rpc('tools/call', { name: t.name, arguments: args });
    const text = (result.content ?? []).map((c) => c.text).join('\n');
    if (opts.json === true) printJson({ ok: !result.isError, text });
    else if (result.isError) throw new Expected(text, [], 'server_refusal');
    else console.log(text);
    if (result.isError) process.exitCode = 1;
  });
}

export const remoteTools = (timeout = TIMEOUT_MS) => rpc('tools/list', {}, timeout).then((r) => r.tools ?? [], () => null);

export async function registerRemote(program: Command): Promise<boolean> {
  const tools = await remoteTools();
  if (!tools) return false;
  for (const t of [...tools].sort((a, b) => a.name.length - b.name.length)) {
    const [head = '', ...rest] = t.name.split('_');
    const parent = program.commands.find((c) => c.name() === head);
    if (!rest.length) { if (!parent) describe(program.command(head), t); continue; }
    const group = parent ?? program.command(head).description(`Commands of the running DuckDock about ${head}`);
    if (!group.commands.some((c) => c.name() === rest.join('-'))) describe(group.command(rest.join('-')), t);
  }
  return true;
}
export const remoteNote = () => `DuckDock does not answer at ${serverUrl()}: its own commands (projects, tasks, pipelines…) show up once it runs.`;
