import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { codeKind, commentLines } from '../platform/comments.js';
import { git, stageAll } from '../platform/git.js';
import type { Project } from '../db.js';

const OLD_NAME = /^--- /;
const NEW_NAME = /^\+\+\+ b\/(.+)$/;
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

function addedLines(diff: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>();
  let lines: Set<number> | undefined;
  let before = '';
  for (const line of diff.split('\n')) {
    const name = OLD_NAME.test(before) ? NEW_NAME.exec(line)?.[1] : undefined;
    const hunk = HUNK.exec(line);
    if (name) { lines = new Set(); added.set(name, lines); }
    else if (hunk && lines) {
      const first = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let n = first; n < first + count; n++) lines.add(n);
    }
    before = line;
  }
  return added;
}

export async function addedComments(project: Project, worktree: string): Promise<string[]> {
  const base = await stageAll(project, worktree);
  const diff = await git(worktree, 'diff', '--cached', '--unified=0', '--no-color', base);
  const found: string[] = [];
  for (const [name, lines] of addedLines(diff)) {
    const kind = codeKind(name);
    if (!kind) continue;
    const code = await readFile(join(worktree, name), 'utf8').catch(() => '');
    for (const n of commentLines(code, kind)) if (lines.has(n)) found.push(`${name}:${n}`);
  }
  return found;
}
