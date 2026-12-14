import { expect, test } from 'bun:test';
import { addStepRun, addStepType } from '../src/flows/stepRegistry.js';
import { pipelineLacks, pipelineTryStep } from '../src/flows/pipelineCommands.js';
import { recordsEvidence, stageHas, standardType, stepTypeList } from '../src/flows/steps.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import type { Stage } from '../src/db.js';

const NEXT = { id: 'pass', to: 'next' as const };
const stage = (kind: string, settings: Record<string, string> = {}): Stage => ({ id: kind, name: `Step ${kind}`, agent_id: '', kind, settings });
const operator = { kind: 'operator' as const };

addStepType({ id: 'audit.review', performer: 'agent', section: 'agents', readOnly: true, records: ['review'], outcomes: [NEXT] });
addStepType({ id: 'audit.fanout', performer: 'dock', section: 'pipelines', settings: [{ id: 'targets', pick: 'pipelines' }], outcomes: [NEXT] });
addStepType({ id: 'audit.notify', performer: 'dock', section: 'services', settings: [{ id: 'via', required: true, pick: 'service' }], outcomes: [NEXT] });
addStepType({ id: 'audit.ping', performer: 'dock', section: 'services', outcomes: [NEXT] });
addStepRun('audit.ping', { run: async () => ({ kind: 'holds', text: 'never run here' }), tryOut: async ({ stage: tried }) => ({ passed: true, status: 200, sent: `PING ${tried.name}`, answer: 'pong', fields: [] }) });

test('a step type from a plugin that records review evidence is a review step for the engine and for task values', () => {
  expect(recordsEvidence('audit.review', 'review')).toBe(true);
  expect(stageHas(stage('audit.review'), 'review')).toBe(true);
  expect(recordsEvidence('review', 'review')).toBe(true);
  expect(recordsEvidence('group', 'review')).toBe(false);
  expect(stageHas(stage('check'), 'check')).toBe(true);
});

test('a step that calls pipelines is checked by its settings, whatever its type: branches and a plugin type too', () => {
  expect(pipelineLacks({ stages: [stage('branches', { flows: 'gone-a, gone-b' })] })).toContain(m().lackCalledFlow('Step branches'));
  expect(pipelineLacks({ stages: [stage('audit.fanout', { targets: 'gone-c' })] })).toContain(m().lackCalledFlow('Step audit.fanout'));
  expect(pipelineLacks({ stages: [stage('call', { flow: 'gone-d' })] })).toContain(m().lackCalledFlow('Step call'));
});

test('a step with a service setting needs a connection, whatever its type', () => {
  expect(pipelineLacks({ stages: [stage('audit.notify')] })).toContain(m().flowNoConnection('Step audit.notify'));
});

test('a step type is tried on its own when its performer says how, and the list of types says which can be', async () => {
  const tried = await run(pipelineTryStep, { type: 'audit.ping', name: 'Ping', settings: {} }, operator);
  expect(tried).toMatchObject({ passed: true, sent: 'PING Ping', answer: 'pong' });
  await expect(run(pipelineTryStep, { type: 'condition', settings: {} }, operator)).rejects.toThrow(m().stepNotTried('condition'));
  const tries = Object.fromEntries(stepTypeList('en').map((type) => [type.id, type.tries]));
  expect(tries).toMatchObject({ 'audit.ping': true, request: true, service: true, condition: false, merge: false });
});

test('a task taken from a pull request is delivered by the type that declares that place, not by a type name', () => {
  expect(standardType('pull-delivery')?.id).toBe('pull');
  expect(standardType('delivery')?.id).toBe('merge');
});
