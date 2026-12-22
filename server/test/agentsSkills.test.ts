import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { listSkills } from '../src/knowledge/skills.js';
import { scratch } from './kit/temp.js';

const repo = scratch('agents-skills');
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const skill = (path: string, name: string) => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), `---\nname: ${name}\ndescription: ${path}\n---\n`); };

test('project skills in .agents/skills are read, and a name in both folders is listed once with the copy it shadows', () => {
  skill('.claude/skills/review-both/SKILL.md', 'review-both');
  skill('.agents/skills/review-both/SKILL.md', 'review-both');
  skill('.agents/skills/map-only-agents/SKILL.md', 'map-only-agents');
  const found = listSkills(repo).filter((one) => one.path.startsWith(repo));
  expect(found.map((one) => [one.name, one.scope, one.description, one.shadowed])).toEqual([
    ['map-only-agents', 'project', '.agents/skills/map-only-agents/SKILL.md', []],
    ['review-both', 'project', '.claude/skills/review-both/SKILL.md', [join(repo, '.agents/skills/review-both/SKILL.md')]],
  ]);
});
