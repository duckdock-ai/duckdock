import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { searchTools } from '../src/agents/adapters/duckdock/searchTools.js';
import { locateRipgrep } from '../src/agents/adapters/duckdock/ripgrep.js';

const FOLDERS = 5;
const FILES_PER_FOLDER = 20;
const FILE_LINES = 4000;
const PING_LIMIT_MS = 250;
const LARGE_SEARCH_WITHIN_MS = 30_000;
const ONE_FILE_LINES = 120_000;
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('pong') });
afterAll(() => server.stop(true));

function bigRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'duckdock-big-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const body = Array.from({ length: FILE_LINES }, (_, i) => `const value${i} = compute(${i}, "padding padding padding padding");`).join('\n');
  for (let f = 0; f < FOLDERS; f += 1) {
    mkdirSync(join(root, `pkg${f}`));
    for (let n = 0; n < FILES_PER_FOLDER; n += 1) writeFileSync(join(root, `pkg${f}`, `file${n}.ts`), `${body}\nneedle_${f}_${n}\n`);
  }
  return root;
}

const run = (tool: LoopTool | undefined, input: Record<string, unknown>): Promise<ToolAnswer> => {
  if (!tool) throw new Error('missing tool');
  return Promise.resolve(tool.run(tool.input.parse(input), new AbortController().signal));
};

function smallRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'duckdock-small-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'dist'));
  writeFileSync(join(root, '.gitignore'), 'dist/\n');
  writeFileSync(join(root, 'src', 'a.ts'), 'one\nanswer = 1\ntwo\nthree\nfour\nfive\nanswer = 2\nsix\n');
  writeFileSync(join(root, 'src', 'b.ts'), 'start {\n  inside\n}\n');
  writeFileSync(join(root, 'dist', 'a.ts'), 'answer = 3\n');
  return root;
}

const NO_RIPGREP = async () => null;
const bothWays = [['ripgrep', undefined], ['the plain scan', NO_RIPGREP]] as const;

for (const [way, find] of bothWays) {
  test(`a search through ${way} over a large repository leaves the server free to answer while it runs`, async () => {
    const root = bigRepo();
    const grep = searchTools(scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), find).find((t) => t.name === 'Grep');
    let done = false;
    const searching = run(grep, { pattern: '\\w*\\s*\\w*needle_\\d+_\\d+', output_mode: 'count' }).finally(() => { done = true; });
    const waits: number[] = [];
    while (!done) {
      const sent = performance.now();
      await fetch(`http://127.0.0.1:${server.port}/`);
      waits.push(performance.now() - sent);
    }
    const answer = await searching;
    expect(answer.text.split('\n')[0]).toMatch(/^pkg\d+\/file\d+\.ts:1$/);
    expect(Math.max(...waits)).toBeLessThan(PING_LIMIT_MS);
  }, LARGE_SEARCH_WITHIN_MS);
}

for (const [way, find] of bothWays) {
  test(`Grep through ${way} shows context, spans lines, pages with offset and agrees on the format`, async () => {
    const root = smallRepo();
    const tools = searchTools(scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), find);
    const grep = tools.find((t) => t.name === 'Grep');
    expect((await run(grep, { pattern: 'answer', output_mode: 'content', '-B': 1 })).text).toBe('src/a.ts-1-one\nsrc/a.ts:2:answer = 1\n--\nsrc/a.ts-6-five\nsrc/a.ts:7:answer = 2');
    expect((await run(grep, { pattern: 'answer', output_mode: 'content', head_limit: 1 })).text).toBe('src/a.ts:2:answer = 1\n(More results not shown; go on with offset 1, or narrow the search.)');
    expect((await run(grep, { pattern: 'answer', output_mode: 'content', offset: 1 })).text).toBe('src/a.ts:7:answer = 2');
    expect((await run(grep, { pattern: 'start \\{.*\\}', multiline: true, output_mode: 'content' })).text).toBe('src/b.ts:1:start {\nsrc/b.ts:2:  inside\nsrc/b.ts:3:}');
    expect((await run(grep, { pattern: 'answer', output_mode: 'count' })).text).toBe('src/a.ts:2');
    expect((await run(grep, { pattern: 'answer', path: 'src/a.ts' })).text).toBe('src/a.ts');
    expect((await run(grep, { pattern: '(' })).isError).toBe(true);
    expect((await run(tools.find((t) => t.name === 'Glob'), { pattern: 'src/*.ts' })).text.split('\n').sort()).toEqual(['src/a.ts', 'src/b.ts']);
  });
}

test('ripgrep is taken only from PATH, never from the Claude Code binary, and without it the plain scan answers', async () => {
  expect(await locateRipgrep('')).toBeNull();
  const own = Bun.which('rg');
  if (own) expect(await locateRipgrep(process.env.PATH ?? '')).toEqual({ file: own, argv0: 'rg' });
  const root = smallRepo();
  const grep = searchTools(scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), () => locateRipgrep('')).find((t) => t.name === 'Grep');
  expect((await run(grep, { pattern: 'answer', output_mode: 'count' })).text).toBe('src/a.ts:2');
});

test('the plain scan keeps answering inside one large file, not only between files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'duckdock-one-big-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const line = 'const value = compute(1, "padding padding padding padding padding");';
  writeFileSync(join(root, 'big.ts'), `${Array.from({ length: ONE_FILE_LINES }, () => line).join('\n')}\nneedle_0_0\n`);
  const grep = searchTools(scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), NO_RIPGREP).find((t) => t.name === 'Grep');
  let done = false;
  const searching = run(grep, { pattern: '\\w*\\s*\\w*needle_\\d+_\\d+', output_mode: 'count' }).finally(() => { done = true; });
  const waits: number[] = [];
  while (!done) {
    const sent = performance.now();
    await fetch(`http://127.0.0.1:${server.port}/`);
    waits.push(performance.now() - sent);
  }
  expect((await searching).text).toBe('big.ts:1');
  expect(Math.max(...waits)).toBeLessThan(PING_LIMIT_MS);
}, LARGE_SEARCH_WITHIN_MS);
