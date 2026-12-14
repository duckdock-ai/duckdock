import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAgent, createPipeline, deleteAgent } from '../src/db.js';
import { archiveUnusedSkills, dockSkillsDir, listSkills, setSkillEnabled } from '../src/knowledge/skills.js';
import { DAY_MS } from '../src/platform/units.js';

const LATER_DAYS = 40;
const names = ['referenced-by-agent', 'referenced-by-step', 'used-by-nobody'];
for (const name of names) {
  mkdirSync(join(dockSkillsDir(), name), { recursive: true });
  writeFileSync(join(dockSkillsDir(), name, 'SKILL.md'), `---\nname: ${name}\ndescription: A learned skill\nlearned: 2026-01-01\n---\nBody.\n`);
}
const agent = createAgent({ name: 'Skill keeper', skills: JSON.stringify(['referenced-by-agent']) });
createPipeline({ name: 'Skill flow', stages: [{ id: 'g', name: 'Group', agent_id: agent.id, kind: 'work', members: [{ id: 's', name: 'Step', agent_id: agent.id, kind: 'work', skills: ['referenced-by-step'] }] }], edges: [] });
afterAll(() => {
  deleteAgent(agent.id);
  for (const name of names) { rmSync(join(dockSkillsDir(), name), { recursive: true, force: true }); setSkillEnabled(name, true); }
});

test('a learned skill that an agent or a pipeline step names is never stale and never archived, however long it is not loaded', () => {
  const later = Date.now() + LATER_DAYS * DAY_MS;
  const stale = listSkills(undefined, later).filter((skill) => names.includes(skill.name)).map((skill) => [skill.name, skill.stale]);
  expect(stale).toEqual([['referenced-by-agent', false], ['referenced-by-step', false], ['used-by-nobody', true]]);
  expect(archiveUnusedSkills(later).filter((name) => names.includes(name))).toEqual(['used-by-nobody']);
});
