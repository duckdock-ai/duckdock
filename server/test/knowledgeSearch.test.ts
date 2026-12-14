import { expect, test } from 'bun:test';
import { createProject, saveMemory, setSetting } from '../src/db.js';
import '../src/knowledge/chunks.js';
import { memoryBriefFor, memoryTools, type ToolContext } from '../src/knowledge/memory.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { linkedTools } from '../src/projects/linked.js';

setSetting('knowledge_terms_model', '');

const projectNamed = (name: string) => createProject({ name, repo_path: '', base_branch: 'main', slots: 1 });
const contextOf = (projectId: string, extra: Partial<ToolContext> = {}): ToolContext => ({ projectId, taskId: null, author: 'tester', readOnly: true, role: 'work', outcome: emptyOutcome(), ...extra });
const toolOf = <T extends { name: string }>(tools: T[], name: string): T => { const found = tools.find((t) => t.name === name); if (!found) throw new Error(`no tool ${name}`); return found; };

test('every finding of memory_search says whether a person confirmed it', async () => {
  const project = projectNamed('Trust labels');
  saveMemory({ project_id: project.id, kind: 'decision', title: 'Invoices are numbered per year', body: 'Invoice numbers restart every January.', author: 'operator', origin: 'person' });
  saveMemory({ project_id: project.id, kind: 'note', title: 'Invoice archive', body: 'Old invoices are kept in the archive bucket.', author: 'worker', origin: 'agent' });
  const answer = await toolOf(memoryTools, 'memory_search').run({ query: 'invoices' }, contextOf(project.id));
  expect(answer).toContain('Invoices are numbered per year (rule)');
  expect(answer).toContain('Invoice archive (note)');
});

test('the knowledge picked at the start of a task points to the section that matched', async () => {
  const project = projectNamed('Start pick');
  const page = saveMemory({ project_id: project.id, kind: 'note', title: 'Payments', body: '## Cards\nCards are charged at checkout.\n\n## Refunds\nRefunds go back to the original card within ten days.', author: 'operator', origin: 'person' });
  const brief = await memoryBriefFor(project.id, 'Speed up refunds');
  expect(brief).toContain(`[${page.id}] note: Payments › Refunds (rule)`);
});

test('linked_knowledge searches the other project the same way as memory_search', async () => {
  const other = projectNamed('Billing service');
  saveMemory({ project_id: other.id, kind: 'note', title: 'Webhook retries', body: 'A failed webhook is retried five times.', author: 'worker', origin: 'agent' });
  const project = projectNamed('Shop');
  const linked = [{ id: other.id, name: other.name, repo_path: '', base_branch: 'main', note: '' }];
  const answer = await toolOf(linkedTools, 'linked_knowledge').run({ project: other.name, query: 'webhook retried' }, contextOf(project.id, { linked }));
  expect(answer).toContain('Webhook retries (note)');
});
