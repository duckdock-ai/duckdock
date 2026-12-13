import { expect, test } from 'bun:test';
import { filePlace, foundFiles, looksLikeFile, matchingFiles } from '../src/projects/fileLinks.shared.js';

const FILES = ['README.md', 'server/src/index.ts', 'server/src/plugins/ui.shared.ts', 'web/src/plugins/registry.ts', 'web/src/plugins/index.ts', 'web/src/shell/App.tsx'];

test('a reference names a file and the lines in every form agents write', () => {
  expect(filePlace('web/src/shell/App.tsx')).toEqual({ path: 'web/src/shell/App.tsx', from: 0, to: 0 });
  expect(filePlace('./App.tsx:42')).toEqual({ path: 'App.tsx', from: 42, to: 42 });
  expect(filePlace('App.tsx:42-50')).toEqual({ path: 'App.tsx', from: 42, to: 50 });
  expect(filePlace('App.tsx:42:7')).toEqual({ path: 'App.tsx', from: 42, to: 42 });
  expect(filePlace('App.tsx#L10-L20')).toEqual({ path: 'App.tsx', from: 10, to: 20 });
});

test('code, commands, addresses and folders are not taken for files', () => {
  for (const yes of ['server/src/index.ts', 'App.tsx:12', 'web/src/plugins', 'Makefile', 'docs/architecture.md#L5']) expect(looksLikeFile(yes)).toBe(true);
  for (const no of ['const a = 1', 'bun run check', 'https://example.com/a.ts', 'useState', 'a|b', '*.ts', 'src/', '42']) expect(looksLikeFile(no)).toBe(false);
});

test('a short path is found by its ending; an exact path wins; a name in several folders gives them all', () => {
  expect(matchingFiles(FILES, 'server/src/index.ts')).toEqual(['server/src/index.ts']);
  expect(matchingFiles(FILES, 'plugins/registry.ts')).toEqual(['web/src/plugins/registry.ts']);
  expect(matchingFiles(FILES, 'index.ts')).toEqual(['server/src/index.ts', 'web/src/plugins/index.ts']);
  expect(matchingFiles(FILES, 'missing.ts')).toEqual([]);
});

test('quick search puts a match in the file name before a match in the folder', () => {
  expect(foundFiles(FILES, 'reg')[0]).toBe('web/src/plugins/registry.ts');
  expect(foundFiles(FILES, 'plugins ui')).toEqual(['server/src/plugins/ui.shared.ts']);
  expect(foundFiles(FILES, '')).toEqual([]);
});
