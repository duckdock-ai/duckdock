import { beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTools } from '../src/agents/adapters/duckdock/fileTools.js';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';
import { patchTool } from '../src/agents/adapters/duckdock/patchTool.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { builtinTools, editsByPatch } from '../src/agents/adapters/duckdock/toolSet.js';
import { fileWriters, guard } from '../src/flows/policy.js';
import { workbench } from '../src/agents/adapters/duckdock/runtime.js';
import type { RunSpec } from '../src/agents/adapters/types.js';

let root = '';
let tools: Map<string, LoopTool>;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'duckdock-patch-'));
  const scope = scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-')));
  tools = new Map([...fileTools(scope), patchTool(scope)].map((t) => [t.name, t]));
});
async function call(name: string, input: Record<string, unknown>): Promise<ToolAnswer> {
  const tool = tools.get(name);
  if (!tool) throw new Error(name);
  return tool.run(tool.input.parse(input), new AbortController().signal);
}
const put = (path: string, text: string) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
const body = (path: string) => readFileSync(join(root, path), 'utf8');
const patch = (...lines: string[]) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');

test('apply_patch adds, changes, moves and deletes files in one call, keeping Windows line ends', async () => {
  put('src/app.ts', 'export function greet() {\r\n  return "Hi";\r\n}\r\n');
  put('old.txt', 'gone\n');
  const answer = await call('apply_patch', { input: patch(
    '*** Add File: docs/new.md', '+# New', '+',
    '*** Update File: src/app.ts', '*** Move to: src/main.ts', '@@ export function greet() {', '-  return "Hi";', '+  return "Hello";',
    '*** Delete File: old.txt',
  ) });
  expect(answer.isError).toBeUndefined();
  expect(body('docs/new.md')).toBe('# New\n\n');
  expect(body('src/main.ts')).toBe('export function greet() {\r\n  return "Hello";\r\n}\r\n');
  expect(existsSync(join(root, 'src/app.ts'))).toBe(false);
  expect(existsSync(join(root, 'old.txt'))).toBe(false);
});

test('apply_patch changes nothing when one part does not apply, and says which lines it missed', async () => {
  put('a.ts', 'one\ntwo\n');
  const answer = await call('apply_patch', { input: patch('*** Add File: b.ts', '+x', '*** Update File: a.ts', '@@', '-three', '+3') });
  expect(answer.isError).toBe(true);
  expect(answer.text).toContain('These lines were not found in a.ts:\nthree');
  expect(existsSync(join(root, 'b.ts'))).toBe(false);
  expect((await call('apply_patch', { input: 'not a patch' })).text).toContain('*** Begin Patch');
});

test('apply_patch finds lines that differ only in spaces and keeps the end of the file', async () => {
  put('s.py', 'def f():\n    x = 1   \n    return x\n');
  await call('apply_patch', { input: patch('*** Update File: s.py', '@@ def f():', '-    x = 1', '+    x = 2', '     return x', '*** End of File') });
  expect(body('s.py')).toBe('def f():\n    x = 2\n    return x\n');
});

test('MultiEdit makes every edit or none', async () => {
  put('m.ts', 'a = 1;\nb = 2;\n');
  await call('Read', { file_path: 'm.ts' });
  expect((await call('MultiEdit', { file_path: 'm.ts', edits: [{ old_string: 'a = 1', new_string: 'a = 10' }, { old_string: 'zzz', new_string: 'y' }] })).text).toContain('Edit 2 of 2');
  expect(body('m.ts')).toBe('a = 1;\nb = 2;\n');
  expect((await call('MultiEdit', { file_path: 'm.ts', edits: [{ old_string: 'a = 1', new_string: 'a = 10' }, { old_string: 'a = 10;\nb', new_string: 'a = 10;\nc' }] })).isError).toBeUndefined();
  expect(body('m.ts')).toBe('a = 10;\nc = 2;\n');
});

test('GPT models edit with apply_patch and the rest with Edit and Write', () => {
  expect([editsByPatch('gpt-5.1-codex'), editsByPatch('openai/gpt-5'), editsByPatch('gpt-4.1'), editsByPatch('gpt-oss-120b'), editsByPatch('claude-sonnet-4-5')]).toEqual([true, true, false, false, false]);
  const place = { scope: scopeOf(root, [], root), env: {}, isolation: null, proxy: null };
  const names = (model: string) => builtinTools(place, model).tools.map((t) => t.name);
  expect(names('gpt-5')).toContain('apply_patch');
  expect(names('gpt-5')).not.toContain('Edit');
  expect(names('claude-opus-4-1')).toContain('Edit');
  expect(names('claude-opus-4-1')).not.toContain('apply_patch');
});

test('the guard checks every path of a patch and refuses it in a read-only run', () => {
  const at = { cwd: root, readOnly: false, hosts: null };
  expect(guard(at, 'apply_patch', { input: patch('*** Update File: src/a.ts', '@@', '-a', '+b') }).allow).toBe(true);
  expect(guard(at, 'apply_patch', { input: patch('*** Add File: ok.ts', '+x', '*** Add File: .env', '+SECRET=1') }).allow).toBe(false);
  expect(guard(at, 'apply_patch', { input: patch('*** Update File: a.ts', '*** Move to: ../outside.ts', '@@', '-a', '+b') }).allow).toBe(false);
  expect(guard({ ...at, readOnly: true }, 'apply_patch', { input: patch('*** Add File: ok.ts', '+x') }).allow).toBe(false);
});

test('an agent cannot write git data however the name is spelled', () => {
  const at = { cwd: root, readOnly: false, hosts: null };
  for (const path of ['.git/config', '.GIT/config', '.Git/hooks/pre-commit', 'sub/.git/config', '.git']) expect(guard(at, 'Write', { file_path: path, content: 'x' }).allow).toBe(false);
  expect(guard(at, 'Write', { file_path: 'docs/gitignore-notes.md', content: 'x' }).allow).toBe(true);
});

test('a run of the DuckDock runtime is not offered the tools it is given without', async () => {
  const listed = async (model: string, withoutTools?: string[]) => {
    const spec: RunSpec = { cwd: root, prompt: 'look', systemPrompt: 's', model, maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), ...(withoutTools ? { withoutTools } : {}) };
    const bench = await workbench(spec);
    await bench.close();
    return bench.tools.map((t) => t.name);
  };
  for (const model of ['gpt-5', 'claude-opus-4-1']) {
    const reading = await listed(model, fileWriters());
    expect(reading.filter((name) => fileWriters().includes(name))).toEqual([]);
    expect(reading).toEqual(expect.arrayContaining(['Read', 'Grep', 'Glob', 'Bash']));
    expect((await listed(model)).some((name) => fileWriters().includes(name))).toBe(true);
  }
});
