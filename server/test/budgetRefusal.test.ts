import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { createConnection, createProject, deleteConnection, endRunRow, forgetSettingsStartingWith, listChat, newId, RUN_KIND, setConnection, setSetting, startRunRow } from '../src/db.js';
import { ConnectionRefused, requireConnection, seal } from '../src/agents/connections.js';
import { weightedOfDollars } from '../src/agents/prices.js';
import { modelFailure } from '../src/agents/providers.shared.js';
import { runFailedOf } from '../src/flows/systemProblems.js';
import { hereFailedLine } from '../src/here/hereRun.js';
import { chatBusy, sendChat } from '../src/chat/chat.js';
import { m } from '../src/platform/i18n.js';
import { untilIdle } from './kit/wait.js';
import { fakeServer } from './kit/server.js';

const asked: string[] = [];
const server = fakeServer((request) => { asked.push(new URL(request.url).pathname); return Response.json({ data: [{ id: 'own-model', object: 'model' }] }); });
const project = createProject({ name: 'Budget refusal', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const gift = createConnection({ name: 'Gift credits', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: 'gpt-5-mini', secret: seal('key') });
setConnection(gift.id, { ok: 1, checked: Date.now(), budget: weightedOfDollars(3), budget_period: 'none' });
const id = newId();
startRunRow({ id, kind: RUN_KIND.lead, projectId: project.id, agent: 'Lead', runtime: 'duckdock', model: 'gpt-5-mini', connectionId: gift.id });
endRunRow(id, 'ok', { tokens_in: 0, tokens_out: 0, weighted: weightedOfDollars(3.5) }, 'gpt-5-mini');
setSetting('chat_runtime', 'duckdock');
setSetting('chat_connection', gift.id);
afterAll(() => { server.stop(); deleteConnection(gift.id); forgetSettingsStartingWith('chat_connection'); forgetSettingsStartingWith('chat_runtime'); });
const said = m().budgetSpent('Gift credits', 3.5, 3, 'usd');

test('a used-up budget refuses the connection with the budget reason and what was spent of what', async () => {
  const refused = await requireConnection({ runtime: 'duckdock', connection_id: gift.id, model: '' }).catch((e: unknown) => e);
  expect(refused).toBeInstanceOf(ConnectionRefused);
  expect(refused instanceof ConnectionRefused ? [refused.reason, refused.message] : []).toEqual(['budget', said]);
  expect(said).toContain('$3.50 of $3.00');
});

test('the lead says the budget is used up, not that the connection is broken, and asks the model nothing', async () => {
  asked.length = 0;
  sendChat(project.id, 'Hello');
  await untilIdle(() => chatBusy(currentConversation(project.id, signedBy()).id), 'the chat to be idle');
  const failure = listChat(currentConversation(project.id, signedBy()).id).findLast((line) => line.role === 'failure');
  expect(failure ? modelFailure(failure.text) : undefined).toEqual({ reason: 'budget', detail: said });
  expect(asked.filter((path) => path.endsWith('/chat/completions'))).toEqual([]);
});

test('a task run refused by the budget is recorded as a budget failure, not an unknown one', () => {
  expect(runFailedOf({ error: said, refused: said, refusedFor: 'budget', connectionId: gift.id })?.failure).toBe('budget');
});

test('a folder session shows the budget refusal as it is', () => {
  expect(hereFailedLine(new ConnectionRefused(said, 'budget'))).toBe(said);
  expect(hereFailedLine(new Error('boom'))).toBe(m().here.failed('boom'));
});

test('an amount under a hundredth of a cent keeps its first digits', () => {
  expect(m().budgetSpent('Tiny', 0.000012, 0.00001, 'usd')).toContain('$0.000012 of $0.000010');
  expect(m().budgetSpent('Small', 0.0031, 0.003, 'usd')).toContain('$0.0031 of $0.0030');
});
