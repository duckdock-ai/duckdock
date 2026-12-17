import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { regradeFolder } from '../src/evals/evalPrograms.js';

const zeroSpend = { runs: 0, fresh_in: 0, cache_read: 0, cache_write: 0, cache_write_hour: 0, out: 0, weighted: 0, run_s: 0 };
const record = { arm: 'now', runtime: 'connection', model: 'm', checkout: '/', commit: 'c', task: 'example', rep: 1, score: 0.5, notes: ['0.50/0.50 builds', '0.00/0.50 reads at most once (2)'], error: null, outcome: 'done', wall_s: 1, weighted: 1, run_runtimes: {}, turns: 1, tool_calls_total: 2, tool_counts: {}, lead_tool_counts: {}, spend: { total: zeroSpend, by_kind: {} }, route: null, route_event: null, steps: [], verdicts: [], returns: 0, approvals: 0, user_roundtrips: 0, manual_starts: 0, tasks_created: 1, delivered: true, changed_files: [], answer: '' };
const read = (at: number) => ({ task_id: 't', run_id: null, ts: at, kind: 'tool', actor: 'Coder', text: 'Read a', detail: JSON.stringify({ tool: 'Read', input: { file_path: 'a' } }) });

test('a stored run is graded again with the checks as they are now, with no agent run: a check made info only stops counting', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'regrade-'));
  const file = join(folder, 'now__connection__example__rep1.json');
  writeFileSync(file, JSON.stringify(record));
  writeFileSync(`${file}.transcript.json`, JSON.stringify({ events: [read(1), read(2)], chat: [] }));
  const checks = [{ kind: 'command' as const, name: 'builds', info: false, command: 'true', files: {} }, { kind: 'path' as const, name: 'reads at most once', info: true, tool: 'Read', rule: 'at_most' as const, count: 1, argument: '', equals: '' }];
  expect(await regradeFolder(folder, [{ id: 'example', title: 'e', request: 'e', repo: '/', commit: 'c', prepare: '', check_command: '', checks, reference: '' }])).toBe('');
  const after = JSON.parse(readFileSync(file, 'utf8'));
  expect({ score: after.score, notes: after.notes }).toEqual({ score: 1, notes: ['1.00/1.00 builds', 'info fail reads at most once (2)'] });
});
