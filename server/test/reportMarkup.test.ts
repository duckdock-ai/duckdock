import { expect, test } from 'bun:test';
import { createProject, createTask } from '../src/db.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';

const project = createProject({ name: 'Markup', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const contextOf = (): ToolContext => ({ projectId: project.id, taskId: createTask({ project_id: project.id, title: 'Scaffold' }).id, author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() });
const reportOf = (ctx: ToolContext) => {
  const tool = runToolsOf(ctx).find((one) => one.name === 'report_result');
  if (!tool) throw new Error('report_result is not offered');
  return tool;
};

const SAID = 'Scaffolded the Vite project in the working copy root.';
const LEAKED = `${SAID}</summary>\n<parameter name="changed_files">["package.json", "src/main.ts"]`;

test('a report whose summary swallowed the next parameter keeps only the summary and recovers the parameter', async () => {
  const ctx = contextOf();
  await reportOf(ctx).run({ summary: LEAKED, checks: [{ command: 'npm test', passed: true }] }, ctx);
  expect(ctx.outcome.result?.summary).toBe(SAID);
  expect(ctx.outcome.claimed.files).toEqual(['package.json', 'src/main.ts']);
  expect(ctx.outcome.result?.checks).toEqual([{ command: 'npm test', passed: true }]);
});

test('a parameter the call already gave is not replaced by the leaked one, and the summary is still cut', async () => {
  const ctx = contextOf();
  await reportOf(ctx).run({ summary: `${LEAKED}</parameter>`, changed_files: ['index.html'] }, ctx);
  expect(ctx.outcome.result?.summary).toBe(SAID);
  expect(ctx.outcome.claimed.files).toEqual(['index.html']);
});

test('markup that names no parameter of the tool stays in the text', async () => {
  const ctx = contextOf();
  const quoted = 'The template writes <parameter name="colour">red</parameter> into the page.';
  await reportOf(ctx).run({ summary: quoted }, ctx);
  expect(ctx.outcome.result?.summary).toBe(quoted);
});
