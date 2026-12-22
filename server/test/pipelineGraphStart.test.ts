import './kit/core.js';
import { expect, test } from 'bun:test';
import { createAgent } from '../src/db.js';
import { pipelineGraphSave } from '../src/flows/pipelineCommands.js';
import { run } from '../src/platform/command.js';

const operator = { kind: 'operator' } as const;
const coder = createAgent({ name: 'Graph coder', runtime: 'duckdock' });
const reviewer = createAgent({ name: 'Graph reviewer', runtime: 'duckdock', read_only: 1 });
const stages = [
  { id: 'work', name: 'Build', kind: 'work', agent_id: coder.id },
  { id: 'check', name: 'Check', kind: 'check' },
  { id: 'review_a', name: 'Review A', kind: 'review', agent_id: reviewer.id },
  { id: 'review_b', name: 'Review B', kind: 'review', agent_id: reviewer.id },
  { id: 'verdicts', name: 'Verdicts', kind: 'join', settings: { blind: 'on' } },
  { id: 'merge', name: 'Merge', kind: 'merge' },
];
const fork = [
  { from: 'work', to: 'check', on: 'pass' }, { from: 'check', to: 'work', on: 'fail' },
  { from: 'check', to: 'review_a', on: 'pass' }, { from: 'check', to: 'review_b', on: 'pass' },
  { from: 'review_a', to: 'verdicts', on: 'pass' }, { from: 'review_a', to: 'verdicts', on: 'changes' },
  { from: 'review_b', to: 'verdicts', on: 'pass' }, { from: 'review_b', to: 'verdicts', on: 'changes' },
  { from: 'verdicts', to: 'merge', on: 'pass' }, { from: 'merge', to: '$end', on: 'pass' },
  { from: 'merge', to: 'work', on: 'conflict' }, { from: 'merge', to: 'work', on: 'fail' },
];
const refusal = (edges: { from: string; to: string; on: string }[], name: string): string => {
  try { run(pipelineGraphSave, { name, stages, edges }, operator); } catch (e) { return e instanceof Error ? e.message : String(e); }
  return '';
};

test('a forked graph with no edge from the start is refused with the $start edge to add, naming its first step', () => {
  expect(refusal(fork, 'No start')).toContain('{"from": "$start", "to": "work", "on": "pass"}');
});

test('an edge from a start that is not $start is refused by name, not dropped, and says what the start is called', () => {
  const said = refusal([{ from: 'start', to: 'work', on: 'pass' }, ...fork], 'Wrong start');
  expect(said).toContain('names no step: "start"');
  expect(said).toContain('"$start"');
  expect(said).toContain('work, check, review_a, review_b, verdicts, merge');
});

test('the same fork with an edge from $start is saved, with both branches', () => {
  const saved = run(pipelineGraphSave, { name: 'Blind fork', stages, edges: [{ from: '$start', to: 'work', on: 'pass' }, ...fork] }, operator);
  expect(saved.edges.filter((e) => e.from === 'check' && e.on === 'pass').map((e) => e.to).sort()).toEqual(['review_a', 'review_b']);
});
