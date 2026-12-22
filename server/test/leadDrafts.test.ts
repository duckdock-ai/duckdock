import { signedBy } from '../src/people/people.ee.js';
import { currentConversation, getConversation, updateConversation } from '../src/db.js';
import { conversationShown } from '../src/chat/chatShown.js';
import { present } from '../src/platform/present.shared.js';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createProject, getProject, listAgents, listTasks, taskNeeds } from '../src/db.js';
import '../src/tasks/taskCommands.js';
import { agentCreate, agentUpdate } from '../src/agents/agentCommands.js';
import '../src/knowledge/skillCommands.js';
import { leadPrompt } from '../src/chat/chat.js';
import { draftConfirmed, draftDiscard, draftSave, openDraft, propose } from '../src/chat/drafts.js';
import { plainTool, type Desk } from '../src/chat/leadDesk.js';
import { commandNamed, CommandError, run, type Effect } from '../src/platform/command.js';
import { onAnnounced } from '../src/platform/bus.js';
import { shownDraftKeys, type Draft } from '../src/platform/draft.shared.js';
import { projectPartOf } from '../src/platform/settingPlaces.shared.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { scratch } from './kit/temp.js';

const project = createProject({ name: 'Drafts', repo_path: scratch('drafts'), base_branch: 'main', slots: 1 });
const conversationId = currentConversation(project.id, signedBy()).id;
const lead = { kind: 'lead' as const, projectId: project.id, conversationId, mode: 'auto' as const, confirmed: draftConfirmed };
const desk: Desk = {
  project, turn: { text: '', images: [], asked: true }, signal: new AbortController().signal, lead,
  tool: plainTool,
};
const operator = { kind: 'operator' as const };

function proposed(name: string, more: Record<string, unknown> = {}) {
  const command = commandNamed('agent.create');
  if (!command) throw new Error('agent.create is not registered');
  const input = { name, about: 'Reviews changes', read_only: true, ...more };
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(desk, `The ${name} agent`, [{ command, input, title: name }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  return { answer, draft };
}

test('the lead cannot save what belongs to the person without a draft', () => {
  expect(() => run(agentCreate, { name: 'Sneaky' }, lead)).toThrow(CommandError);
  expect(listAgents().some((a) => a.name === 'Sneaky')).toBe(false);
});

test('a draft opens the agent form and saves nothing until the person saves it', async () => {
  const { answer, draft } = proposed('Reviewer one');
  expect(draft.items[0]?.place).toEqual({ view: 'agents', item: 'new' });
  expect(openDraft(conversationId)?.id).toBe(draft.id);
  expect(listAgents().some((a) => a.name === 'Reviewer one')).toBe(false);
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: true, input: { ...draft.items[0]?.input, name: 'Reviewer two' } }] }, operator);
  await answer;
  expect(listAgents().find((a) => a.name === 'Reviewer two')?.read_only).toBe(1);
  expect(openDraft(conversationId)).toBeNull();
});

test('an open draft comes back with the conversation, so a reload shows it again', async () => {
  const { answer, draft } = proposed('Reviewer after reload');
  const conversation = present(getConversation(conversationId), 'the conversation');
  expect(conversationShown(conversation, operator).draft?.id).toBe(draft.id);
  run(draftDiscard, { project_id: project.id, id: draft.id }, operator);
  await answer;
  expect(conversationShown(conversation, operator).draft).toBeNull();
});

test('a discarded draft leaves nothing behind', async () => {
  const { answer, draft } = proposed('Reviewer three');
  run(draftDiscard, { project_id: project.id, id: draft.id }, operator);
  expect(await answer).toContain('did not save');
  expect(listAgents().some((a) => a.name === 'Reviewer three')).toBe(false);
});

test('a batch of skills is one draft that the person takes item by item, with the text it will write', async () => {
  const command = commandNamed('skill.create');
  if (!command) throw new Error('skill.create is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const skill = (name: string) => ({ command, input: { name, description: `Use for ${name}`, instructions: `Do ${name} well.` }, title: name });
  const answer = propose(desk, 'Two skills', [skill('draft-one'), skill('draft-two')]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  expect(draft.items.map((item) => [item.card, item.change?.before, item.change?.after.includes('Do draft-one well.')])).toEqual([[true, '', true], [true, '', false]]);
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: false }, { take: true }] }, operator);
  const saved = await answer;
  expect(JSON.stringify(saved)).toContain('"saved":true');
  expect(commandNamed('skill.list')?.run({}, operator)).toBeDefined();
  expect(JSON.stringify(commandNamed('skill.list')?.run({}, operator))).toContain('draft-two');
  expect(JSON.stringify(commandNamed('skill.list')?.run({}, operator))).not.toContain('draft-one');
});

test('a draft of project settings opens the section of the first setting it changes', () => {
  const update = commandNamed('project.update');
  if (!update) throw new Error('project.update is not registered');
  const placed = (input: Record<string, unknown>) => {
    const shown: Draft[] = [];
    const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
    void propose(desk, 'Settings', [{ command: update, input: { id: project.id, ...input }, title: 'Settings' }]);
    stop();
    const draft = shown[0];
    if (!draft) throw new Error('no draft was shown');
    run(draftDiscard, { project_id: project.id, id: draft.id }, operator);
    return draft.items[0];
  };
  expect(placed({ hosts: ['registry.npmjs.org'] })).toMatchObject({ place: { view: 'settings', section: 'project', item: 'access' }, card: true });
  expect(placed({ slots: 3 })?.place).toEqual({ view: 'settings', section: 'project', item: 'basics' });
  expect(placed({ task_budget_tokens: 1_000 })?.place?.item).toBe('spending');
  expect(projectPartOf('isolation')).toBe('access');
  expect(projectPartOf('statuses')).toBe('fields');
});

function settingsDraft(input: Record<string, unknown>) {
  const update = commandNamed('project.update');
  if (!update) throw new Error('project.update is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(desk, 'Settings', [{ command: update, input: { id: project.id, ...input }, title: 'Settings' }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  return { answer, draft };
}

test('a draft of hosts adds them to the hosts the project has and shows the whole list', async () => {
  run(projectUpdate, { id: project.id, remove_hosts: ['registry.npmjs.org'] }, operator);
  run(projectUpdate, { id: project.id, hosts: ['*.github.com'] }, operator);
  const { answer, draft } = settingsDraft({ hosts: ['registry.npmjs.org'] });
  expect(draft.items[0]?.change).toEqual({ field: 'hosts', before: '*.github.com', after: '*.github.com\nregistry.npmjs.org' });
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: true, input: draft.items[0]?.input }] }, operator);
  await answer;
  expect(JSON.parse(getProject(project.id)?.hosts ?? '[]')).toEqual(['*.github.com', 'registry.npmjs.org']);
});

test('a host leaves the list only when it is named to remove, and the draft shows it go', () => {
  const { draft } = settingsDraft({ remove_hosts: ['*.github.com'] });
  run(draftDiscard, { project_id: project.id, id: draft.id }, operator);
  expect(draft.items[0]?.change).toEqual({ field: 'hosts', before: '*.github.com\nregistry.npmjs.org', after: 'registry.npmjs.org' });
});

test('a draft of project settings shows the settings, not the id of the project', () => {
  const { draft } = settingsDraft({ slots: 2 });
  run(draftDiscard, { project_id: project.id, id: draft.id }, operator);
  expect(shownDraftKeys(draft.items[0]?.input ?? {})).toEqual(['slots']);
});

test('a drafted agent says whether it may reach the internet, and the person can keep it off', async () => {
  for (const command of [agentCreate, agentUpdate]) expect(command.description).toContain('internet (off');
  expect(leadPrompt('Drafts', 'main')).toContain('internet "off"');
  const { answer, draft } = proposed('Offline reviewer', { internet: 'off' });
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: true, input: draft.items[0]?.input }] }, operator);
  await answer;
  expect(listAgents().find((a) => a.name === 'Offline reviewer')?.internet).toBe('off');
});

test('the lead reads that hosts are added and removed by name', () => {
  expect(projectUpdate.description).toContain('hosts (names to add');
  expect(projectUpdate.description).toContain('remove_hosts');
});

test('a draft in a shared conversation saves with the rights of the person who presses Save, not of its owner', async () => {
  const ann = { id: 'person-ann', name: 'Ann', effects: ['read', 'write', 'destructive'] as Effect[], manage: true };
  const cal = { id: 'person-cal', name: 'Cal', effects: ['read', 'write'] as Effect[], manage: false };
  const annTalk = currentConversation(project.id, ann.id);
  updateConversation(annTalk.id, { shared: 1 });
  const annDesk: Desk = { ...desk, turn: { text: '', images: [], asked: true, sender: ann }, lead: { ...lead, conversationId: annTalk.id, behalf: ann } };
  const command = commandNamed('skill.create');
  if (!command) throw new Error('skill.create is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(annDesk, 'A skill', [{ command, input: { name: 'pressed-by-cal', description: 'Use it', instructions: 'Do it.' }, title: 'pressed-by-cal' }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: true }] }, { kind: 'operator', person: cal });
  expect(JSON.stringify(await answer)).toContain('"saved":false');
  expect(JSON.stringify(commandNamed('skill.list')?.run({}, operator))).not.toContain('pressed-by-cal');
});

test('a plan with an epic and tasks that wait for each other is one draft: later changes name earlier ones by ref', async () => {
  const command = commandNamed('task.create');
  if (!command) throw new Error('task.create is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const task = (title: string, ref: string, more: Record<string, unknown> = {}) => ({ command, ref, title, input: { project_id: project.id, title, ...more } });
  const answer = propose(desk, 'A plan', [task('Plan epic', 'epic', { kind: 'epic' }), task('Plan step one', 'one', { parent_id: 'ref:epic' }), task('Plan step two', 'two', { parent_id: 'ref:epic', needs: ['ref:one'] })]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  expect(draft.items.map((item) => item.ref)).toEqual(['epic', 'one', 'two']);
  run(draftSave, { project_id: project.id, id: draft.id }, operator);
  await answer;
  const made = listTasks().filter((one) => one.title.startsWith('Plan '));
  const named = (title: string) => made.find((one) => one.title === title);
  expect(named('Plan step one')?.parent_id).toBe(named('Plan epic')?.id ?? 'missing');
  expect(named('Plan step two')?.parent_id).toBe(named('Plan epic')?.id ?? 'missing');
  expect(taskNeeds(named('Plan step two') ?? {})).toEqual([named('Plan step one')?.id ?? 'missing']);
});

test('what the person saves from a draft is marked saved, so the interface does not replay it as the lead agent\'s own change', async () => {
  const command = commandNamed('task.create');
  if (!command) throw new Error('task.create is not registered');
  const drafts: Draft[] = [];
  const points: { saved?: boolean | undefined }[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) drafts.push(event.draft); }, point: (event) => { points.push(event); } });
  const answer = propose(desk, 'One task', [{ command, title: 'Saved by the person', input: { project_id: project.id, title: 'Saved by the person' } }]);
  const draft = drafts[0];
  if (!draft) throw new Error('no draft was shown');
  run(draftSave, { project_id: project.id, id: draft.id }, operator);
  await answer;
  stop();
  expect(points.length).toBeGreaterThan(0);
  expect(points.every((point) => point.saved === true)).toBe(true);
});
