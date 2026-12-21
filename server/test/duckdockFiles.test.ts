import { beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTools } from '../src/agents/adapters/duckdock/fileTools.js';
import type { LoopTool, ToolAnswer } from '../src/agents/adapters/duckdock/loop.js';
import { scopeOf, type Scope } from '../src/agents/adapters/duckdock/scope.js';
import { searchTools } from '../src/agents/adapters/duckdock/searchTools.js';

let root = '';
let scope: Scope;
let tools: Map<string, LoopTool>;
const LATER_S = 2_000_000_000;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'duckdock-files-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  scope = scopeOf(root, [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-')));
  tools = new Map([...fileTools(scope), ...searchTools(scope)].map((t) => [t.name, t]));
});

async function call(name: string, input: Record<string, unknown>): Promise<ToolAnswer> {
  const tool = tools.get(name);
  if (!tool) throw new Error(name);
  return tool.run(tool.input.parse(input), new AbortController().signal);
}
const put = (path: string, text: string) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
const body = (path: string) => readFileSync(join(root, path), 'utf8');

test('Read takes offset 0 as the start of the file, as Claude Code does, so a small model that counts from 0 reads the file', async () => {
  put('a.txt', 'one\ntwo\nthree');
  expect((await call('Read', { file_path: 'a.txt', offset: 0, limit: 2000 })).text).toBe('1\tone\n2\ttwo\n3\tthree');
});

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

test('Edit that tolerates trailing spaces keeps the line end of the text it replaced', async () => {
  put('t.ts', 'keep();   \nend\n');
  await call('Read', { file_path: 't.ts' });
  expect((await call('Edit', { file_path: 't.ts', old_string: 'keep();\n', new_string: 'kept();\n' })).isError).toBeUndefined();
  expect(body('t.ts')).toBe('kept();\nend\n');
});

test('Edit finds a block copied with other indentation and gives the new text the file\'s indentation', async () => {
  put('i.ts', 'class A {\n    run() {\n      return 1;\n    }\n}\n');
  await call('Read', { file_path: 'i.ts' });
  expect((await call('Edit', { file_path: 'i.ts', old_string: 'run() {\n  return 1;\n}', new_string: 'run() {\n  return 2;\n}' })).isError).toBeUndefined();
  expect(body('i.ts')).toBe('class A {\n    run() {\n      return 2;\n    }\n}\n');
});

test('Edit matches lines whose spaces differ on both ends', async () => {
  put('l.ts', 'if (x) {\n\t  call( a );\n}\n');
  await call('Read', { file_path: 'l.ts' });
  expect((await call('Edit', { file_path: 'l.ts', old_string: 'if (x) {\n  call( a );  \n }', new_string: 'if (y) {}' })).isError).toBeUndefined();
  expect(body('l.ts')).toBe('if (y) {}\n');
});

test('a missed Edit shows the closest lines of the file, or says the change is already there', async () => {
  put('m.ts', 'function total(items) {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n}\n');
  await call('Read', { file_path: 'm.ts' });
  const missed = await call('Edit', { file_path: 'm.ts', old_string: 'let sum = 0;\nfor (const item of items) sum += item.cost;\nreturn sum;', new_string: 'return 0;' });
  expect(missed.isError).toBe(true);
  expect(missed.text).toContain('The closest lines in the file:\n2:   let sum = 0;\n3:   for (const item of items) sum += item.price;\n4:   return sum;');
  const applied = await call('Edit', { file_path: 'm.ts', old_string: 'sum += item.cost', new_string: 'for (const item of items) sum += item.price;' });
  expect(applied.text).toContain('already in the file');
});

test('Write keeps the Windows line ends of the file it replaces', async () => {
  put('c.txt', 'one\r\ntwo\r\n');
  await call('Read', { file_path: 'c.txt' });
  await call('Write', { file_path: 'c.txt', content: 'uno\ndos\n' });
  expect(body('c.txt')).toBe('uno\r\ndos\r\n');
});
