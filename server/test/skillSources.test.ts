import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { skillSource } from '../src/knowledge/skillCommands.js';
import { listSkills, runSkills } from '../src/knowledge/skills.js';
import { run } from '../src/platform/command.js';

const operator = { kind: 'operator' } as const;
const project = { id: 'p', repo_path: join(homedir(), 'no-project') };
function ownSkill(name: string): void {
  const folder = join(homedir(), '.claude', 'skills', name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: A skill of my own\n---\nDo it.\n`);
}
const named = (name: string) => listSkills().find((skill) => skill.name === name);

test('the skills of the person\'s own folder are turned off as a whole, and so is one added there later', () => {
  ownSkill('my-habit');
  expect(named('my-habit')).toMatchObject({ scope: 'user', enabled: true, sourceOn: true });
  expect(runSkills(project, ['my-habit'], false).map((skill) => skill.name)).toEqual(['my-habit']);
  run(skillSource, { source: 'user', enabled: false }, operator);
  ownSkill('my-later-habit');
  expect(named('my-habit')).toMatchObject({ enabled: false, sourceOn: false });
  expect(named('my-later-habit')).toMatchObject({ enabled: false, sourceOn: false });
  expect(runSkills(project, ['my-habit', 'my-later-habit'], false)).toEqual([]);
  expect(listSkills().filter((skill) => skill.scope === 'bundled').every((skill) => skill.sourceOn)).toBe(true);
  run(skillSource, { source: 'user', enabled: true }, operator);
  expect(named('my-habit')).toMatchObject({ enabled: true, sourceOn: true });
});
