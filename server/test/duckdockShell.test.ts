import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shellTools, type ShellPlace } from '../src/agents/adapters/duckdock/shellTool.js';
import { runLoop } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import { RESULT_CHARS } from '../src/agents/adapters/duckdock/toolOutput.js';
import type { Answer, ModelPort, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import { isLocalAddress, startProxy, targetOf } from '../src/agents/adapters/duckdock/proxy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { FETCH_BYTES, pageText, webFetchTool } from '../src/agents/adapters/duckdock/webFetch.js';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';
import { until } from './kit/wait.js';

const SHORT_TIMEOUT_MS = 300;
const LONG_REPEAT = 40_000;
const OVERSIZED_TIMES = 3;
const OUTPUT_TOKENS = 1000;
const TURNS = 3;
const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const calls = (name: string, input: Record<string, unknown>): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name, input }] }, stop: 'tools', refusal: '', usage: NO_TOKENS });
const done: Answer = { message: { role: 'assistant', parts: [{ type: 'text', text: 'ok' }] }, stop: 'done', refusal: '', usage: NO_TOKENS };
const ARTICLE = '<html><head><title>T</title></head><body><nav>menu</nav><h2>Install</h2><p>Run <code>bun i</code>, see <a href="/docs">the docs</a>.</p><ul><li>one</li><li>two</li></ul><pre>let a = 1;\nlet b = 2;</pre></body></html>';
const PAGES: Record<string, () => Response> = {
  '/moved': () => Response.redirect('http://127.0.0.1/elsewhere', 302),
  '/oversized': () => new Response('x'.repeat(FETCH_BYTES * OVERSIZED_TIMES), { headers: { 'content-type': 'text/plain' } }),
  '/article': () => new Response(ARTICLE, { headers: { 'content-type': 'text/html' } }),
};
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (req) => (PAGES[new URL(req.url).pathname] ?? (() => new Response('<html><body><h1>Hi</h1><script>x()</script><p>there &amp; back</p></body></html>', { headers: { 'content-type': 'text/html' } })))() });
afterAll(() => server.stop(true));

function placeOf(isolated: boolean, proxy: string | null = null): ShellPlace {
  const work = mkdtempSync(join(tmpdir(), 'duckdock-shell-'));
  const outside = mkdtempSync(join(tmpdir(), 'duckdock-outside-'));
  const scope = scopeOf(work, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-')));
  return { scope, env: { PATH: process.env.PATH ?? '', HOME: outside, ANTHROPIC_API_KEY: 'sk-secret', OPENAI_API_KEY: 'sk-other' }, isolation: isolated ? { write: [work], denyWrite: [join(work, '.git', 'hooks')], denyRead: [outside], read: [work], local: { any: false, ports: [], never: [], sockets: [] } } : null, proxy };
}
const bashTool = (place: ShellPlace): LoopTool => shellTools(place).tools[0] ?? fail('Bash');
const fail = (name: string): never => { throw new Error(name); };
const run = (tool: LoopTool, input: Record<string, unknown>, signal = new AbortController().signal): Promise<ToolAnswer> => Promise.resolve(tool.run(tool.input.parse(input), signal));

test('Bash gives the output and the exit code, stops a command at its timeout and keeps model keys out of the shell', async () => {
  const bash = bashTool(placeOf(false));
  expect(await run(bash, { command: 'echo hello' })).toEqual({ text: 'hello' });
  expect(await run(bash, { command: 'echo bad >&2; exit 3' })).toEqual({ text: 'bad\nExit code 3', isError: true });
  expect((await run(bash, { command: 'sleep 5', timeout: SHORT_TIMEOUT_MS })).text).toContain('stopped after');
  expect((await run(bash, { command: 'echo "[$ANTHROPIC_API_KEY$OPENAI_API_KEY]"' })).text).toBe('[]');
});

test('cancelling the run kills the command and everything it started', async () => {
  const bash = bashTool(placeOf(false));
  const abort = new AbortController();
  setTimeout(() => abort.abort(), SHORT_TIMEOUT_MS);
  const started = Date.now();
  const answer = await run(bash, { command: 'sleep 30 & sleep 30; wait' }, abort.signal);
  expect(Date.now() - started).toBeLessThan(SHORT_TIMEOUT_MS * 10);
  expect(answer.isError).toBe(true);
});

test('long command output is cut once, by the loop\'s cap, and the file it names holds every line', async () => {
  const place = placeOf(false);
  const seen: TurnRequest[] = [];
  const answers = [calls('Bash', { command: `yes line | head -n ${LONG_REPEAT}` }), done];
  const port: ModelPort = {
    limits: async () => ({ window: null, output: OUTPUT_TOKENS }),
    async *turn(request) { seen.push({ ...request, messages: structuredClone(request.messages) }); yield { kind: 'answer', answer: answers[seen.length - 1] ?? done }; },
  };
  for await (const ev of runLoop({ port, model: 'm', system: 's', tools: [bashTool(place)], prompt: [{ type: 'text', text: 'go' }], maxTurns: TURNS, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch: place.scope.scratch, sessionId: null, fork: false, taskId: null })) void ev;
  const text = seen[1]?.messages.at(-1)?.parts.flatMap((p) => (p.type === 'tool_result' ? [p.text] : [])).join('') ?? '';
  expect(text.length).toBeLessThan(RESULT_CHARS * 2);
  expect(text.split('too long to show whole')).toHaveLength(2);
  const saved = /all of it is in (\S+):/.exec(text)?.[1] ?? '';
  expect(readFileSync(saved, 'utf8').split('\n')).toHaveLength(LONG_REPEAT);
});

test.if(sandboxReady())('with isolation the shell writes only inside the working copy and reaches the internet only through the guarded proxy', async () => {
  const asked: string[] = [];
  const proxy = await startProxy(async (host) => { asked.push(host); return { allow: false, reason: `${host} is not on the list` }; });
  const place = placeOf(true, proxy.url);
  const bash = bashTool(place);
  try {
    expect((await run(bash, { command: 'echo inside > a.txt && cat a.txt' })).text).toBe('inside');
    expect((await run(bash, { command: `echo out > ${place.env.HOME}/b.txt` })).isError).toBe(true);
    expect(existsSync(join(place.env.HOME ?? '', 'b.txt'))).toBe(false);
    expect((await run(bash, { command: `cat ${place.env.HOME}/b.txt` })).isError).toBe(true);
    mkdirSync(join(place.scope.cwd, '.git', 'hooks'), { recursive: true });
    expect((await run(bash, { command: 'echo x > .git/hooks/pre-commit' })).isError).toBe(true);
    const blocked = await run(bash, { command: 'curl -sS -m 5 https://example.com 2>&1' });
    expect(blocked.isError).toBe(true);
    expect(asked).toEqual(['example.com:443']);
  } finally { proxy.close(); }
});

test('the proxy reads both kinds of request and lets through only what the check allows', async () => {
  expect(targetOf('CONNECT registry.npmjs.org:443 HTTP/1.1\r\n\r\n')).toEqual({ host: 'registry.npmjs.org', port: 443, tunnel: true });
  expect(targetOf('GET http://bun.sh/docs HTTP/1.1\r\n\r\n')).toEqual({ host: 'bun.sh', port: 80, tunnel: false });
  expect(targetOf('GET /docs HTTP/1.1\r\n\r\n')).toBeNull();
  const proxy = await startProxy(async (host) => ({ allow: host === `127.0.0.1:${server.port}` || host === `localhost:${server.port}`, reason: 'closed' }));
  try {
    expect(await (await fetch(`http://127.0.0.1:${server.port}/`, { proxy: proxy.url })).text()).toContain('Hi');
    const refused = await fetch('http://example.invalid/', { proxy: proxy.url });
    expect([refused.status, await refused.text()]).toEqual([403, 'closed']);
  } finally { proxy.close(); }
});

test('a name that leads back to this machine is checked as this machine, port and all', async () => {
  const seen: string[] = [];
  const proxy = await startProxy(async (host) => { seen.push(host); return { allow: !host.startsWith('localhost:'), reason: 'this machine' }; });
  try {
    const refused = await fetch(`http://localhost.:${server.port}/`, { proxy: proxy.url });
    expect([refused.status, await refused.text()]).toEqual([403, 'this machine']);
    expect(seen).toEqual([`localhost.:${server.port}`, `localhost:${server.port}`]);
    expect(isLocalAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLocalAddress('0.0.0.0')).toBe(true);
    expect(isLocalAddress('93.184.216.34')).toBe(false);
  } finally { proxy.close(); }
});

test('WebFetch reduces a page to its text and hands a redirect back to the agent', async () => {
  expect(pageText('<p>a &amp; b</p><style>x{}</style><div>c</div>')).toBe('a & b\n\nc');
  expect(pageText('<p>a</p><scr<script>x</script>ipt>hidden()</script><<b>i>b</i>')).toBe('a\n\ni>b');
  const tool = webFetchTool();
  expect((await run(tool, { url: `http://127.0.0.1:${server.port}/` })).text).toBe('# Hi\n\nthere & back');
  expect((await run(tool, { url: `http://127.0.0.1:${server.port}/moved` })).text).toContain('Call WebFetch with that address');
});

const QUICK_YIELD_MS = 300;
const LONG_WAIT_MS = 5000;

test('a command still running after yield_after becomes a session that takes input, reports its end and can be stopped', async () => {
  const shell = shellTools(placeOf(false));
  const [bash, session] = shell.tools;
  if (!bash || !session) throw new Error('missing tools');
  try {
    const first = await run(bash, { command: 'echo ready; read name; echo "hello $name"', yield_after: QUICK_YIELD_MS });
    expect(first.text).toBe('ready\nThe command is still running as session 1. Read its output, send it input or stop it with BashSession.');
    const answered = await run(session, { session: 1, action: 'write', text: 'duck\n', wait: LONG_WAIT_MS });
    expect(answered.text).toBe('hello duck\nSession 1 has ended.');
    expect((await run(session, { session: 1, action: 'read' })).isError).toBe(true);
    expect((await run(bash, { command: 'echo quick', yield_after: LONG_WAIT_MS })).text).toBe('quick');
    await run(bash, { command: 'sleep 30', yield_after: QUICK_YIELD_MS });
    const started = Date.now();
    expect((await run(session, { session: 2, action: 'read', wait: QUICK_YIELD_MS })).text).toBe('(no new output)\nSession 2 is still running.');
    expect((await run(session, { session: 2, action: 'stop' })).text).toContain('Session 2 was stopped.');
    expect(Date.now() - started).toBeLessThan(LONG_WAIT_MS);
  } finally { shell.close(); }
});

test('closing the shell at the end of the run kills the sessions it left', async () => {
  const shell = shellTools(placeOf(false));
  const [bash] = shell.tools;
  if (!bash) throw new Error('missing tools');
  const answer = await run(bash, { command: 'echo $$; sleep 30', yield_after: QUICK_YIELD_MS });
  const pid = Number(answer.text.split('\n')[0]);
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  expect(alive()).toBe(true);
  shell.close();
  expect(await until(async () => (alive() ? undefined : true), LONG_WAIT_MS, 'the session to end')).toBe(true);
});

test.if(sandboxReady())('a session stays inside the sandbox', async () => {
  const place = placeOf(true);
  const shell = shellTools(place);
  const [bash, session] = shell.tools;
  if (!bash || !session) throw new Error('missing tools');
  try {
    await run(bash, { command: `read x; echo out > ${place.env.HOME}/b.txt`, yield_after: QUICK_YIELD_MS });
    const answer = await run(session, { session: 1, action: 'write', text: 'go\n', wait: LONG_WAIT_MS });
    expect(answer.isError).toBe(true);
    expect(existsSync(join(place.env.HOME ?? '', 'b.txt'))).toBe(false);
  } finally { shell.close(); }
});

test('WebFetch keeps the shape of a page as Markdown and stops reading a download at its size limit', async () => {
  const tool = webFetchTool();
  expect((await run(tool, { url: `http://127.0.0.1:${server.port}/article` })).text).toBe(`menu\n\n## Install\n\nRun \`bun i\`, see [the docs](http://127.0.0.1:${server.port}/docs).\n\n- one\n- two\n\n\`\`\`\nlet a = 1;\nlet b = 2;\n\`\`\``);
  const big = await run(tool, { url: `http://127.0.0.1:${server.port}/oversized` });
  expect(big.text).toContain(`only the first ${FETCH_BYTES} bytes were read`);
});
