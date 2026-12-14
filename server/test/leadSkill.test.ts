import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createProject } from '../src/db.js';
import { leadSystemPrompt } from '../src/chat/chat.js';
import { alwaysLoaded, leadToolList } from '../src/chat/leadTools.js';
import { plainTool, type Desk } from '../src/chat/leadDesk.js';
import { setSkillEnabled } from '../src/knowledge/skills.js';
import { DUCKDOCK_SKILL } from '../src/knowledge/skills.shared.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';

const before = getLanguage();
beforeAll(() => setLanguage('en'));
afterAll(() => { setLanguage(before); setSkillEnabled(DUCKDOCK_SKILL, true); });

const project = createProject({ name: 'Skillful', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const desk: Desk = { project, turn: { text: '', images: [] }, signal: new AbortController().signal, lead: { kind: 'lead', projectId: project.id }, tool: plainTool };
const said = (result: { content: { text: string }[] }) => result.content.map((part) => part.text).join('\n');
const skillRead = () => {
  const found = leadToolList(desk).find((one) => one.name === 'skill_read');
  if (!found) throw new Error('the lead agent has no skill_read');
  return found;
};

test('the lead agent always has skill_read and reads the duckdock skill and its references with it', async () => {
  expect(alwaysLoaded('skill_read')).toBe(true);
  const hub = said(await skillRead().handler({ name: DUCKDOCK_SKILL }));
  expect(hub).toContain('Never answer "DuckDock can\'t do that" from memory');
  expect(hub).toContain('references/forks-joins-and-templates.md');
  const forks = said(await skillRead().handler({ name: DUCKDOCK_SKILL, file: 'references/forks-joins-and-templates.md' }));
  expect(forks).toContain('**Blind:** the branches are shuffled');
});

test('the lead agent prompt points to the duckdock skill only while the skill is there to load', () => {
  const pointer = 'load the skill duckdock with skill_read';
  expect(leadSystemPrompt(project)).toContain(pointer);
  setSkillEnabled(DUCKDOCK_SKILL, false);
  expect(leadSystemPrompt(project)).not.toContain(pointer);
  setSkillEnabled(DUCKDOCK_SKILL, true);
});
