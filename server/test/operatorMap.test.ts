import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '../src/db.js';
import { operatorTools } from '../src/chat/operator.js';
import { buildMap } from '../src/map/mapBuild.js';

const outside = { kind: 'external' as const, name: 'Outside client' };
const repo = mkdtempSync(join(tmpdir(), 'duckdock-operator-map-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
for (const [path, text] of Object.entries({
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src'] }),
  'src/db/store.ts': "export function saveOrder(value: string): string {\n  return value.trim();\n}\n",
  'src/flows/run.ts': "import { saveOrder } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return saveOrder(input);\n}\n",
})) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); }
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const project = createProject({ name: 'Outside map', repo_path: repo, base_branch: 'main', slots: 1 });
await buildMap(project, false);
const tool = (name: string) => { const found = operatorTools.find((one) => one.name === name); if (!found) throw new Error(`no tool ${name}`); return found; };

test('the map tools of the outside connection come from the map commands, named by project instead of by id', () => {
  const names = ['map_status', 'map_search', 'map_area', 'map_explain', 'map_path', 'map_impact', 'map_diff', 'map_tour', 'map_build', 'map_overlap'];
  expect(names.filter((name) => !operatorTools.some((one) => one.name === name))).toEqual([]);
  const search = tool('map_search');
  expect(Object.keys(search.inputSchema.properties ?? {})).toContain('project');
  expect(Object.keys(search.inputSchema.properties ?? {})).not.toContain('project_id');
  expect(search.inputSchema.required).toEqual(['query']);
  expect(names.filter((name) => tool(name).effect !== 'read')).toEqual(['map_build']);
});

test('an outside client finds code by words with the project given by its name, and the answer carries the stamp', async () => {
  const answer = JSON.parse(String(await tool('map_search').run({ project: 'Outside map', query: 'save order' }, outside)));
  expect(answer.hits[0]).toMatchObject({ id: 'src/db/store.ts#saveOrder' });
  expect(answer.stamp.freshness).toBe('fresh');
});

test('a project that does not exist is refused with the projects there are', async () => {
  await expect(Promise.resolve().then(() => tool('map_search').run({ project: 'Nowhere', query: 'save' }, outside))).rejects.toThrow('no project "Nowhere"');
});
