import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, getMemory, saveMemory, setPageData } from '../src/db.js';
import { actorKey, run, type Actor } from '../src/platform/command.js';
import { lastUndoable, rowsOf } from '../src/db/changes.js';
import { runMapPass } from '../src/map/mapQueue.js';
import { mapDiagram, mapFlows } from '../src/map/mapCommands.js';
import { parseDiagram } from '../src/knowledge/diagram.shared.js';

const operator: Actor = { kind: 'operator' };
const repo = mkdtempSync(join(tmpdir(), 'duckdock-map-diagram-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const write = (files: Record<string, string>) => { for (const [path, text] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); } };
write({
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src'] }),
  'src/db/store.ts': "export function saveOrder(value: string): string {\n  return value.trim();\n}\n",
  'src/flows/run.ts': "import { saveOrder } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return saveOrder(input);\n}\n",
  'src/cli/main.ts': "import { runFlow } from '../flows/run.js';\n\nexport function main(args: string[]): string {\n  return runFlow(args.join(' '));\n}\n",
});
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const project = createProject({ name: 'Diagram', repo_path: repo, base_branch: 'main', slots: 1 });
await runMapPass(project.id);

const bodyOf = (id: string) => parseDiagram(getMemory(id)?.body ?? '');

test('the areas of the map become a diagram page with their uses, saying it is built from the code', async () => {
  const drawn = await run(mapDiagram, { project_id: project.id, kind: 'areas' }, operator);
  const diagram = bodyOf(drawn.page_id);
  expect(diagram.items.filter((item) => item.kind === 'block').map((item) => item.title).sort()).toEqual(['cli', 'db', 'flows']);
  expect(diagram.links).toHaveLength(2);
  expect(diagram.items.find((item) => item.kind === 'note')?.title).toContain('redrawn when the map updates');
});

test('a flow starts at an entry point and follows what it calls', async () => {
  const flows = await run(mapFlows, { project_id: project.id }, operator);
  expect(flows.flows[0]).toMatchObject({ id: 'src/cli/main.ts#main', steps: 3 });
  const drawn = await run(mapDiagram, { project_id: project.id, kind: 'flow', target: 'src/cli/main.ts#main' }, operator);
  expect(bodyOf(drawn.page_id).items.filter((item) => item.kind === 'block').map((item) => item.title).sort()).toEqual(['1. main', '2. runFlow', '3. saveOrder']);
});

test('an update of the map redraws the page and keeps the positions a person gave its boxes', async () => {
  const drawn = await run(mapDiagram, { project_id: project.id, kind: 'area', target: '·/flows' }, operator);
  setPageData(drawn.page_id, { layout: '{"moved":true}' });
  write({ 'src/flows/more.ts': "import { saveOrder } from '../db/store.js';\n\nexport function moreFlow(input: string): string {\n  return saveOrder(input + '!');\n}\n" });
  execSync('git add -A && git -c user.email=t@t -c user.name=t commit -qm more', { cwd: repo });
  await runMapPass(project.id);
  expect(bodyOf(drawn.page_id).items.map((item) => item.title)).toContain('more.ts');
  expect(getMemory(drawn.page_id)?.layout).toBe('{"moved":true}');
});

test('a part that is not in the map is not drawn', async () => {
  await expect(run(mapDiagram, { project_id: project.id, kind: 'area', target: 'nowhere' }, operator)).rejects.toThrow('Nothing named');
});

test('drawing a page again is DuckDock redrawing it: the person gets no undo for it', async () => {
  const first = await run(mapDiagram, { project_id: project.id, kind: 'groups' }, operator);
  const created = lastUndoable(actorKey(operator));
  expect(rowsOf(created ?? { rows: '[]' }).some((row) => JSON.stringify(row.key).includes(first.page_id))).toBe(true);
  const page = getMemory(first.page_id);
  if (page) saveMemory({ id: page.id, project_id: project.id, kind: 'diagram', title: page.title, body: 'block [x] Moved by hand', author: 'someone', origin: 'person' });
  await run(mapDiagram, { project_id: project.id, kind: 'groups' }, operator);
  expect(getMemory(first.page_id)?.body).not.toContain('Moved by hand');
  expect(lastUndoable(actorKey(operator))?.id).toBe(created?.id);
});
