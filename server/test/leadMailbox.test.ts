import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, jest, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { createProject, currentConversation, getTask, listChat, noteReport, setTask, updateConversation } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { taskCancelFollowUp, taskCreate } from '../src/tasks/taskCommands.js';
import { taskApprove } from '../src/tasks/reviewCommands.js';
import { echoDecision, onNudge, onWaiting, watchAttention, type WaitingTask } from '../src/people/attention.js';
import { mailbox } from '../src/chat/mailbox.js';

const AFTER_THE_BATCH_MS = 16_000;
const project = createProject({ name: 'Mailbox', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const shown: WaitingTask[][] = [];
const nudged: string[] = [];
onWaiting((_, tasks) => { shown.push(tasks); });
onNudge((_, text) => { nudged.push(text); });
watchAttention();
afterAll(() => { jest.useRealTimers(); });

const made = (title: string) => run(taskCreate, { project_id: project.id, title }, { kind: 'operator' }).id;
const conversation = () => currentConversation(project.id, signedBy());

test('a task DuckDock holds shows the person a line and starts no turn of the lead agent', () => {
  jest.useFakeTimers();
  const held = made('Held result');
  noteReport(held, { held: { ts: Date.now(), text: 'The check failed twice.' } });
  setTask(held, { status: 'review' });
  jest.advanceTimersByTime(AFTER_THE_BATCH_MS);
  expect(shown).toEqual([[{ id: held, title: 'Held result', kind: 'waits for a decision' }]]);
  expect(nudged).toEqual([]);
});

test('the next message of the person brings the lead agent what happened since, once', () => {
  updateConversation(conversation().id, { session_id: 'session', resume_at: null });
  const first = mailbox(project.id, conversation());
  expect(first).toHaveLength(1);
  expect(first[0]).toContain('"Held result": waits for a decision');
  expect(mailbox(project.id, conversation())).toEqual([]);
  const stopped = made('Stopped one');
  setTask(stopped, { status: 'blocked' });
  const next = mailbox(project.id, conversation());
  expect(next.join('')).toContain('"Stopped one": returned or failed');
  expect(next.join('')).not.toContain('Held result');
});

test('a follow-up the person asked for brings the lead agent back once, not on every decision', () => {
  const planned = made('Step one');
  setTask(planned, { conversation_id: conversation().id, follow_up: 'propose step two' });
  const task = getTask(planned);
  if (!task) throw new Error('task missing');
  echoDecision(task, 'Accepted.', true);
  echoDecision(getTask(planned) ?? task, 'Accepted again.', true);
  expect(nudged).toHaveLength(1);
  expect(nudged[0]).toContain('propose step two');
});

test('after the person accepts a task, the next turn of the lead agent it came from names it as accepted, once', async () => {
  const done = made('Count the lines');
  setTask(done, { conversation_id: conversation().id }, false);
  noteReport(done, { held: { ts: Date.now(), text: 'No changes to the code. Read the result and accept it.' } });
  setTask(done, { status: 'review' });
  mailbox(project.id, conversation());
  await run(taskApprove, { id: done }, { kind: 'operator' });
  const told = mailbox(project.id, conversation()).join('');
  expect(told).toContain('Accepted: "Count the lines"');
  expect(mailbox(project.id, conversation()).join('')).not.toContain('Accepted');
});

const lead = () => ({ kind: 'lead' as const, projectId: project.id, mode: 'auto' as const, conversationId: conversation().id });
const studied = (title: string, followUp?: string) => {
  const id = run(taskCreate, { project_id: project.id, title, ...(followUp ? { follow_up: followUp } : {}) }, lead()).id;
  noteReport(id, { work: { by: 'Researcher', ts: Date.now(), summary: 'src holds cart.ts, price.ts and fetch.ts; prices are rounded in price.ts.', checks: [], criteria: [], unfinished: '' }, held: { ts: Date.now(), text: 'No changes to the code. Read the result and accept it.' } });
  setTask(id, { status: 'review' });
  return id;
};

test('a task the lead delegated with a follow-up brings it back once with the result, and the chat says it will', async () => {
  nudged.length = 0;
  const id = studied('Study src', 'write the two skills from this study');
  expect(listChat(currentConversation(project.id, signedBy()).id).some((line) => line.role === 'follow_up' && line.text.includes(id))).toBe(true);
  await run(taskApprove, { id }, { kind: 'operator' });
  expect(nudged).toHaveLength(1);
  expect(nudged[0]).toContain('write the two skills from this study');
  expect(nudged[0]).toContain('prices are rounded in price.ts');
});

test('without a follow-up, or once the person cancels it, an accepted task starts no turn of the lead', async () => {
  nudged.length = 0;
  await run(taskApprove, { id: studied('Study src again') }, { kind: 'operator' });
  const cancelled = studied('Study tests', 'write a testing skill');
  run(taskCancelFollowUp, { id: cancelled }, { kind: 'operator' });
  await run(taskApprove, { id: cancelled }, { kind: 'operator' });
  expect(nudged).toEqual([]);
});

const EPIC_TASKS = 20;
const REPLANNING = [3, 11];

test('in an epic of twenty tasks only the tasks whose result may change the plan bring the lead back, once each, to change the backlog', async () => {
  nudged.length = 0;
  const epic = run(taskCreate, { project_id: project.id, title: 'Shop in twenty steps', kind: 'epic' }, lead()).id;
  const ids = Array.from({ length: EPIC_TASKS }, (_, at) => {
    const id = run(taskCreate, { project_id: project.id, title: `Step ${at + 1}`, parent_id: epic, ...(REPLANNING.includes(at) ? { follow_up: `revise the steps after ${at + 1}` } : {}) }, lead()).id;
    noteReport(id, { work: { by: 'Coder', ts: Date.now(), summary: `Step ${at + 1} done.`, checks: [], criteria: [], unfinished: '' }, held: { ts: Date.now(), text: 'No changes to the code. Read the result and accept it.' } });
    setTask(id, { status: 'review' });
    return id;
  });
  for (const id of ids) await run(taskApprove, { id }, { kind: 'operator' });
  expect(nudged).toHaveLength(REPLANNING.length);
  expect(nudged.map((text) => text.includes('revise the steps after'))).toEqual([true, true]);
  for (const text of nudged) expect(text).toContain('only the tasks still in the backlog');
  for (const text of nudged) expect(text).toContain('that the plan stands');
});
