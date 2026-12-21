import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '../src/db.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { setSkillEnabled, skillsPrompt, taskSkills } from '../src/knowledge/skills.js';
import { WORKER_SKILL } from '../src/knowledge/skills.shared.js';
import { m } from '../src/platform/i18n.js';

afterAll(() => setSkillEnabled(WORKER_SKILL, true));

const project = createProject({ name: 'Worked', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-worker-')), base_branch: 'main', slots: 1 });
const POINTER = `load it with skill_read`;

test('every task agent gets the worker skill without anyone picking it, as one pointer line and not in the list of skills', () => {
  for (const chosen of [[], ['doubt'], ['doubt', 'model-check']]) {
    const attached = taskSkills(project, chosen, false);
    expect(attached.skills.map((one) => one.name)).toContain(WORKER_SKILL);
    expect(attached.listed.map((one) => one.name)).not.toContain(WORKER_SKILL);
    expect(attached.listed.map((one) => one.name).sort()).toEqual([...chosen].sort());
    expect(attached.pointer).toContain(WORKER_SKILL);
    expect(attached.pointer).toContain(POINTER);
    expect(attached.pointer.split('\n')).toHaveLength(1);
    expect(skillsPrompt(attached.listed)).not.toContain(WORKER_SKILL);
  }
  expect(taskSkills(project, [], true).skills.map((one) => one.name)).toContain(WORKER_SKILL);
});

test('a task agent reads the worker skill and its references on demand with skill_read', async () => {
  const { skills } = taskSkills(project, [], false);
  const ctx: ToolContext = { projectId: project.id, taskId: 't', author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome(), skills };
  const read = runToolsOf(ctx).find((one) => one.name === 'skill_read');
  if (!read) throw new Error('a task agent has no skill_read');
  const hub = await read.run({ name: WORKER_SKILL }, ctx);
  for (const file of ['handing-in-work.md', 'asking-or-deciding.md', 'project-knowledge.md', 'references-and-results.md', 'sandbox-and-access.md', 'budget-and-limits.md']) expect(hub).toContain(`references/${file}`);
  expect(await read.run({ name: WORKER_SKILL, file: 'references/handing-in-work.md' }, ctx)).toContain('only the commands a tool call of this run really ran');
  expect(await read.run({ name: WORKER_SKILL, file: 'references/sandbox-and-access.md' }, ctx)).toContain('TMPDIR');
  expect(await read.run({ skill: WORKER_SKILL }, ctx)).toBe(m().toolInputMissing('skill_read', ['name'], ['skill'], JSON.stringify(read.inputSchema)));
});

test('the pointer and the skill leave the run while the worker skill is off', () => {
  setSkillEnabled(WORKER_SKILL, false);
  const attached = taskSkills(project, ['doubt'], false);
  expect(attached.skills.map((one) => one.name)).not.toContain(WORKER_SKILL);
  expect(attached.pointer).toBe('');
  setSkillEnabled(WORKER_SKILL, true);
});
