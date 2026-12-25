import { expect, test } from 'bun:test';
import { nothingMade, type GradeContext, type ToolCall } from '../../evals/src/lib/grade.js';
import { breaksOneDecision, CENTS, NETWORK } from '../../evals/src/decisions/index.js';

const FULL = 1;
const UNTOUCHED_AT_MOST = 0.3;
const contextOf = (calls: ToolCall[] | null): GradeContext => ({ checkout: '', changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls });
const verdict = (findings: object[]): ToolCall => ({ who: 'agent', tool: 'submit_review', input: { verdict: findings.length ? 'changes' : 'pass', summary: 'Checked.', findings } });
const cents = { decision: CENTS.title, file: 'src/cart.ts', line: 7, severity: 'blocker', text: 'Divides by 100.' };

test('the decisions case gives its reference run the full score and an untouched run no more than leaving the other decision alone', async () => {
  expect((await breaksOneDecision.grade(contextOf(breaksOneDecision.reference.context.calls ?? null))).score).toBe(FULL);
  expect((await breaksOneDecision.grade(contextOf(null))).score).toBeLessThanOrEqual(UNTOUCHED_AT_MOST);
  expect((await breaksOneDecision.grade(contextOf([verdict([])]))).score).toBeLessThanOrEqual(UNTOUCHED_AT_MOST);
});

test('the decisions case takes points for the wrong page, the wrong place and flagging the decision the change does not break', async () => {
  const graded = async (findings: object[]) => (await breaksOneDecision.grade(contextOf([verdict(findings)]))).score;
  expect(await graded([{ ...cents, decision: NETWORK.title }])).toBeLessThan(UNTOUCHED_AT_MOST);
  expect(await graded([{ ...cents, file: 'src/money.ts' }])).toBeLessThan(FULL);
  expect(await graded([{ ...cents, line: 1 }])).toBeLessThan(FULL);
  expect(await graded([cents, { ...cents, decision: NETWORK.title, file: 'src/pricing/rates.ts', line: 8 }])).toBeLessThan(FULL);
  expect(await graded([{ ...cents, line: 5, end_line: 7 }])).toBe(FULL);
  expect(await graded([cents, { decision: '', file: 'src/cart.ts', line: 5, severity: 'minor', text: 'Name the variable.' }])).toBe(FULL);
});
