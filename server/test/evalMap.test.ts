import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { BatteryTask } from '../../evals/src/battery/types.js';
import { applyEdits } from '../../evals/src/lib/fixture.js';
import { nothingMade, type GradeContext } from '../../evals/src/lib/grade.js';
import { mapCallsOf, MAP_CASES, suite } from '../../evals/src/map/index.js';
import { scratch } from './kit/temp.js';
import { git } from './kit/git.js';

const FULL = 1;
const HALF = 0.5;
const WITHIN_MS = 30_000;
const root = scratch('eval-map');
const REPOSITORY = resolve(import.meta.dirname, '../..');
const WITHOUT_MAP = 'evals/src/map/without-map.patch';
afterAll(() => rmSync(root, { recursive: true, force: true }));

function treeOf(one: BatteryTask, solved: boolean): string {
  const dir = join(root, one.id, solved ? 'solved' : 'bare');
  const files = one.source && 'files' in one.source ? one.source.files : {};
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); }
  if (solved) applyEdits(dir, one.reference.edits);
  return dir;
}
const contextOf = (checkout: string, given: Partial<GradeContext>): GradeContext => ({ checkout, changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls: null, ...given });

const DECLARED = /export (?:const|function|interface|type) (\w+)/g;
test('every map case is a task whose words name no file and no declaration of its fix', () => {
  const files = suite[0]?.source && 'files' in suite[0].source ? suite[0].source.files : {};
  for (const one of MAP_CASES) {
    const declared = one.places.flatMap((file) => [...(files[file] ?? '').matchAll(DECLARED)].map((found) => found[1] ?? ''));
    const words = new Set(`${one.title} ${one.description}`.split(/[^\w/.]+/));
    const named = [...one.places, ...declared].filter((word) => word && words.has(word));
    expect({ id: one.id, named }).toEqual({ id: one.id, named: [] });
  }
});

test('every grader gives its reference run the full score and an untouched tree less than half', async () => {
  for (const one of suite) {
    const solved = await one.grade(contextOf(treeOf(one, true), one.reference.context));
    const bare = await one.grade(contextOf(treeOf(one, false), {}));
    expect({ id: one.id, score: solved.score, notes: solved.score === FULL ? [] : solved.notes }).toEqual({ id: one.id, score: FULL, notes: [] });
    expect({ id: one.id, below: bare.score < HALF }).toEqual({ id: one.id, below: true });
  }
}, WITHIN_MS);

test('a fix that also touches a file outside its places loses the narrow share, and map calls are counted under any prefix', async () => {
  const [first] = suite;
  if (!first) throw new Error('no map case');
  const wide = await first.grade(contextOf(treeOf(first, true), { changed: [...(first.reference.context.changed ?? []), 'src/ui/labels.ts'] }));
  expect(wide.score).toBeLessThan(FULL);
  expect(mapCallsOf(contextOf('', { tools: { mcp__duckdock__map_search: 2, map_explain: 1, Read: 4 } }))).toBe(3);
}, WITHIN_MS);

test('the patch of the arm without the map applies to this tree, so the A arm can be built from any commit', () => {
  expect(git(REPOSITORY, 'apply', '--check', WITHOUT_MAP)).toBe('');
});
