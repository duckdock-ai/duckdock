import { signedBy } from '../src/people/people.ee.js';
import { expect, setSystemTime, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { leadOptions } from './kit/lead.js';
import { addChat, createProject, currentConversation } from '../src/db.js';
import { LEAD_HOUR_AFTER_MS } from '../src/shapes/tokens.shared.js';
import { alwaysLoaded } from '../src/chat/leadTools.js';
import { optionsFor } from '../src/agents/adapters/claude.js';
import { listConnections, type Project } from '../src/db.js';
import { present } from '../src/platform/present.shared.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();


const project = createProject({ name: 'Prefix', repo_path: '/nowhere', base_branch: 'main', slots: 1 });

test('the lead agent keeps listings out of its prefix and asks for the one-hour cache only after the person was away', () => {
  for (const found of ['list_projects', 'list_workflow', 'command_shape']) expect(alwaysLoaded(found)).toBe(false);
  for (const kept of ['list_agents', 'list_tasks', 'create_task', 'task_details', 'command']) expect(alwaysLoaded(kept)).toBe(true);
  const ttl = () => { const options = leadOptions(project); return typeof options.settings === 'object' ? options.settings.promptCacheTtl : undefined; };
  expect(ttl()).toBe('5m');
  addChat(project.id, 'summary', JSON.stringify({ ms: 1, steps: 0, tokens: 1 }), { conversationId: currentConversation(project.id, signedBy()).id });
  expect(ttl()).toBe('5m');
  setSystemTime(new Date(Date.now() + LEAD_HOUR_AFTER_MS + 1));
  expect(ttl()).toBe('1h');
  setSystemTime();
});

test('the lead agent is not given the skill tool it may never call', async () => {
  const options = leadOptions(project);
  expect(options.tools).not.toContain('Skill');
  const asked = await options.canUseTool?.('Skill', { skill: 'any' }, { signal: new AbortController().signal, toolUseID: 'x', requestId: 'r' });
  expect(asked?.behavior).toBe('deny');
});
