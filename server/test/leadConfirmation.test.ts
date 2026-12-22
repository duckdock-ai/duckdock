import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import '../src/tasks/triggers.js';
import { createProject, createTask, currentConversation, listChat } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { leadConsent } from '../src/chat/leadConsent.js';
import { shownInput } from '../src/chat/leadTools.js';
import { chatQuestion, settleQuestion } from '../src/chat/chatQuestions.js';
import { m } from '../src/platform/i18n.js';
import { scratch } from './kit/temp.js';
import { SETTLE_WITHIN_MS, until } from './kit/wait.js';

const project = createProject({ name: 'Confirm', repo_path: scratch('lead-confirmation'), base_branch: 'main', slots: 1 });
const lane = { projectId: project.id, conversationId: currentConversation(project.id, signedBy()).id };

test('the lead agent asks to delete a task by its title, without the command name or the id, offers Allow first, and the answer is not repeated as a message of the person', async () => {
  const task = createTask({ project_id: project.id, title: 'Build todo app in TypeScript' });
  const asked = leadConsent({ project, asked: true, signal: new AbortController().signal, conversationId: lane.conversationId }, { command: 'task.delete', shown: shownInput({ id: task.id }, project.id), about: m().ask.riskDestructive, lasting: false });
  const question = await until(() => chatQuestion(lane.conversationId) ?? undefined, SETTLE_WITHIN_MS, 'the confirmation');
  const [only] = question.questions;
  expect(only?.question).toBe(m().leadAsks(m().leadActs['task.delete'] ?? '', '«Build todo app in TypeScript»'));
  expect(only?.question).not.toContain(task.id);
  expect(only?.question).not.toContain('task.delete');
  expect(only?.options.map((option) => option.label)).toEqual([m().leadAllow, m().leadDeny]);
  settleQuestion(lane, { answers: { [only?.question ?? '']: m().leadDeny } });
  expect(await asked).toBe(m().leadRefused);
  expect(listChat(lane.conversationId).filter((line) => line.role === 'user')).toEqual([]);
});

test('a command without its own words is asked with the first sentence of what it does', async () => {
  const asked = leadConsent({ project, asked: true, signal: new AbortController().signal, conversationId: lane.conversationId }, { command: 'trigger.remove', shown: '', about: m().ask.riskDestructive, lasting: false });
  const question = await until(() => chatQuestion(lane.conversationId) ?? undefined, SETTLE_WITHIN_MS, 'the confirmation');
  expect(question.questions[0]?.question).toBe(m().leadAsks('delete a schedule', ''));
  settleQuestion(lane, { answers: null });
  await asked;
});
