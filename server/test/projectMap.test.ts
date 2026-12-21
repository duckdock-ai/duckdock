import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, mapEdgesOf, mapNodesOf, mapStateOf, type Project } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { mapChanges } from '../src/db/schema/index.js';
import { run, type Actor } from '../src/platform/command.js';
import { announce } from '../src/platform/lifecycle.js';
import { buildMap } from '../src/map/mapBuild.js';
import { mapStatus, projectCodeWhole } from '../src/map/mapCommands.js';
import { runMapPass, startMapUpdates } from '../src/map/mapQueue.js';
import { onAnnounced } from '../src/platform/bus.js';
import { classifyUpdate } from '../src/map/changeClassifier.js';
import { compareFingerprints, contentFingerprint, type FileFingerprint } from '../src/map/fingerprint.js';
import { BASE_MOVE, MAP_STATUS, PASS } from '../src/map/mapShapes.shared.js';

const EVENT_WAIT_MS = 30_000;
const POLL_MS = 100;
const operator: Actor = { kind: 'operator' };
const folders: string[] = [];
afterAll(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src'] });
const STORE = "export function save(value: string): string {\n  return value.trim();\n}\n";
const PADDING = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`src/other/p${i}.ts`, `export const p${i} = ${i};\n`]));
const FLOW = "import { save } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return save(input);\n}\n";

function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-map-'));
  folders.push(repo);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
  return repo;
}

function commit(repo: string, files: Record<string, string | null>): void {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) { rmSync(join(repo, path)); continue; }
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  execSync('git add -A && git -c user.email=t@t -c user.name=t commit -qm change', { cwd: repo });
}

const projectOn = (repo: string): Project => createProject({ name: 'Map', repo_path: repo, base_branch: 'main', slots: 1 });
const edgesOf = (project: Project) => mapEdgesOf(project.id).map((edge) => `${edge.kind} ${edge.from_id} -> ${edge.to_id}`).sort();
const changesOf = (project: Project) => orm.select().from(mapChanges).all().filter((row) => row.project_id === project.id).map((row) => `${row.change} ${row.node_id}`).sort();

test('the first build reads the base branch: declarations, calls between them and imports between files', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW, 'README.md': '# map\n' });
  const project = projectOn(repo);
  expect(await buildMap(project, false)).toBe(PASS.full);
  expect(mapStateOf(project.id)?.status).toBe(MAP_STATUS.ready);
  expect(mapNodesOf(project.id).map((node) => node.id).sort()).toEqual(['file:README.md', 'file:src/db/store.ts', 'file:src/flows/run.ts', 'file:tsconfig.json', 'src/db/store.ts#save', 'src/flows/run.ts#runFlow']);
  expect(edgesOf(project)).toEqual(['calls src/flows/run.ts#runFlow -> src/db/store.ts#save', 'imports file:src/flows/run.ts -> file:src/db/store.ts']);
});

test('edits that are not committed to the base branch stay out of the map, and an unchanged base is skipped', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE });
  const project = projectOn(repo);
  await buildMap(project, false);
  writeFileSync(join(repo, 'src/db/store.ts'), `${STORE}export function draft(): void {}\n`);
  expect(await buildMap(project, false)).toBe(PASS.skip);
  expect(mapNodesOf(project.id).some((node) => node.name === 'draft')).toBe(false);
});

test('a change to a body is a content change: the declaration is marked changed, its callers keep their links', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW, ...PADDING });
  const project = projectOn(repo);
  await buildMap(project, false);
  commit(repo, { 'src/db/store.ts': STORE.replace('value.trim()', 'value.trim().toLowerCase()') });
  expect(await buildMap(project, false)).toBe(PASS.partial);
  expect(mapStateOf(project.id)?.reason).toContain('1 content changes');
  expect(changesOf(project)).toEqual(['changed src/db/store.ts#save']);
  expect(edgesOf(project)).toContain('calls src/flows/run.ts#runFlow -> src/db/store.ts#save');
});

test('a renamed export reads its unchanged callers again, and the result equals a full build', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW, ...PADDING });
  const project = projectOn(repo);
  await buildMap(project, false);
  commit(repo, { 'src/db/store.ts': `${STORE.replace('save', 'keep')}export { keep as save };\n` });
  expect(await buildMap(project, false)).toBe(PASS.partial);
  const incremental = edgesOf(project);
  expect(incremental).toContain('calls src/flows/run.ts#runFlow -> src/db/store.ts#keep');
  expect(changesOf(project)).toEqual(['added src/db/store.ts#keep', 'removed src/db/store.ts#save']);
  await buildMap(project, true);
  expect(edgesOf(project)).toEqual(incremental);
});

test('a deleted file takes its declarations and every link to them away', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW, ...PADDING });
  const project = projectOn(repo);
  await buildMap(project, false);
  commit(repo, { 'src/db/store.ts': null });
  await buildMap(project, false);
  expect(mapNodesOf(project.id).some((node) => node.file === 'src/db/store.ts')).toBe(false);
  expect(edgesOf(project).filter((edge) => edge.includes('store.ts'))).toEqual([]);
});

test('more than thirty changed files make a full update, as the classifier decides', () => {
  const files = Array.from({ length: 31 }, (_, i) => `src/a/f${i}.ts`);
  const decision = classifyUpdate({ fileChanges: [], newFiles: [], deletedFiles: [], structurallyChangedFiles: files, contentChangedFiles: [], unchangedFiles: [] }, 1000, files, files);
  expect(decision.action).toBe(PASS.full);
  const few = classifyUpdate({ fileChanges: [], newFiles: ['lib/new.ts'], deletedFiles: [], structurallyChangedFiles: [], contentChangedFiles: [], unchangedFiles: [] }, 1000, ['src/a.ts'], ['src/a.ts', 'lib/new.ts']);
  expect(few.action).toBe(PASS.architecture);
});

test('a file without a structural reading counts any change as structural', () => {
  const before: FileFingerprint = contentFingerprint('notes.txt', 'one');
  expect(compareFingerprints(before, contentFingerprint('notes.txt', 'two')).changeLevel).toBe('STRUCTURAL');
  expect(compareFingerprints(before, contentFingerprint('notes.txt', 'one')).changeLevel).toBe('NONE');
});

test('map.status says which commit the map shows and how far the base branch moved since', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE });
  const project = projectOn(repo);
  await buildMap(project, false);
  commit(repo, { 'src/db/extra.ts': 'export const extra = 1;\n' });
  const status = await run(mapStatus, { project_id: project.id }, operator);
  expect(status.stamp.behind).toBe(1);
  expect(status.stamp.freshness).toBe('behind');
  expect(status.state).toBe(MAP_STATUS.ready);
});

test('the project map for the interface is built on first ask and read from the stored map', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW });
  const project = projectOn(repo);
  const graph = await run(projectCodeWhole, { project_id: project.id }, operator);
  expect(graph.units.map((unit) => unit.id).sort()).toEqual(['src/db/store.ts#save', 'src/flows/run.ts#runFlow']);
  expect(graph.uses).toEqual([{ from: 'src/flows/run.ts#runFlow', to: 'src/db/store.ts#save' }]);
});

test('a merge into the base branch updates the map without anyone asking', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE });
  const project = projectOn(repo);
  await buildMap(project, false);
  startMapUpdates();
  commit(repo, { 'src/db/extra.ts': 'export function extra(): number {\n  return 1;\n}\n' });
  announce('baseMoved', { projectId: project.id, by: BASE_MOVE.merge });
  const until = Date.now() + EVENT_WAIT_MS;
  while (Date.now() < until && !mapNodesOf(project.id).some((node) => node.name === 'extra')) await Bun.sleep(POLL_MS);
  expect(mapNodesOf(project.id).some((node) => node.name === 'extra')).toBe(true);
}, EVENT_WAIT_MS + EVENT_WAIT_MS);

test('a map pass tells the interface when it starts and when it is done', async () => {
  const repo = repoWith({ 'tsconfig.json': TSCONFIG, 'src/db/store.ts': STORE });
  const project = projectOn(repo);
  const seen: string[] = [];
  const stop = onAnnounced({ map: (event) => { if (event.project_id === project.id) seen.push(event.type); } });
  await runMapPass(project.id);
  stop();
  expect(seen.length).toBeGreaterThanOrEqual(2);
});
