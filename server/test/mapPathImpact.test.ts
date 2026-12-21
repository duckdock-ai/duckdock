import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { buildMap } from '../src/map/mapBuild.js';
import { mapDiff, mapImpact, mapPath, mapSeen } from '../src/map/mapCommands.js';

const operator: Actor = { kind: 'operator' };
const repo = mkdtempSync(join(tmpdir(), 'duckdock-map-path-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const write = (files: Record<string, string>) => { for (const [path, text] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); } };
const commit = (files: Record<string, string>) => { write(files); execSync('git add -A && git -c user.email=t@t -c user.name=t commit -qm change', { cwd: repo }); return execSync('git rev-parse HEAD', { cwd: repo }).toString().trim(); };
const PADDING = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`src/other/p${i}.ts`, `export const p${i} = ${i};\n`]));
write({
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src', 'test'] }),
  'src/db/store.ts': "export function save(value: string): string {\n  return value.trim();\n}\n",
  'src/flows/run.ts': "import { save } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return save(input);\n}\n",
  'src/api/route.ts': "import { runFlow } from '../flows/run.js';\n\nexport function handle(body: string): string {\n  return runFlow(body);\n}\n",
  'test/run.test.ts': "import { runFlow } from '../src/flows/run.js';\n\nexport function checkRun(): string {\n  return runFlow('x');\n}\n",
  ...PADDING,
});
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const first = execSync('git rev-parse HEAD', { cwd: repo }).toString().trim();
const project = createProject({ name: 'Paths', repo_path: repo, base_branch: 'main', slots: 1 });
await buildMap(project, false);

test('a path follows calls in their direction, hop by hop', async () => {
  const path = await run(mapPath, { project_id: project.id, from: 'src/api/route.ts#handle', to: 'src/db/store.ts#save' }, operator);
  if (!path.found) throw new Error('no path');
  expect(path.hops.map((hop) => hop.id)).toEqual(['src/api/route.ts#handle', 'src/flows/run.ts#runFlow', 'src/db/store.ts#save']);
  expect(path.hops[1]).toMatchObject({ edge: 'calls', conf: 'extracted' });
});

test('against the direction there is no path, and the answer says one exists the other way', async () => {
  const path = await run(mapPath, { project_id: project.id, from: 'src/db/store.ts#save', to: 'src/api/route.ts#handle', via: ['calls'] }, operator);
  expect(path.found).toBe(false);
  if (path.found) return;
  expect(path.none.found_ignoring_direction).toBe(2);
});

test('impact walks back to what depends on a function, by area, with the tests and the scope to write', async () => {
  const impact = await run(mapImpact, { project_id: project.id, targets: ['src/db/store.ts#save'] }, operator);
  expect(impact.touches.areas.map((area) => [area.id, area.min_dist])).toEqual([['·/flows', 1], ['·/api', 2]]);
  expect(impact.tests).toEqual(['test/run.test.ts']);
  expect(impact.write_scope_hint).toEqual(['src/db']);
  expect(impact.check_also).toEqual(['·/flows', '·/api']);
});

test('impact asked for drawing lists every dependent by id', async () => {
  const impact = await run(mapImpact, { project_id: project.id, targets: ['src/db/store.ts#save'], ids: true }, operator);
  expect([...(impact.ids ?? [])].sort()).toEqual(['src/api/route.ts#handle', 'src/flows/run.ts#runFlow', 'test/run.test.ts#checkRun']);
  const plain = await run(mapImpact, { project_id: project.id, targets: ['src/db/store.ts#save'] }, operator);
  expect(plain.ids).toBeUndefined();
});

test('a diff since a commit names the declarations added, changed and removed by area', async () => {
  commit({ 'src/db/store.ts': "export function keep(value: string): string {\n  return value;\n}\n", 'src/flows/run.ts': "export function runFlow(input: string): string {\n  return input.toUpperCase();\n}\n" });
  await buildMap(project, false);
  const diff = await run(mapDiff, { project_id: project.id, since: first }, operator);
  expect(diff.files_only).toBe(false);
  expect(diff.commits).toBe(1);
  expect(diff.symbols.added).toEqual(['src/db/store.ts#keep']);
  expect(diff.symbols.removed).toEqual(['src/db/store.ts#save']);
  expect(diff.areas.find((area) => area.id === '·/flows')).toMatchObject({ changed: 1 });
});

test('since a visit shows only what came after the person marked the map seen', async () => {
  await run(mapSeen, { project_id: project.id }, operator);
  commit({ 'src/api/extra.ts': "export function extra(): number {\n  return 1;\n}\n" });
  await buildMap(project, false);
  const diff = await run(mapDiff, { project_id: project.id }, operator);
  expect(diff.commits).toBe(1);
  expect(diff.symbols.added).toEqual(['src/api/extra.ts#extra']);
});

test('a diff asked for drawing lists the changed declarations once, not their files again', async () => {
  const diff = await run(mapDiff, { project_id: project.id, since: first, ids: true }, operator);
  expect([...(diff.ids ?? [])].sort()).toEqual(['src/api/extra.ts#extra', 'src/db/store.ts#keep', 'src/flows/run.ts#runFlow']);
});

test('a diff from before the first build says it knows only files', async () => {
  const other = mkdtempSync(join(tmpdir(), 'duckdock-map-files-only-'));
  try {
    writeFileSync(join(other, 'a.ts'), 'export const a = 1;\n');
    execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm one', { cwd: other });
    const before = execSync('git rev-parse HEAD', { cwd: other }).toString().trim();
    writeFileSync(join(other, 'b.ts'), 'export const b = 2;\n');
    execSync('git add . && git -c user.email=t@t -c user.name=t commit -qm two', { cwd: other });
    const later = createProject({ name: 'Later', repo_path: other, base_branch: 'main', slots: 1 });
    await buildMap(later, false);
    const diff = await run(mapDiff, { project_id: later.id, since: before }, operator);
    expect(diff.files_only).toBe(true);
    expect(diff.files).toBe(1);
    const drawn = await run(mapDiff, { project_id: later.id, since: before, ids: true }, operator);
    expect(drawn.ids).toEqual(['file:b.ts']);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});
