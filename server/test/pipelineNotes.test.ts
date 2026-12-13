import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getPipeline } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { publishFlow } from '../src/flows/flow.js';
import { pipelineGraphSave, pipelineVersions } from '../src/flows/pipelineCommands.js';

const folder = mkdtempSync(join(tmpdir(), 'duckdock-notes-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
createProject({ name: 'Notes', repo_path: folder, base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const note = { x: 10, y: 20, w: 200, h: 120, text: '**Why** this pipeline exists', color: 'yellow' as const };

test('sticky notes on the canvas are kept with the pipeline, and a version keeps its name apart from what changed', () => {
  const made = createPipeline({ name: 'Noted', stages: [{ id: 's1', name: 'Run', kind: 'command', agent_id: '', settings: { command: 'true' } }], edges: [] });
  run(pipelineGraphSave, { id: made.id, layout: { steps: { s1: { x: 0, y: 0 } }, bends: {}, notes: { n1: note } } }, operator);
  expect(getPipeline(made.id)?.layout.notes).toEqual({ n1: note });
  publishFlow(made.id, 'operator', { name: 'First cut', note: 'One command step.' });
  const [version] = run(pipelineVersions, { id: made.id }, operator);
  expect(version).toMatchObject({ name: 'First cut', about: 'One command step.' });
});
