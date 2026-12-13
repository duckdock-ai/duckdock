import { beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTools } from '../src/agents/adapters/duckdock/fileTools.js';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';
import { scopeOf, type Scope } from '../src/agents/adapters/duckdock/scope.js';

let root = '';
let scope: Scope;
let tools: Map<string, LoopTool>;
const LATER_S = 2_000_000_000;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'duckdock-files-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  scope = scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-')));
  tools = new Map(fileTools(scope).map((t) => [t.name, t]));
});

async function call(name: string, input: Record<string, unknown>): Promise<ToolAnswer> {
  const tool = tools.get(name);
  if (!tool) throw new Error(name);
  return tool.run(tool.input.parse(input), new AbortController().signal);
}
const put = (path: string, text: string) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
const body = (path: string) => readFileSync(join(root, path), 'utf8');

test('Read numbers the lines, pages with an offset, lists a folder and refuses what lies outside the working copy', async () => {
  put('a.txt', 'one\ntwo\nthree');
  expect((await call('Read', { file_path: 'a.txt' })).text).toBe('1\tone\n2\ttwo\n3\tthree');
  const part = await call('Read', { file_path: 'a.txt', offset: 2, limit: 1 });
  expect(part.text).toContain('2\ttwo');
  expect(part.text).toContain('Read on with offset 3');
  put('src/b.ts', 'x');
  expect((await call('Read', { file_path: '.' })).text).toContain('src/');
  await expect(call('Read', { file_path: '../outside.txt' })).rejects.toThrow('outside the working copy');
  await expect(call('Read', { file_path: '/etc/hosts' })).rejects.toThrow('outside the working copy');
  symlinkSync('/etc', join(root, 'etc-link'));
  await expect(call('Read', { file_path: 'etc-link/hosts' })).rejects.toThrow('outside the working copy');
});

test('Write creates files, but changes an existing one only after it was read and while it is unchanged', async () => {
  expect((await call('Write', { file_path: 'new/file.ts', content: 'a\nb' })).text).toBe('Wrote 2 lines to new/file.ts.');
  put('old.ts', 'before');
  expect(await call('Write', { file_path: 'old.ts', content: 'after' })).toEqual({ text: 'Read old.ts before changing it.', isError: true });
  await call('Read', { file_path: 'old.ts' });
  utimesSync(join(root, 'old.ts'), LATER_S, LATER_S);
  expect((await call('Write', { file_path: 'old.ts', content: 'after' })).text).toContain('changed since you read it');
  await call('Read', { file_path: 'old.ts' });
  expect((await call('Write', { file_path: 'old.ts', content: 'after' })).isError).toBeUndefined();
  expect(body('old.ts')).toBe('after');
});

test('Edit replaces exactly one place, or all with replace_all, and tolerates quotes and trailing spaces', async () => {
  put('e.ts', 'let a = 1;\nlet a = 1;\nconst s = “hi”;\nkeep();   \nend\n');
  await call('Read', { file_path: 'e.ts' });
  expect((await call('Edit', { file_path: 'e.ts', old_string: 'let a = 1;', new_string: 'let b = 2;' })).text).toContain('matches 2 places');
  expect((await call('Edit', { file_path: 'e.ts', old_string: 'let a = 1;', new_string: 'let b = 2;', replace_all: true })).text).toContain('2 places');
  expect((await call('Edit', { file_path: 'e.ts', old_string: 'const s = "hi";', new_string: 'const s = "yo";' })).isError).toBeUndefined();
  expect((await call('Edit', { file_path: 'e.ts', old_string: 'keep();\nend', new_string: 'kept();\nend' })).isError).toBeUndefined();
  expect(body('e.ts')).toBe('let b = 2;\nlet b = 2;\nconst s = "yo";\nkept();\nend\n');
  expect((await call('Edit', { file_path: 'e.ts', old_string: 'missing', new_string: 'x' })).text).toContain('was not found');
});

test('Edit keeps Windows line ends and refuses a file it did not read', async () => {
  put('w.txt', 'one\r\ntwo\r\n');
  expect((await call('Edit', { file_path: 'w.txt', old_string: 'one', new_string: 'uno' })).text).toBe('Read w.txt before changing it.');
  await call('Read', { file_path: 'w.txt' });
  await call('Edit', { file_path: 'w.txt', old_string: 'one\ntwo', new_string: 'uno\ndos' });
  expect(body('w.txt')).toBe('uno\r\ndos\r\n');
});

test('Glob and Grep search the files git sees, and Grep says when a pattern is broken', async () => {
  put('.gitignore', 'dist/\n');
  put('src/a.ts', 'export const answer = 42;\n');
  put('src/b.ts', 'const other = 1;\n');
  put('dist/a.ts', 'export const answer = 42;\n');
  expect((await call('Glob', { pattern: '**/*.ts' })).text.split('\n').sort()).toEqual(['src/a.ts', 'src/b.ts']);
  expect((await call('Grep', { pattern: 'answer' })).text).toBe('src/a.ts');
  expect((await call('Grep', { pattern: 'ANSWER', case_insensitive: true, output_mode: 'content' })).text).toBe('src/a.ts:1:export const answer = 42;');
  expect((await call('Grep', { pattern: 'const', glob: '*.ts', output_mode: 'count' })).text.split('\n').sort()).toEqual(['src/a.ts:1', 'src/b.ts:1']);
  expect((await call('Grep', { pattern: '(' })).isError).toBe(true);
});
