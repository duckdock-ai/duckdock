import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConnection, createProject, deleteConnection, forgetSettingsStartingWith, RUN_KIND, setConnection, setSetting } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { run, type Actor } from '../src/platform/command.js';
import { buildMap } from '../src/map/mapBuild.js';
import { mapExplain, mapLesson, mapLessonWrite, mapTour } from '../src/map/mapCommands.js';
import { lessonOfAnswer } from '../src/map/mapLesson.js';
import { serviceKeys } from '../src/settings/serviceRoles.shared.js';
import { orm } from '../src/db/connection.js';
import { runs } from '../src/db/schema/index.js';

const operator: Actor = { kind: 'operator' };
const MODEL = 'gpt-5-mini';
const repo = mkdtempSync(join(tmpdir(), 'duckdock-map-tour-'));
const write = (files: Record<string, string>) => { for (const [path, text] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); } };
write({
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src', 'test'] }),
  'src/db/store.ts': "export function saveOrder(value: string): string {\n  return value.trim();\n}\n\nexport function loadOrder(id: string): string {\n  return id;\n}\n",
  'src/flows/run.ts': "import { saveOrder, loadOrder } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return saveOrder(loadOrder(input));\n}\n",
  'src/cli/main.ts': "import { runFlow } from '../flows/run.js';\n\nexport function main(args: string[]): string {\n  return runFlow(args.join(' '));\n}\n",
  'test/run.test.ts': "import { runFlow } from '../src/flows/run.js';\n\nexport function checkRun(): string {\n  return runFlow('x');\n}\n",
});
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const project = createProject({ name: 'Tour', repo_path: repo, base_branch: 'main', slots: 1 });
await buildMap(project, false);

let answer = '';
const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch(request) {
    if (new URL(request.url).pathname.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: MODEL, object: 'model', created: 0, owned_by: 'fake' }] });
    return Response.json({ id: 'c', object: 'chat.completion', created: 0, model: MODEL, choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
  },
});
const own = createConnection({ name: 'Lessons', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: MODEL, secret: seal('key') });
setConnection(own.id, { ok: 1, checked: Date.now() });
setSetting(serviceKeys('mapping').connection, own.id);
setSetting(serviceKeys('mapping').model, MODEL);
afterAll(() => { server.stop(true); deleteConnection(own.id); forgetSettingsStartingWith('service_mapping'); rmSync(repo, { recursive: true, force: true }); });

test('the onboarding tour starts where nothing calls in and walks down to what is used, without the tests', async () => {
  const tour = await run(mapTour, { project_id: project.id }, operator);
  expect(tour.source).toBe('derived');
  expect(tour.steps.map((step) => step.areas[0])).toEqual(['·/cli', '·/flows', '·/db']);
  expect(tour.steps[1]?.about).toContain('Used by ·/cli');
  expect(tour.steps[0]?.read).toEqual(['src/cli/main.ts']);
});

test('a tour around an area starts with it, then what it uses, then what calls into it', async () => {
  const tour = await run(mapTour, { project_id: project.id, goal: 'area:·/flows' }, operator);
  expect(tour.steps.map((step) => step.areas[0])).toEqual(['·/flows', '·/db', '·/cli']);
});

test('a tour for words starts at the areas the words find and adds what they use', async () => {
  const tour = await run(mapTour, { project_id: project.id, goal: 'run flow' }, operator);
  expect(tour.steps.map((step) => step.areas[0])).toEqual(['·/flows', '·/db']);
  const one = await run(mapTour, { project_id: project.id, goal: 'run flow', step: 2 }, operator);
  expect([one.total, one.steps.map((step) => step.n)]).toEqual([2, [2]]);
});

test('a lesson keeps only parts whose lines exist in the file, in order and without overlap, at most ten', () => {
  const sections = [
    { title: 'Late', lineRange: [5, 7], explanation: 'b' },
    { title: 'Start', lineRange: [1, 3], explanation: 'a' },
    { title: 'Overlaps', lineRange: [2, 4], explanation: 'x' },
    { title: 'Past the end', lineRange: [7, 99], explanation: 'x' },
    { title: 'Backwards', lineRange: [4, 2], explanation: 'x' },
    { title: '', lineRange: [4, 4], explanation: 'x' },
  ];
  const lesson = lessonOfAnswer(`Here it is:\n\`\`\`json\n${JSON.stringify({ overview: 'Stores orders.', sections })}\n\`\`\``, 8);
  expect(lesson?.sections.map((section) => section.title)).toEqual(['Start', 'Late']);
  const many = Array.from({ length: 14 }, (_, at) => ({ title: `Part ${at}`, lineRange: [at + 1, at + 1], explanation: 'x' }));
  expect(lessonOfAnswer(JSON.stringify({ overview: 'o', sections: many }), 20)?.sections).toHaveLength(10);
  expect(lessonOfAnswer('no lesson here', 8)).toBeNull();
  expect(lessonOfAnswer(JSON.stringify({ sections }), 8)).toBeNull();
});

test('a lesson is written on request through the lessons role, kept with the blob it read, and marked stale when the file changes', async () => {
  expect((await run(mapLesson, { project_id: project.id, file: 'src/db/store.ts' }, operator)).lesson).toBeNull();
  answer = JSON.stringify({ overview: 'Saves and loads orders.', sections: [{ title: 'Saving', lineRange: [1, 3], explanation: 'Trims the value.' }, { title: 'Loading', lineRange: [5, 7], explanation: 'Returns the id.' }, { title: 'Invented', lineRange: [20, 30], explanation: 'x' }] });
  const written = await run(mapLessonWrite, { project_id: project.id, file: 'src/db/store.ts' }, operator);
  expect(written.lesson.sections.map((section) => section.title)).toEqual(['Saving', 'Loading']);
  expect(orm.select().from(runs).all().filter((row) => row.kind === RUN_KIND.mapping && row.connection_id === own.id)).toHaveLength(1);
  const tour = await run(mapTour, { project_id: project.id }, operator);
  expect(tour.steps.find((step) => step.areas[0] === '·/db')?.lesson).toEqual(['src/db/store.ts']);
  expect(await run(mapExplain, { project_id: project.id, node: 'src/db/store.ts' }, operator)).toMatchObject({ lesson: 'fresh' });
  write({ 'src/db/store.ts': "export function saveOrder(value: string): string {\n  return value.trim().toLowerCase();\n}\n\nexport function loadOrder(id: string): string {\n  return id;\n}\n" });
  execSync('git add -A && git -c user.email=t@t -c user.name=t commit -qm change', { cwd: repo });
  await buildMap(project, false);
  expect((await run(mapLesson, { project_id: project.id, file: 'src/db/store.ts' }, operator)).lesson?.stale).toBe(true);
});

test('a lesson the model cannot fit to the file is not kept', async () => {
  answer = 'I could not read it.';
  await expect(run(mapLessonWrite, { project_id: project.id, file: 'src/flows/run.ts' }, operator)).rejects.toThrow();
  expect((await run(mapLesson, { project_id: project.id, file: 'src/flows/run.ts' }, operator)).lesson).toBeNull();
});
