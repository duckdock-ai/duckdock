import { afterAll, expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addChat, createAgent, createConnection, createConversation, createProject, deleteConnection, getTask, setConnection, setTask, updateProject } from '../src/db.js';
import { tick } from '../src/flows/dispatcher.js';
import { argsFor } from '../src/agents/adapters/codex.js';
import { openedFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { Picture, RunSpec } from '../src/agents/adapters/types.js';
import { ANTHROPIC_PICTURE_EDGE } from '../src/agents/anthropicApi.js';
import { OPENAI_PICTURE_EDGE } from '../src/agents/openaiApi.js';
import { pngOf, type Bitmap } from '../src/knowledge/png.js';
import { pngBitmap } from '../src/knowledge/pngRead.js';
import { fitPicture } from '../src/knowledge/pictureFit.js';
import { CommandError, run, type Actor } from '../src/platform/command.js';
import { chatImagesDir, filesDir, keepPicture } from '../src/platform/files.js';
import { FILES_ROUTE } from '../src/platform/files.shared.js';
import { m } from '../src/platform/i18n.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { givenFiles } from '../src/flows/taskPictures.js';
import { scriptedModel, type ScriptedModel } from './fakeTurns.js';
import { repository, until } from './instance.js';

const WAIT_MS = 30_000;
const TEST_WITHIN_MS = 60_000;
const WIDE = 2000;
const TALL = 1200;
const LONG_PAGE = { width: 600, height: 4000 };
const RED = [200, 30, 40];
const BLUE = [20, 60, 220];
const PERSON = 'person';
const NOTE = 'Hello from notes.';

const twoTone = (width: number, height: number): Bitmap => {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(x < width / 2 ? RED : BLUE, (y * width + x) * 3);
  return { width, height, channels: 3, data };
};
const screenshot = (width = WIDE, height = TALL) => pngOf(twoTone(width, height));
const repos: string[] = [];
const models: ScriptedModel[] = [];
afterAll(() => { for (const one of models) one.stop(); for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

function inChat(projectId: string, names: Record<string, Uint8Array>) {
  const conversation = createConversation(projectId, PERSON);
  for (const [name, bytes] of Object.entries(names)) writeFileSync(join(chatImagesDir(), name), bytes);
  addChat(projectId, 'user', 'The problem is here', { images: Object.keys(names), conversationId: conversation.id });
  const lead: Actor = { kind: 'lead', projectId, conversationId: conversation.id };
  return { conversation, lead };
}
function projectOf(name: string) {
  const repo = repository({ 'README.md': 'pictures\n' });
  repos.push(repo);
  const project = createProject({ name, repo_path: repo, base_branch: 'main', slots: 1 });
  updateProject(project.id, { isolation: 'off' });
  return project;
}
const filesOf = (description: string) => [...description.matchAll(/\/api\/files\/([\w-]+\.png)/g)].map((found) => found[1] ?? '');

test('a picture larger than the model takes is sent at its useful size and the original stays as it was', () => {
  const original = screenshot();
  const fit = fitPicture('image/png', original, ANTHROPIC_PICTURE_EDGE);
  expect(fit).toMatchObject({ type: 'image/png', width: ANTHROPIC_PICTURE_EDGE, height: Math.round((TALL * ANTHROPIC_PICTURE_EDGE) / WIDE), fitted: true });
  const back = pngBitmap(fit?.bytes ?? new Uint8Array());
  expect(back?.width).toBe(ANTHROPIC_PICTURE_EDGE);
  expect([...(back?.data.subarray(0, 3) ?? [])]).toEqual(RED);
  expect([...(back?.data.subarray(-3) ?? [])]).toEqual(BLUE);
  const long = fitPicture('image/png', screenshot(LONG_PAGE.width, LONG_PAGE.height), OPENAI_PICTURE_EDGE);
  expect(long).toMatchObject({ height: OPENAI_PICTURE_EDGE, width: Math.round((LONG_PAGE.width * OPENAI_PICTURE_EDGE) / LONG_PAGE.height) });
  const small = screenshot(400, 300);
  expect(fitPicture('image/png', small, ANTHROPIC_PICTURE_EDGE)).toMatchObject({ bytes: small, fitted: false });
  const kept = keepPicture('image/png', original).slice(FILES_ROUTE.length);
  expect(readFileSync(join(filesDir(), kept))).toEqual(Buffer.from(original));
});

test('a photo in JPEG is made smaller too', () => {
  const photo = readFileSync(join(import.meta.dir, 'fixtures', 'pictures', 'wide.jpg'));
  const fit = fitPicture('image/jpeg', photo, ANTHROPIC_PICTURE_EDGE);
  expect(fit).toMatchObject({ type: 'image/png', width: ANTHROPIC_PICTURE_EDGE, fitted: true });
});

test('a screenshot from the chat handed to task.create is copied into the task and stands as its own block after the words that name it', () => {
  const project = projectOf('Attachments');
  const shot = `${crypto.randomUUID()}.png`;
  const notes = `${crypto.randomUUID()}--notes.txt`;
  const { lead } = inChat(project.id, { [shot]: screenshot(), [notes]: Buffer.from(NOTE) });
  const made = run(taskCreate, { project_id: project.id, title: 'Fix the login error', description: `Look at the red error in ![the error under the password](${shot}).`, attachments: [shot, notes] }, lead);
  const [copy] = filesOf(made.description);
  expect(made.description).toStartWith(`Look at the red error in *the error under the password*.\n\n![the error under the password](${FILES_ROUTE}${copy})\n\n`);
  expect(readFileSync(join(filesDir(), copy ?? ''))).toEqual(readFileSync(join(chatImagesDir(), shot)));
  expect(made.description).toMatch(new RegExp(`\\[notes\\.txt\\]\\(/api/projects/${project.id}/files/\\w+\\)$`));
  rmSync(join(chatImagesDir(), shot));
  expect(existsSync(join(filesDir(), copy ?? ''))).toBe(true);
  const unnamed = run(taskCreate, { project_id: project.id, title: 'Second look', description: 'See below.', attachments: [notes] }, lead);
  expect(unnamed.description).toStartWith('See below.\n\n[notes.txt](');
});

test('a name that was not attached in this conversation is refused', () => {
  const project = projectOf('Foreign');
  const shot = `${crypto.randomUUID()}.png`;
  inChat(project.id, { [shot]: screenshot() });
  const { lead } = inChat(project.id, {});
  const refused = () => run(taskCreate, { project_id: project.id, title: 'Not mine', attachments: [shot] }, lead);
  expect(refused).toThrow(CommandError);
  expect(refused).toThrow(m().attachmentNotInChat(shot));
  expect(() => run(taskCreate, { project_id: project.id, title: 'No chat', attachments: [shot] }, { kind: 'operator' })).toThrow(m().attachmentsOutsideChat);
});

const imagesIn = (body: unknown): string[] => JSON.stringify(body).match(/"data":"[A-Za-z0-9+/=]{100,}"|data:image\/png;base64,/g) ?? [];

async function firstRequest(connection: { runtime: string; protocol: 'anthropic' | 'chat' }, description: (projectId: string) => { description: string; lead?: Actor; attachments?: string[] }) {
  const model = scriptedModel([{ text: 'I see a red half and a blue half.' }, { text: 'Still red and blue.' }]);
  models.push(model);
  const made = createConnection({ name: `Sees ${connection.protocol}`, runtime: connection.runtime, auth: 'endpoint', base_url: model.url, models: 'm' });
  setConnection(made.id, { ok: 1, checked: Date.now() });
  const agent = createAgent({ name: `Looker ${connection.protocol}`, runtime: 'duckdock', model: 'm', connection_id: made.id });
  const project = projectOf(`Runs on ${connection.protocol}`);
  const asked = description(project.id);
  const task = run(taskCreate, { project_id: project.id, title: 'Name what the screenshot shows', description: asked.description, agent_id: agent.id, attachments: asked.attachments ?? [] }, asked.lead ?? { kind: 'operator' });
  setTask(task.id, { status: 'ready' });
  tick();
  await until(async () => (model.requests.length ? true : undefined), WAIT_MS, 'the first request of the run');
  await until(async () => (getTask(task.id)?.status === 'running' ? undefined : true), WAIT_MS, 'the run to end');
  setTask(task.id, { status: 'ready' });
  tick();
  await until(async () => (model.requests.length > 1 ? true : undefined), WAIT_MS, 'the request of the follow-up run');
  await until(async () => (getTask(task.id)?.status === 'running' ? undefined : true), WAIT_MS, 'the follow-up run to end');
  deleteConnection(made.id);
  return { body: model.requests[0]?.body, protocol: model.requests[0]?.protocol, again: model.requests[1]?.body };
}

test('the first request of a run carries the chat screenshot once, on the Anthropic shape', async () => {
  const sent = await firstRequest({ runtime: 'claude-code', protocol: 'anthropic' }, (projectId) => {
    const shot = `${crypto.randomUUID()}.png`;
    const { lead } = inChat(projectId, { [shot]: screenshot() });
    return { description: 'What is on the screenshot?', lead, attachments: [shot] };
  });
  expect(sent.protocol).toBe('anthropic');
  const first = JSON.stringify(sent.body);
  expect(imagesIn(sent.body)).toHaveLength(1);
  expect(first).toContain('"type":"image"');
  expect(first).toContain('shown above as picture 1');
  expect(first).toContain('task-files');
  expect(imagesIn(sent.again)).toHaveLength(1);
}, TEST_WITHIN_MS);

test('a picture pasted into the description through the editor reaches the worker on the OpenAI shape', async () => {
  const sent = await firstRequest({ runtime: 'duckdock', protocol: 'chat' }, () => ({ description: `The problem:\n\n![](http://localhost:9999${keepPicture('image/png', screenshot())})` }));
  expect(sent.protocol).toBe('chat');
  expect(imagesIn(sent.body)).toHaveLength(1);
  expect(JSON.stringify(sent.body)).toContain('shown above as picture 1');
  expect(imagesIn(sent.again)).toHaveLength(1);
}, TEST_WITHIN_MS);

const specWith = (images: Picture[], sessionId: string | null = null): RunSpec => ({ cwd: '/nowhere', prompt: 'Look', systemPrompt: '', model: 'm', maxTurns: 1, sessionId, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), images });
const shot: Picture = { type: 'image/png', data: Buffer.from(screenshot(10, 10)).toString('base64'), path: '/tmp/run/task-files/a.png' };

test('Claude Code gets the pictures as image blocks of its first message', async () => {
  const opened = openedFor(specWith([shot]), turnsOf());
  if (typeof opened.prompt === 'string') throw new Error('the prompt carries no pictures');
  const first = await opened.prompt[Symbol.asyncIterator]().next();
  opened.close();
  const content = first.value?.message.content;
  expect(Array.isArray(content) ? content.map((block) => block.type) : []).toEqual(['image', 'text']);
});

test('Codex gets each picture as an image file of a new session, and none when it resumes', () => {
  expect(argsFor(specWith([shot]), [], '{ hook }')).toEqual(expect.arrayContaining(['--image', shot.path ?? '']));
  expect(argsFor(specWith([shot], 'thread-1'), [], '{ hook }')).not.toContain('--image');
});

const LEAD_WORDING = (name: string) => `Look at the attached screenshot ![the login page with the password error under the Password field](${name}). Read it carefully and report exactly what it shows.`;

test('the lead\'s own wording keeps its sentence whole: the picture follows the paragraph as a block of its own', () => {
  const project = projectOf('Wording');
  const first = `${crypto.randomUUID()}.png`;
  const second = `${crypto.randomUUID()}.png`;
  const { lead } = inChat(project.id, { [first]: screenshot(), [second]: screenshot() });
  const made = run(taskCreate, { project_id: project.id, title: 'Read the screenshots', description: `${LEAD_WORDING(first)} The second one, ${second}, shows the same page after a reload.\n\nName the files that render it.`, attachments: [first, second] }, lead);
  const blocks = made.description.split('\n\n');
  expect(blocks[0]).toBe(`Look at the attached screenshot *the login page with the password error under the Password field*. Read it carefully and report exactly what it shows. The second one, ${m().pictureBelow}, shows the same page after a reload.`);
  expect(blocks[1]).toMatch(/^!\[the login page with the password error under the Password field\]\(\/api\/files\/[\w-]+\.png\)$/);
  expect(blocks[2]).toMatch(/^!\[\]\(\/api\/files\/[\w-]+\.png\)$/);
  expect(blocks[3]).toBe('Name the files that render it.');
  expect(made.description).not.toContain('\n\n.');
});

test('a run at another place gets the pictures without paths it could not open', () => {
  const description = `The problem:\n\n![](${keepPicture('image/png', screenshot())})`;
  const away = givenFiles({ project_id: 'none', description }, { fresh: true, edge: ANTHROPIC_PICTURE_EDGE, temp: '/nowhere', here: false, inline: true });
  expect(away.images).toHaveLength(1);
  expect(away.images[0]?.path).toBeUndefined();
  expect(away.reads).toEqual([]);
  expect(away.note).not.toContain('/');
  const codex = givenFiles({ project_id: 'none', description }, { fresh: true, edge: ANTHROPIC_PICTURE_EDGE, temp: '/nowhere', here: false, inline: false });
  expect(codex.images).toEqual([]);
  expect(codex.note).toContain(m().taskPictureAway(1));
});
