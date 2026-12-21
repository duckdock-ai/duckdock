import { callsBetween, keepTouchedNodes, mapFilesAt, nodesIn, touchedNodes } from '../db.js';
import { forkPointOf, git, type GitProject } from '../platform/git.js';
import { MAP_NODE } from './mapShapes.shared.js';

const OLD_FILE = /^--- a\/(.+)$/;
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/;
const TREE_ENTRY = /^\d+ blob ([0-9a-f]+)\t(.+)$/;
const MAX_WHERE = 5;
const SYMBOLS = 'symbols';
const DEPENDENCY = 'dependency';

interface Span { start: number; end: number }

function spansOf(diff: string): Map<string, Span[]> {
  const spans = new Map<string, Span[]>();
  let file = '';
  for (const line of diff.split('\n')) {
    const named = OLD_FILE.exec(line);
    if (named?.[1]) { file = named[1]; continue; }
    const hunk = HUNK.exec(line);
    if (!hunk || !file) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    spans.set(file, [...(spans.get(file) ?? []), { start, end: start + Math.max(count, 1) - 1 }]);
  }
  return spans;
}

async function sameAsMap(projectId: string, worktree: string, fork: string, files: string[]): Promise<Set<string>> {
  if (!files.length) return new Set();
  const atFork = new Map((await git(worktree, 'ls-tree', fork, '--', ...files)).split('\n').flatMap((line) => { const found = TREE_ENTRY.exec(line); return found?.[1] && found[2] ? [[found[2], found[1]] as const] : []; }));
  return new Set(mapFilesAt(projectId, files).filter((row) => atFork.get(row.path) === row.blob).map((row) => row.path));
}

export async function changedDeclarations(project: GitProject, worktree: string): Promise<string[]> {
  const fork = await forkPointOf(project, worktree);
  const spans = spansOf(await git(worktree, 'diff', '-U0', fork));
  const exact = await sameAsMap(project.id, worktree, fork, [...spans.keys()]);
  return nodesIn(project.id, [...exact]).filter((node) => node.kind === MAP_NODE.symbol && (spans.get(node.file) ?? []).some((span) => span.start <= node.end && span.end >= node.line)).map((node) => node.id);
}

export async function noteChangedDeclarations(project: GitProject, task: { id: string; worktree: string | null }): Promise<void> {
  if (!task.worktree) return;
  keepTouchedNodes(project.id, task.id, await changedDeclarations(project, task.worktree));
}

export interface GraphOverlap { kind: typeof SYMBOLS | typeof DEPENDENCY; where: string[]; strength: number }

export function graphOverlap(projectId: string, a: string, b: string): GraphOverlap | null {
  const mine = touchedNodes(a);
  const theirs = touchedNodes(b);
  if (!mine.length || !theirs.length) return null;
  const theirSet = new Set(theirs);
  const both = mine.filter((id) => theirSet.has(id));
  if (both.length) return { kind: SYMBOLS, where: both.slice(0, MAX_WHERE), strength: Math.min(1, both.length / Math.min(mine.length, theirs.length)) };
  const links = [...callsBetween(projectId, theirs, mine), ...callsBetween(projectId, mine, theirs)];
  if (!links.length) return null;
  const where = [...new Set(links.map((edge) => `${edge.from_id} → ${edge.to_id}`))];
  return { kind: DEPENDENCY, where: where.slice(0, MAX_WHERE), strength: Math.min(1, links.length / Math.min(mine.length, theirs.length)) };
}
