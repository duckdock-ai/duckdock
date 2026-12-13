import { describe, expect, test } from 'bun:test';
import { codeKind, commentLines } from '../src/platform/comments.js';

const script = (code: string) => commentLines(code, 'script');

describe('script comments', () => {
  test('a line comment and a block comment are found on the line they start', () => {
    expect(script('const a = 1;\n// why\nconst b = 2; /* and\nmore */\n')).toEqual([2, 3]);
  });

  test('a documentation block above a function is a comment', () => {
    expect(script('/**\n * Says hello.\n */\nexport function hello() {}\n')).toEqual([1]);
  });

  test('slashes inside quoted text are not comments', () => {
    expect(script("const url = 'https://example.com/a';\nconst b = \"/* not */\";\n")).toEqual([]);
  });

  test('an escaped quote does not end the text early', () => {
    expect(script("const a = 'it\\'s // still text';\n")).toEqual([]);
  });

  test('slashes inside a template literal are text, and code inside ${} is still read', () => {
    expect(script('const a = `http://x/${b}//y`;\n')).toEqual([]);
    expect(script('const a = `x${ b /* hidden */ }y`;\n')).toEqual([1]);
    expect(script('const a = `x${ { k: `//` }.k }y`;\n')).toEqual([]);
  });

  test('a regular expression with slashes or stars is not a comment', () => {
    expect(script('const r = /\\/\\/ x/;\nconst s = /[/*]/g;\nconst t = x.replace(/^\\/+/, "");\n')).toEqual([]);
    expect(script('if (ok) return /a\\/b/.test(s);\n')).toEqual([]);
  });

  test('division is not mistaken for a regular expression that hides a comment', () => {
    expect(script('const half = total / 2; // half\n')).toEqual([1]);
    expect(script('const r = (a / b) / c;\n')).toEqual([]);
  });

  test('closing tags and arrows in JSX are not comments', () => {
    expect(script('const v = <a href="https://x">t</a>;\nconst f = () => <b/>;\n')).toEqual([]);
  });

  test('a shebang line is not a comment', () => {
    expect(script('#!/usr/bin/env node\nconsole.log(1);\n')).toEqual([]);
  });
});

describe('style comments', () => {
  test('every block comment in a style sheet is found', () => {
    expect(commentLines('.a { color: red; }\n/* note */\n.b {}\n/* x */\n', 'style')).toEqual([2, 4]);
  });
});

describe('python comments', () => {
  test('a hash outside text is a comment and a hash inside text is not', () => {
    expect(commentLines('x = 1  # why\ny = "#not"\n', 'python')).toEqual([1]);
  });

  test('a triple-quoted text with a hash inside is not a comment', () => {
    expect(commentLines('s = """\n# inside\n"""\n# outside\n', 'python')).toEqual([4]);
  });
});

describe('code kinds', () => {
  test('the checked files are told apart by extension and other files are skipped', () => {
    expect(['a.ts', 'a.tsx', 'a.mjs', 'a.css', 'a.py', 'a.md', 'a.json'].map(codeKind)).toEqual(['script', 'script', 'script', 'style', 'python', undefined, undefined]);
  });
});
