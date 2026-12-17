import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, currentConversation, listAgents } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import '../src/agents/agentCommands.js';
import '../src/knowledge/skillCommands.js';
import '../src/plugins/standard/library.js';
import { leadPrompt } from '../src/chat/chat.js';
import { draftConfirmed, draftSave, propose } from '../src/chat/drafts.js';
import { plainTool, type Desk } from '../src/chat/leadDesk.js';
import { commandNamed, run } from '../src/platform/command.js';
import { onAnnounced } from '../src/platform/bus.js';
import type { Draft } from '../src/platform/draft.shared.js';

const project = createProject({ name: 'Game', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-suggest-')), base_branch: 'main', slots: 1 });
const conversationId = currentConversation(project.id, signedBy()).id;
const lead = { kind: 'lead' as const, projectId: project.id, conversationId, mode: 'auto' as const, confirmed: draftConfirmed };
const desk: Desk = { project, turn: { text: '', images: [], asked: true }, signal: new AbortController().signal, lead, tool: plainTool };
const operator = { kind: 'operator' as const };

test('the lead agent looks for discipline skills in the installed skills and the marketplaces before it drafts an agent', () => {
  const prompt = leadPrompt(project.name, project.base_branch);
  for (const named of ['skill.list', 'marketplace.plugins', 'skills of the draft']) expect(prompt).toContain(named);
  for (const command of ['skill.list', 'marketplace.plugins']) expect(commandNamed(command)?.effect).toBe('read');
});

test('the person sees the suggested skills in the agent draft and keeps only the ones they choose', async () => {
  const command = commandNamed('agent.create');
  if (!command) throw new Error('agent.create is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(desk, 'The animation agent', [{ command, input: { name: 'Animator', about: 'Rigs and animates characters', skills: ['doubt', 'model-check'] }, title: 'Animator' }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  expect(draft.items[0]?.input.skills).toEqual(['doubt', 'model-check']);
  run(draftSave, { project_id: project.id, id: draft.id, items: [{ take: true, input: { ...draft.items[0]?.input, skills: ['doubt'] } }] }, operator);
  await answer;
  expect(listAgents().find((one) => one.name === 'Animator')?.skills).toBe(JSON.stringify(['doubt']));
});
