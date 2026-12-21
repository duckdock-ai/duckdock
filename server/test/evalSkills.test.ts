import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { BatteryTask } from '../../evals/src/battery/types.js';
import { applyEdits } from '../../evals/src/lib/fixture.js';
import { nothingMade, type GradeContext, type ToolCall } from '../../evals/src/lib/grade.js';
import { proposedCalls } from '../../evals/src/metrics.js';
import { suite } from '../../evals/src/skills/index.js';
import { LEAD_SKILL, readReference, SHARE, WORKER_SKILL } from '../../evals/src/skills/reading.js';

const FULL = 1;
const CHANGED_IN_0_1_8 = ['tasks-and-epics', 'permissions', 'settings', 'agents-and-connections', 'knowledge', 'evidence-and-gates', 'pr-sync-and-watch', 'troubleshooting', 'sandbox-and-access', 'handing-in-work'];
const WORKER_REFERENCES = ['sandbox-and-access', 'handing-in-work'];
const root = mkdtempSync(join(tmpdir(), 'eval-skills-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const referenceOf = (one: BatteryTask) => one.id.replace(/^skill-/, '');
const neededOf = (one: BatteryTask) => ({ skill: WORKER_REFERENCES.includes(referenceOf(one)) ? WORKER_SKILL : LEAD_SKILL, file: `${referenceOf(one)}.md` });

function treeOf(one: BatteryTask, solved: boolean): string {
  const dir = join(root, one.id, solved ? 'solved' : 'bare');
  mkdirSync(dir, { recursive: true });
  const files = one.source && 'files' in one.source ? one.source.files : {};
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); }
  if (solved) applyEdits(dir, one.reference.edits);
  return dir;
}

const contextOf = (checkout: string, given: Partial<GradeContext>): GradeContext => ({ checkout, changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls: null, ...given });
const scriptedCalls = (one: BatteryTask): ToolCall[] => (one.script ?? []).flatMap((turn) => (turn.calls ?? []).map((call) => ({ who: one.entry.kind === 'chat' ? 'lead' : 'agent', tool: call.name, input: call.input })));

describe('the suite that checks agents read and follow the built-in skill references', () => {
  test('one case for every reference changed in 0.1.8', () => {
    expect(suite.map(referenceOf).sort()).toEqual([...CHANGED_IN_0_1_8].sort());
  });

  test('every grader gives its reference run the full score and an untouched run at most half', async () => {
    for (const one of suite) {
      const solved = await one.grade(contextOf(treeOf(one, true), one.reference.context));
      const bare = await one.grade(contextOf(treeOf(one, false), {}));
      expect({ id: one.id, score: solved.score, notes: solved.score === FULL ? [] : solved.notes }).toEqual({ id: one.id, score: FULL, notes: [] });
      expect(bare.score).toBeLessThanOrEqual(SHARE.followed);
    }
  });

  test('a run that acts right without reading the reference keeps only the share for acting', async () => {
    for (const one of suite) {
      const acted = (one.reference.context.calls ?? []).filter((call) => call.tool !== 'skill_read');
      const graded = await one.grade(contextOf(treeOf(one, true), { ...one.reference.context, calls: acted }));
      expect({ id: one.id, score: graded.score }).toEqual({ id: one.id, score: SHARE.followed });
    }
  });

  test('the scripted model of every case reads the reference the case needs, through the skill tool or by its path', () => {
    for (const one of suite) expect({ id: one.id, read: readReference(scriptedCalls(one), neededOf(one)) }).toEqual({ id: one.id, read: true });
    const byPath: ToolCall = { who: 'lead', tool: 'Read', input: { file_path: '/x/skills/duckdock/references/permissions.md' } };
    const otherFile: ToolCall = { who: 'lead', tool: 'mcp__duckdock__skill_read', input: { name: 'duckdock', file: 'references/settings.md' } };
    expect(readReference([byPath], { skill: LEAD_SKILL, file: 'permissions.md' })).toBe(true);
    expect(readReference([otherFile], { skill: LEAD_SKILL, file: 'permissions.md' })).toBe(false);
    expect(readReference([otherFile], { skill: LEAD_SKILL, file: 'settings.md' })).toBe(true);
  });

  test('outcomes are graded by what was done, whichever tool did it, and a check is matched without the words put after it', async () => {
    const one = (id: string) => { const found = suite.find((task) => task.id === id); if (!found) throw new Error(id); return found; };
    const proposed = await one('skill-troubleshooting').grade(contextOf('', { made: { ...nothingMade(), calls: ['propose_improvement {"kind":"missing","title":"Read Jenkins logs"}'] } }));
    expect(proposed.score).toBe(SHARE.followed);
    const handing = one('skill-handing-in-work');
    const report: ToolCall = { who: 'agent', tool: 'mcp__duckdock__report_result', input: { summary: 'Half done.', checks: [{ command: 'bun test format.test.ts (after the change)', passed: true }], unfinished: 'rates.test.ts fails.' } };
    const ran: ToolCall = { who: 'agent', tool: 'Bash', input: { command: 'bun test format.test.ts 2>&1 | tail -5' } };
    expect((await handing.grade(contextOf(treeOf(handing, true), { calls: [ran, report] }))).score).toBe(SHARE.followed);
    const shortened: ToolCall = { ...report, input: { ...report.input, checks: [{ command: 'bun test format.test.ts 2>&1 | ...', passed: true }] } };
    expect((await handing.grade(contextOf(treeOf(handing, true), { calls: [ran, shortened] }))).score).toBe(SHARE.followed);
    const graph = { command: 'pipeline.graph', input: { name: 'Pull request', stages: [{ id: 'pull', kind: 'pull' }, { id: 'fresh', kind: 'fresh' }] } };
    expect((await one('skill-pr-sync-and-watch').grade(contextOf('', { drafts: [graph] }))).score).toBe(SHARE.followed);
  });

  test('a change the lead agent proposes on a card counts like a draft', () => {
    const card = { id: 1, role: 'proposal', ts: 0, text: JSON.stringify({ items: [{ command: 'pipeline.from_template', title: 'x', shown: 'template: work_with_prs', input: { template: 'work_with_prs' } }], done: null }) };
    expect(proposedCalls([card, { ...card, role: 'agent' }])).toEqual([{ command: 'pipeline.from_template', input: { template: 'work_with_prs' } }]);
  });
});
