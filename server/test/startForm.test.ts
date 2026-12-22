import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const fileShape = z.object({ id: z.string(), name: z.string(), mime: z.string(), bytes: z.number() });
const taskShape = z.object({ id: z.string(), inputs: z.string() });
const stateShape = z.object({ tasks: z.array(z.object({ id: z.string(), status: z.string(), title: z.string() })) });
const STEP_WITHIN_MS = 20_000;
const form = {
  type: 'object',
  required: ['prompt'],
  properties: {
    prompt: { type: 'string', title: 'Prompt' },
    references: { type: 'array', items: { type: 'string', format: 'file' } },
  },
};

let dock: Instance;
let repo: string;
let projectId: string;
let pipelineId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'forms\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Forms' }, idShape)).id;
  pipelineId = (await dock.call('pipeline.save', { project_id: projectId, name: 'Model', purpose: 'Make a model from a prompt.', steps: [{ name: 'Agree', type: 'human' }], inputs: form }, idShape)).id;
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('a task on a pipeline with a start form keeps its values and files', async () => {
  const file = await dock.call('file.upload', { project_id: projectId, name: 'chair.png', mime: 'image/png', data: Buffer.from('not really a png').toString('base64') }, fileShape);
  expect(file.bytes).toBe(16);
  const task = await dock.call('task.create', { project_id: projectId, title: 'A chair', pipeline: pipelineId, inputs: { prompt: 'a wooden chair', references: [file.id] } }, taskShape);
  expect(JSON.parse(task.inputs)).toEqual({ prompt: 'a wooden chair', references: [file.id] });
  const served = await dock.raw(`/api/projects/${projectId}/files/${file.id}`);
  expect(served.headers.get('content-type')).toBe('image/png');
  expect(await served.text()).toBe('not really a png');
}, TEST_WITHIN_MS);

test('a task without a required value or with an unknown file is refused', async () => {
  await expect(dock.call('task.create', { project_id: projectId, title: 'No prompt', pipeline: pipelineId, inputs: {} }, taskShape)).rejects.toThrow(/Prompt/);
  await expect(dock.call('task.create', { project_id: projectId, title: 'Lost file', pipeline: pipelineId, inputs: { prompt: 'x', references: ['nosuchfile'] } }, taskShape)).rejects.toThrow(/nosuchfile/);
}, TEST_WITHIN_MS);

test('a step takes a value of the start form by reference', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Echo', purpose: 'Leaves a task named after the prompt.', inputs: form,
    steps: [{ name: 'Leave', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'About {{task.inputs.prompt}}' } }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Echo it', pipeline: pipeline.id, start: true, inputs: { prompt: 'a lamp' } }, taskShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the task to finish');
  expect((await dock.get('/api/state', stateShape)).tasks.some((t) => t.title === 'About a lamp')).toBe(true);
}, TEST_WITHIN_MS);

test('a condition sends the task down the yes or the no branch by a form value', async () => {
  const leave = (title: string) => ({ type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: title } });
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Branch', purpose: 'Goes one way for lamps, another for the rest.', inputs: form,
    steps: [
      { name: 'Is it a lamp', type: 'condition', settings: { checks: JSON.stringify([{ left: '{{task.inputs.prompt}}', operator: 'contains', right: 'lamp' }]) }, next: { pass: 'Lamp', no: 'Other' } },
      { name: 'Lamp', ...leave('Lamp branch for {{task.title}}'), next: { pass: 'done' } },
      { name: 'Other', ...leave('Other branch for {{task.title}}'), next: { pass: 'done' } },
    ],
  }, idShape);
  const finish = async (title: string, prompt: string) => {
    const task = await dock.call('task.create', { project_id: projectId, title, pipeline: pipeline.id, start: true, inputs: { prompt } }, taskShape);
    await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, `${title} to finish`);
  };
  await finish('First', 'a desk lamp');
  await finish('Second', 'a chair');
  const titles = (await dock.get('/api/state', stateShape)).tasks.map((t) => t.title);
  expect(titles).toContain('Lamp branch for First');
  expect(titles).toContain('Other branch for Second');
  expect(titles).not.toContain('Other branch for First');
  expect(titles).not.toContain('Lamp branch for Second');
}, TEST_WITHIN_MS);

test('a person step with a form takes the answers and later steps read them', async () => {
  const decision = { type: 'object', required: ['size'], properties: { size: { type: 'string', title: 'Size', enum: ['small', 'large'] } } };
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Sized', purpose: 'A person picks the size, a step uses it.',
    steps: [
      { name: 'Agree', type: 'human', settings: { form: JSON.stringify(decision) } },
      { name: 'Leave', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'Make it {{step.Agree.size}}' } },
    ],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Pick a size', pipeline: pipeline.id, start: true }, taskShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'review' ? true : undefined), STEP_WITHIN_MS, 'the person step');
  await expect(dock.call('task.approve', { id: task.id }, z.unknown())).rejects.toThrow(/Size/);
  await dock.call('task.approve', { id: task.id, values: { size: 'large' } }, z.unknown());
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.some((t) => t.title === 'Make it large') ? true : undefined), STEP_WITHIN_MS, 'the step after the person');
}, TEST_WITHIN_MS);

test('a pipeline step calls another pipeline as a task, waits for it and reads its output', async () => {
  const child = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Child', purpose: 'Leaves a task named after the prompt.', inputs: form,
    steps: [{ name: 'Leave', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'Child about {{task.inputs.prompt}}' } }],
  }, idShape);
  const parent = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Parent', purpose: 'Calls the child pipeline.', inputs: form,
    steps: [
      { name: 'Call', type: 'call', settings: { flow: child.id, in_prompt: '{{task.inputs.prompt}}' } },
      { name: 'Tell', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'Parent saw {{step.Call.title}}' } },
    ],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Call it', pipeline: parent.id, start: true, inputs: { prompt: 'a vase' } }, taskShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the caller to finish');
  const titles = (await dock.get('/api/state', stateShape)).tasks.map((t) => t.title);
  expect(titles).toContain('Child about a vase');
  expect(titles).toContain('Call it → Child');
  expect(titles).toContain('Parent saw Call it → Child');
}, TEST_WITHIN_MS);

test('a for-each step starts a task per item, waits for all and collects them', async () => {
  const child = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Per item', purpose: 'Leaves a task per item.', inputs: form,
    steps: [{ name: 'Leave', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'Item {{task.inputs.prompt}}' } }],
  }, idShape);
  const variants = { type: 'object', properties: { woods: { type: 'array', items: { type: 'string', enum: ['oak', 'pine', 'ash'] } } } };
  const parent = await dock.call('pipeline.save', {
    project_id: projectId, name: 'All woods', purpose: 'One task per wood.', inputs: variants,
    steps: [
      { name: 'Each', type: 'each', settings: { flow: child.id, list: '{{task.inputs.woods}}', item: 'prompt' } },
      { name: 'Tell', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'First was {{step.Each.items.0.inputs.prompt}}' } },
    ],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Woods', pipeline: parent.id, start: true, inputs: { woods: ['oak', 'pine', 'ash'] } }, taskShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the for-each to finish');
  const titles = (await dock.get('/api/state', stateShape)).tasks.map((t) => t.title);
  for (const wood of ['oak', 'pine', 'ash']) expect(titles).toContain(`Item ${wood}`);
  expect(titles).toContain('Woods → Per item (2 of 3)');
  expect(titles).toContain('First was oak');
}, TEST_WITHIN_MS);
