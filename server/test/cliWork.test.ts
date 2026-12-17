import { describe, expect, test } from 'bun:test';
import type { ProjectState, RunningTask } from '../src/notify/projectState.shared.js';
import { agentRows, statusBar, taskPanel } from '../../cli/src/chat/panel.js';
import { useLanguage, w } from '../../cli/src/chat/words.js';

useLanguage('en');
const plain = { strong: (t: string) => t, muted: (t: string) => t, run: (t: string) => t, wait: (t: string) => t, stuck: (t: string) => t };
const MINUTE = 60_000;
const brief = (id: string, title: string, status: ProjectState['loose'][number]['status'], waits: string | null = null) => ({ id, title, status, waits });

function stateOf(over: Partial<ProjectState> = {}): ProjectState {
  const loose = [
    ...Array.from({ length: 11 }, (_, i) => brief(`d${i}`, `Done ${i}`, 'done')),
    brief('r1', 'Add the login form', 'running'),
    brief('w1', 'Fix the flaky test', 'review', 'accept'),
    brief('w2', 'Rename the config', 'review', 'question'),
    brief('s1', 'Translate the shop', 'blocked', 'stopped'),
    brief('q1', 'Make photos faster', 'ready'),
    brief('b1', 'Add a wish list', 'backlog'),
    brief('b2', 'Export orders', 'backlog'),
  ];
  return {
    project_id: 'p', project: 'Shop', since: 0,
    counts: { running: 1, waiting: 2, stuck: 1, done: 11, total: 18 },
    epics: [], loose,
    running: [{ id: 'r1', title: 'Add the login form', agent: 'Coder', step: 'Build', activity: 'editing auth.ts', since: 0 }],
    waiting: [{ id: 'w1', title: 'Fix the flaky test', waits: 'accept' }, { id: 'w2', title: 'Rename the config', waits: 'question' }],
    stuck: [{ id: 's1', title: 'Translate the shop' }],
    knowledge: { plan: null, areas: [], decisions: [], decisions_total: 0, diagrams: [] }, changes: [],
    ...over,
  };
}
const texts = (rows: { text: string }[]) => rows.map((row) => row.text);

describe('the task panel above the prompt', () => {
  test('counts first, then the running task with its step and agent, what waits for you, what is stuck and what comes next', () => {
    const rows = taskPanel(stateOf(), () => true, { width: 80, rows: 8 }, w().work, plain);
    expect(texts(rows)).toEqual([
      '11/18 done · 1 in progress · 2 wait for you · 1 stuck',
      '  ◐ Add the login form · Build · Coder',
      '  ⚑ Fix the flaky test · to accept',
      '  ⚑ Rename the config · asks you',
      '  ✗ Translate the shop · stopped',
      '  ○ Make photos faster · queued',
      '  ○ Add a wish list',
      '  ○ Export orders',
    ]);
    expect(rows.map((row) => row.task)).toEqual([null, 'r1', 'w1', 'w2', 's1', 'q1', 'b1', 'b2']);
  });

  test('what waits for somebody else is left to them, as on For me', () => {
    const rows = taskPanel(stateOf(), (id) => id !== 'w2', { width: 80, rows: 8 }, w().work, plain);
    expect(texts(rows)[0]).toBe('11/18 done · 1 in progress · 1 wait for you · 1 stuck');
    expect(rows.some((row) => row.task === 'w2')).toBe(false);
  });

  test('a list longer than the room ends with how many more there are', () => {
    expect(texts(taskPanel(stateOf(), () => true, { width: 80, rows: 5 }, w().work, plain)).slice(3)).toEqual(['  ⚑ Rename the config · asks you', '  … +4']);
  });

  test('a short terminal folds the panel to one line with the running task, never wider than the terminal', () => {
    const rows = taskPanel(stateOf(), () => true, { width: 60, rows: 1 }, w().work, plain);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text.startsWith('11/18 done · 1 in progress')).toBe(true);
    expect(Bun.stringWidth(rows[0]?.text ?? '')).toBeLessThanOrEqual(60);
  });

  test('a project without tasks shows no panel at all', () => {
    expect(taskPanel(stateOf({ loose: [], running: [], waiting: [], stuck: [], counts: { running: 0, waiting: 0, stuck: 0, done: 0, total: 0 } }), () => true, { width: 80, rows: 8 }, w().work, plain)).toEqual([]);
  });

  test('every row fits 80 columns, however long the title', () => {
    const long = stateOf({ running: [{ id: 'r1', title: 'A'.repeat(200), agent: 'Coder', step: 'Build', activity: '', since: 0 }] });
    for (const row of taskPanel(long, () => true, { width: 79, rows: 8 }, w().work, plain)) expect(Bun.stringWidth(row.text)).toBeLessThanOrEqual(79);
  });
});

describe('running agents below the prompt', () => {
  const running = (n: number): RunningTask[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, agent: `Agent ${i}`, step: 'Build', activity: 'editing a file', since: 0 }));

  test('each agent with its task, step, activity and how long it has run', () => {
    expect(texts(agentRows(running(1), 2 * MINUTE + 5000, { width: 80, rows: 3 }, w().work, plain))).toEqual(['  ● Agent 0 · Task 0 · Build · editing a file  2m 05s']);
  });

  test('more agents than the room fold to how many more run', () => {
    expect(texts(agentRows(running(5), MINUTE, { width: 80, rows: 3 }, w().work, plain))).toEqual(['  ● Agent 0 · Task 0 · Build · editing a file  1m 00s', '  ● Agent 1 · Task 1 · Build · editing a file  1m 00s', '  ↓ 3 more']);
  });

  test('a narrow terminal cuts the words and keeps the time', () => {
    const [row] = texts(agentRows(running(1), MINUTE, { width: 30, rows: 3 }, w().work, plain));
    expect(row?.endsWith('1m 00s')).toBe(true);
    expect(Bun.stringWidth(row ?? '')).toBeLessThanOrEqual(30);
  });
});

describe('the status line below the prompt', () => {
  test('the mode with its key on the left, the counts across projects after it', () => {
    expect(statusBar('Discuss', 'shift+tab to switch', ['running 3', 'waiting for you 2'], 80, plain)).toBe('  ⏵ Discuss · shift+tab to switch · running 3 · waiting for you 2');
  });

  test('a narrow terminal drops the key first and never overflows', () => {
    expect(statusBar('Discuss', 'shift+tab to switch', ['running 3', 'waiting for you 2'], 44, plain)).toBe('  ⏵ Discuss · running 3 · waiting for you 2');
    expect(Bun.stringWidth(statusBar('Discuss', 'shift+tab to switch', ['running 3', 'waiting for you 2'], 20, plain))).toBeLessThanOrEqual(20);
  });
});
