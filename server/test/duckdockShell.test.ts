import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bashTool, OUTPUT_CHARS, type ShellPlace } from '../src/agents/adapters/duckdock/shellTool.js';
import { startProxy, targetOf } from '../src/agents/adapters/duckdock/proxy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { pageText, webFetchTool } from '../src/agents/adapters/duckdock/webFetch.js';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';

const SHORT_TIMEOUT_MS = 300;
const LONG_REPEAT = 40_000;
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (req) => (new URL(req.url).pathname === '/moved' ? Response.redirect('http://127.0.0.1/elsewhere', 302) : new Response('<html><body><h1>Hi</h1><script>x()</script><p>there &amp; back</p></body></html>', { headers: { 'content-type': 'text/html' } })) });
afterAll(() => server.stop(true));

function placeOf(isolated: boolean, proxy: string | null = null): ShellPlace {
  const work = mkdtempSync(join(tmpdir(), 'duckdock-shell-'));
  const outside = mkdtempSync(join(tmpdir(), 'duckdock-outside-'));
  const scope = scopeOf(work, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-')));
  return { scope, env: { PATH: process.env.PATH ?? '', HOME: outside, ANTHROPIC_API_KEY: 'sk-secret', OPENAI_API_KEY: 'sk-other' }, isolation: isolated ? { write: [work], denyWrite: [join(work, '.git', 'hooks')], denyRead: [outside], read: [work] } : null, proxy };
}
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

test('long output is cut in the middle and saved whole to a file the agent can read', async () => {
  const place = placeOf(false);
  const answer = await run(bashTool(place), { command: `yes line | head -n ${LONG_REPEAT}` });
  const saved = /the whole of it is in (\S+)\)/.exec(answer.text)?.[1] ?? '';
  expect(answer.text.length).toBeLessThan(OUTPUT_CHARS + OUTPUT_CHARS);
  expect(readFileSync(saved, 'utf8').split('\n')).toHaveLength(LONG_REPEAT);
});

test.if(sandboxReady())('with isolation the shell writes only inside the working copy and reaches the internet only through the guarded proxy', async () => {
  const asked: string[] = [];
  const proxy = await startProxy(async (host) => { asked.push(host); return { allow: false, reason: `${host} is not on the list` }; });
  const place = placeOf(true, proxy.url);
  const bash = bashTool(place);
  try {
    expect((await run(bash, { command: 'echo inside > a.txt && cat a.txt' })).text).toBe('inside');
    expect((await run(bash, { command: `echo out > ${place.env.HOME}/b.txt` })).text).toContain('Operation not permitted');
    expect((await run(bash, { command: `cat ${place.env.HOME}/b.txt` })).isError).toBe(true);
    mkdirSync(join(place.scope.cwd, '.git', 'hooks'), { recursive: true });
    expect((await run(bash, { command: 'echo x > .git/hooks/pre-commit' })).isError).toBe(true);
    const blocked = await run(bash, { command: 'curl -sS -m 5 https://example.com 2>&1' });
    expect(blocked.isError).toBe(true);
    expect(asked).toEqual(['example.com']);
  } finally { proxy.close(); }
});

test('the proxy reads both kinds of request and lets through only what the check allows', async () => {
  expect(targetOf('CONNECT registry.npmjs.org:443 HTTP/1.1\r\n\r\n')).toEqual({ host: 'registry.npmjs.org', port: 443, tunnel: true });
  expect(targetOf('GET http://bun.sh/docs HTTP/1.1\r\n\r\n')).toEqual({ host: 'bun.sh', port: 80, tunnel: false });
  expect(targetOf('GET /docs HTTP/1.1\r\n\r\n')).toBeNull();
  const proxy = await startProxy(async (host) => ({ allow: host === '127.0.0.1', reason: 'closed' }));
  try {
    expect(await (await fetch(`http://127.0.0.1:${server.port}/`, { proxy: proxy.url })).text()).toContain('Hi');
    const refused = await fetch('http://example.invalid/', { proxy: proxy.url });
    expect([refused.status, await refused.text()]).toEqual([403, 'closed']);
  } finally { proxy.close(); }
});

test('WebFetch reduces a page to its text and hands a redirect back to the agent', async () => {
  expect(pageText('<p>a &amp; b</p><style>x{}</style><div>c</div>')).toBe('a & b\nc');
  const tool = webFetchTool();
  expect((await run(tool, { url: `http://127.0.0.1:${server.port}/` })).text).toBe('Hi\nthere & back');
  expect((await run(tool, { url: `http://127.0.0.1:${server.port}/moved` })).text).toContain('Call WebFetch with that address');
});
