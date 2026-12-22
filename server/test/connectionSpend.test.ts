import { expect, test } from 'bun:test';
import { createConnection, createProject, type Connection, deleteConnection, endRunRow, getConnection, newId, setConnection, RUN_KIND, startRunRow } from '../src/db.js';
import { connectionSpend, budgetWindow } from '../src/agents/connectionSpend.js';
import { connectionSpendOf, connectionUpdate } from '../src/agents/connectionCommands.js';
import { requireConnection, seal } from '../src/agents/connections.js';
import { pricedOf } from '../src/agents/prices.js';
import { checkRun } from '../src/agents/checkRuns.js';
import { runSpend } from '../src/agents/runSpend.js';
import { run, type Actor } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';

const operator: Actor = { kind: 'operator' };
const CENT = 0.01;
const project = createProject({ name: 'Spend through connections', repo_path: '/nowhere', base_branch: 'main', slots: 1 });

function spent(connectionId: string, model: string, tokens_in: number, tokens_out: number) {
  const id = newId();
  startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, agent: 'Coder', runtime: 'duckdock', model, connectionId });
  endRunRow(id, 'ok', pricedOf(model, { tokens_in, tokens_out }), model);
}

function made(fields: Parameters<typeof createConnection>[0]) {
  const id = createConnection(fields).id;
  const connection = setConnection(id, { ok: 1, checked: Date.now() });
  if (!connection) throw new Error('not saved');
  return connection;
}

test('an API key connection shows what DuckDock spent through it in dollars at list prices', () => {
  const openai = made({ name: 'OpenAI', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  try {
    spent(openai.id, 'gpt-5-mini', 1_000_000, 0);
    spent(openai.id, 'gpt-5-mini', 0, 1_000_000);
    const shown = run(connectionSpendOf, { id: openai.id }, operator);
    expect(shown.unit).toBe('usd');
    expect(shown.today).toBeCloseTo(2.25, 2);
    expect(shown.month).toBeCloseTo(2.25, 2);
    expect(shown.total).toBeCloseTo(2.25, 2);
    expect(shown.unpriced).toEqual([]);
    expect(shown.budget).toBeNull();
  } finally {
    deleteConnection(openai.id);
  }
});

test('a remote model without a known price is named, since its figures are an estimate at the reference price', () => {
  const remote = made({ name: 'Own server', runtime: 'claude-code', auth: 'endpoint', base_url: 'https://models.example.com', models: 'house-model' });
  try {
    spent(remote.id, 'house-model', 1000, 10);
    const shown = run(connectionSpendOf, { id: remote.id }, operator);
    expect(shown.unpriced).toEqual(['house-model']);
    expect(shown.here).toBe(false);
    expect(shown.total).toBeGreaterThan(0);
  } finally {
    deleteConnection(remote.id);
  }
});

function ranThrough(c: Connection, model: string) {
  return async () => {
    await checkRun(c, 'duckdock', model, async () => ({ spent: { tokens_in: 323_854, tokens_out: 8825 }, model }));
    const work = runSpend(model);
    work.servedBy(c);
    work.pulse({ started: 0, input: 41_733, tokens: 5391, thinking: null, thought: 0 });
    const id = newId();
    startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, agent: 'Coder', runtime: 'duckdock', model, connectionId: c.id });
    endRunRow(id, 'ok', work.total(), model);
    return run(connectionSpendOf, { id: c.id }, operator);
  };
}

test('a local engine on this machine costs nothing, whatever the model is called', async () => {
  for (const [provider, base_url] of [['ollama', 'http://localhost:11434/v1'], ['lmstudio', 'http://127.0.0.1:1234/v1'], ['ollama', 'http://[::1]:11434/v1']] as const) {
    const here = made({ name: 'Local engine', runtime: 'duckdock', auth: 'endpoint', provider, base_url, models: 'qwen3:1.7b' });
    try {
      const shown = await ranThrough(here, 'qwen3:1.7b')();
      expect({ base_url, total: shown.total, unpriced: shown.unpriced, here: shown.here }).toEqual({ base_url, total: 0, unpriced: [], here: true });
    } finally {
      deleteConnection(here.id);
    }
  }
});

test('an unknown address on this machine keeps the estimate until the person says it runs here', async () => {
  const proxy = made({ name: 'Gateway', runtime: 'duckdock', auth: 'endpoint', provider: 'custom', base_url: 'http://127.0.0.1:4000/v1', models: 'house-model' });
  try {
    const before = await ranThrough(proxy, 'house-model')();
    expect(before.here).toBe(false);
    expect(before.total).toBeGreaterThan(0);
    expect(before.unpriced).toEqual(['house-model']);
    run(connectionUpdate, { id: proxy.id, runs_here: true }, operator);
    const marked = getConnection(proxy.id);
    if (!marked) throw new Error('not saved');
    const after = await ranThrough(marked, 'house-model')();
    expect(after.here).toBe(true);
    expect(after.unpriced).toEqual([]);
    expect(after.total).toBe(before.total);
  } finally {
    deleteConnection(proxy.id);
  }
});

test('a local engine kind reached at a remote address is priced', async () => {
  const cloud = made({ name: 'Ollama in the cloud', runtime: 'duckdock', auth: 'endpoint', provider: 'ollama', base_url: 'https://ollama.example.com/v1', models: 'qwen3:1.7b' });
  try {
    const shown = await ranThrough(cloud, 'qwen3:1.7b')();
    expect(shown.here).toBe(false);
    expect(shown.total).toBeGreaterThan(0);
  } finally {
    deleteConnection(cloud.id);
  }
});

test('a budget in dollars shows what is left and stops new runs once it is used up', async () => {
  const openai = made({ name: 'Gift credits', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  try {
    run(connectionUpdate, { id: openai.id, budget: { amount: 3, period: 'none', since: null } }, operator);
    spent(openai.id, 'gpt-5-mini', 0, 1_000_000);
    const before = run(connectionSpendOf, { id: openai.id }, operator).budget;
    expect(before?.limit).toBeCloseTo(3, 2);
    expect(before?.spent).toBeCloseTo(2, 2);
    expect(before?.left).toBeCloseTo(1, 2);
    expect(before?.resets).toBeNull();
    expect((await requireConnection({ runtime: 'codex', connection_id: openai.id, model: '' })).id).toBe(openai.id);
    spent(openai.id, 'gpt-5-mini', 0, 1_000_000);
    expect(run(connectionSpendOf, { id: openai.id }, operator).budget?.left).toBe(0);
    await expect(requireConnection({ runtime: 'codex', connection_id: openai.id, model: '' })).rejects.toThrow(m().budgetSpent('Gift credits', 4, 3, 'usd'));
  } finally {
    deleteConnection(openai.id);
  }
});

test('a budget counts only spend from its start date', () => {
  const openai = made({ name: 'From tomorrow', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  try {
    spent(openai.id, 'gpt-5-mini', 0, 1_000_000);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    run(connectionUpdate, { id: openai.id, budget: { amount: 5, period: 'none', since: tomorrow } }, operator);
    expect(run(connectionSpendOf, { id: openai.id }, operator).budget?.spent).toBe(0);
  } finally {
    deleteConnection(openai.id);
  }
});

test('a subscription connection keeps its budget in tokens', () => {
  const plan = made({ name: 'Plan', runtime: 'claude-code', auth: 'local' });
  try {
    run(connectionUpdate, { id: plan.id, budget: { amount: 5000, period: 'day', since: null } }, operator);
    const shown = run(connectionSpendOf, { id: plan.id }, operator);
    expect(shown.unit).toBe('tokens');
    expect(shown.budget?.limit).toBe(5000);
    expect(shown.budget?.resets).toBe(new Date().setHours(24, 0, 0, 0));
  } finally {
    deleteConnection(plan.id);
  }
});

test('spend of past months counts in the total and not in this month', () => {
  const openai = made({ name: 'Old spend', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  try {
    spent(openai.id, 'gpt-5-mini', 0, 1_000_000);
    const later = new Date();
    later.setMonth(later.getMonth() + 2);
    const shown = connectionSpend(getConnection(openai.id) ?? openai, later.getTime());
    expect(shown.today).toBe(0);
    expect(shown.month).toBe(0);
    expect(Math.abs(shown.total - 2)).toBeLessThan(CENT);
  } finally {
    deleteConnection(openai.id);
  }
});

test('a monthly budget renews on the day of its start date', () => {
  const since = new Date(2026, 0, 15).getTime();
  expect(budgetWindow('month', since, new Date(2026, 2, 20, 10).getTime())).toEqual({ from: new Date(2026, 2, 15).getTime(), resets: new Date(2026, 3, 15).getTime() });
  expect(budgetWindow('month', since, new Date(2026, 2, 10, 10).getTime())).toEqual({ from: new Date(2026, 1, 15).getTime(), resets: new Date(2026, 2, 15).getTime() });
  expect(budgetWindow('month', new Date(2026, 0, 31).getTime(), new Date(2026, 1, 28, 12).getTime())).toEqual({ from: new Date(2026, 1, 28).getTime(), resets: new Date(2026, 2, 31).getTime() });
  expect(budgetWindow('month', null, new Date(2026, 4, 9).getTime())).toEqual({ from: new Date(2026, 4, 1).getTime(), resets: new Date(2026, 5, 1).getTime() });
  expect(budgetWindow('none', since, Date.now())).toEqual({ from: since, resets: null });
  expect(budgetWindow('none', null, Date.now())).toEqual({ from: 0, resets: null });
});

test('a budget whose start is still ahead counts nothing yet', () => {
  const ahead = new Date(2026, 5, 1).getTime();
  expect(budgetWindow('month', ahead, new Date(2026, 4, 9).getTime()).from).toBe(ahead);
  expect(budgetWindow('day', ahead, new Date(2026, 4, 9).getTime()).from).toBe(ahead);
});

test('a budget under a cent is named with its digits when it stops a run', () => {
  expect(m().budgetSpent('Tiny', 0.0031, 0.003, 'usd')).toContain('$0.0031 of $0.0030');
  expect(m().budgetSpent('Gift', 200, 200, 'usd')).toContain('$200.00 of $200.00');
});
