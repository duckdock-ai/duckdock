import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { buildMap } from '../src/map/mapBuild.js';
import { mapArea, mapExplain, mapSearch } from '../src/map/mapCommands.js';
import { estimateTokens } from '../src/map/budget.js';

const operator: Actor = { kind: 'operator' };
const SMALL_BUDGET = 200;
const repo = mkdtempSync(join(tmpdir(), 'duckdock-map-search-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const files: Record<string, string> = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src', 'test', 'test-d'] }),
  'src/db/store.ts': "export function saveOrder(value: string): string {\n  return value.trim();\n}\n",
  'src/flows/run.ts': "import { saveOrder } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return saveOrder(input);\n}\n",
  'src/flows/other.ts': "export function runFlow(): number {\n  return 1;\n}\n",
  'src/db/ids.ts': "export function newId(): string {\n  return crypto.randomUUID().replaceAll('-', '').slice(0, 24);\n}\n",
  'test-d/store.test-d.ts': "import { saveOrder } from '../src/db/store.js';\n\nexport const typed: string = saveOrder('x');\n",
  'test/store.test.ts': "import { saveOrder } from '../src/db/store.js';\n\nexport function checkSaveOrder(): string {\n  return saveOrder(' a ');\n}\n",
  ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/many/item${i}.ts`, `export function itemNumber${i}(): number {\n  return ${i};\n}\n`])),
};
for (const [path, text] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); }
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const project = createProject({ name: 'Search', repo_path: repo, base_branch: 'main', slots: 1 });
await buildMap(project, false);

test('a search by the exact name puts the declaration first, with its place and why it matched', async () => {
  const found = await run(mapSearch, { project_id: project.id, query: 'saveOrder' }, operator);
  expect(found.hits[0]).toMatchObject({ id: 'src/db/store.ts#saveOrder', where: 'src/db/store.ts:1', area: '·/db', why: 'exact' });
  expect(found.stamp.freshness).toBe('fresh');
});

test('words find a camelCase name, and the code it calls comes as near', async () => {
  const found = await run(mapSearch, { project_id: project.id, query: 'run flow' }, operator);
  expect(found.hits.map((hit) => hit.id)).toContain('src/flows/run.ts#runFlow');
  expect(found.near.map((one) => one.id)).toContain('src/db/store.ts#saveOrder');
});

test('tests come after the code they test unless the words ask for tests', async () => {
  const code = await run(mapSearch, { project_id: project.id, query: 'save order' }, operator);
  expect(code.hits.findIndex((hit) => hit.id.startsWith('test/'))).toBeGreaterThan(code.hits.findIndex((hit) => hit.id === 'src/db/store.ts#saveOrder'));
  const tests = await run(mapSearch, { project_id: project.id, query: 'save order test' }, operator);
  expect(tests.hits[0]?.id.startsWith('test/')).toBe(true);
});

test('an answer stays inside its budget and says how much it left out', async () => {
  const found = await run(mapSearch, { project_id: project.id, query: 'item number', limit: 30, budget: SMALL_BUDGET }, operator);
  expect(estimateTokens(JSON.stringify(found.hits))).toBeLessThanOrEqual(SMALL_BUDGET);
  expect(found.cut).toBeGreaterThan(0);
});

test('explain names who calls a function and the tests that reach it, and where to read', async () => {
  const explained = await run(mapExplain, { project_id: project.id, node: 'src/db/store.ts:saveOrder' }, operator);
  if (!explained.found) throw new Error('saveOrder was not found');
  expect(explained.used_by.map((link) => link.id).sort()).toEqual(['src/flows/run.ts#runFlow', 'test-d/store.test-d.ts#typed', 'test/store.test.ts#checkSaveOrder']);
  expect(explained.tests.sort()).toEqual(['test-d/store.test-d.ts', 'test/store.test.ts']);
  expect(explained.read).toBe('src/db/store.ts:1-3');
});

test('a name two places share is answered with the places to choose from', async () => {
  const explained = await run(mapExplain, { project_id: project.id, node: 'runFlow' }, operator);
  expect(explained.found).toBe(false);
  if (explained.found) return;
  expect(explained.alts.slice(0, 2).map((alt) => alt.id).sort()).toEqual(['src/flows/other.ts#runFlow', 'src/flows/run.ts#runFlow']);
});

test('an area card lists its files, the areas that call into it and its tests', async () => {
  const card = await run(mapArea, { project_id: project.id, area: 'src/db' }, operator);
  if (!('files' in card)) throw new Error('no area card');
  expect(card.files.map((file) => file.path).sort()).toEqual(['src/db/ids.ts', 'src/db/store.ts']);
  expect(card.in.map((crossing) => crossing.area).sort()).toEqual(['test-d/·', 'test/·', '·/flows']);
  expect(card.tests.sort()).toEqual(['test-d/store.test-d.ts', 'test/store.test.ts']);
});

test('words used inside a function find it when its name does not say them', async () => {
  const found = await run(mapSearch, { project_id: project.id, query: 'random uuid slice' }, operator);
  expect(found.hits[0]?.id).toBe('src/db/ids.ts#newId');
});

test('type tests in test-d folders also come after the code', async () => {
  const found = await run(mapSearch, { project_id: project.id, query: 'save order' }, operator);
  expect(found.hits.findIndex((hit) => hit.id.startsWith('test-d/'))).toBeGreaterThan(found.hits.findIndex((hit) => hit.id === 'src/db/store.ts#saveOrder'));
});

test('a count of strong matches gives one for a unique name and says more only when the list is capped', async () => {
  const unique = await run(mapSearch, { project_id: project.id, query: 'itemNumber7', limit: 30, strong: true }, operator);
  expect(unique.hits.map((hit) => hit.id)).toEqual(['src/many/item7.ts#itemNumber7']);
  expect(unique.more).toBe(0);
  const shared = await run(mapSearch, { project_id: project.id, query: 'itemNumber', limit: 30, strong: true }, operator);
  expect(shared.hits).toHaveLength(30);
  expect(shared.more).toBe(0);
  const capped = await run(mapSearch, { project_id: project.id, query: 'itemNumber', limit: 5, strong: true }, operator);
  expect(capped.hits).toHaveLength(5);
  expect(capped.more).toBe(25);
});
