import { expect, test } from 'bun:test';
import { appliesChanges, copySourceOf, decisionOutcome, middleCut, outlookInDetails, reasonOf, type DecisionWords } from '../../web/src/tasks/decision.js';

const words: DecisionWords = {
  applyChanges: 'Apply changes', applyShort: 'Apply', decisionNothing: 'nothing to merge', decisionKept: 'the changes stay on the task branch', decisionSnapshot: 'the branch is removed, a snapshot is kept',
  decisionMerges: (label, into) => `${label} merges into ${into}`, decisionThen: (steps) => `then ${steps}`,
};
const branch = 'duckdock/161286c5-add-a-square-function-to-calc-';
const merge = { files: 1, conflicts: [], into: 'main' };

test('the decision says once what accepting does', () => {
  const merging = { branch, ahead: [{ name: 'Merge', kind: 'merge' }] };
  expect(decisionOutcome(words, merging, merge, 'Apply changes')).toBe('Apply merges into main');
  expect(decisionOutcome(words, merging, merge, 'Ship it')).toBe('Ship it merges into main');
  expect(decisionOutcome(words, merging, { ...merge, files: 0 }, 'Apply changes')).toBe('nothing to merge');
  expect(decisionOutcome(words, { branch: null }, null, 'Accept result')).toBe('nothing to merge');
  expect(decisionOutcome(words, { branch: null, ahead: [{ name: 'Publish', kind: 'command' }, { name: 'Tell the team', kind: 'notify' }] }, null, 'Ship it')).toBe('then Publish → Tell the team');
});

test('a long branch keeps its start and its end', () => {
  const cut = middleCut(branch);
  expect(cut.length).toBeLessThanOrEqual(28);
  expect(cut.startsWith('duckdock/161286c5')).toBe(true);
  expect(cut.endsWith('calc-')).toBe(true);
  expect(middleCut('duckdock/short')).toBe('duckdock/short');
});

test('Details says how the merge goes only when the title does not already say it', () => {
  expect(outlookInDetails({ behind: 0, conflicts: [] })).toBe(false);
  expect(outlookInDetails({ behind: 2, conflicts: [] })).toBe(true);
  expect(outlookInDetails({ behind: 2, conflicts: ['calc.js'] })).toBe(false);
});

test('a reason overrides a held decision, held by unmet criteria or by a hold alone, and is only a reason otherwise', () => {
  expect(reasonOf({ held: true }, 'agreed')).toEqual({ override: 'agreed' });
  expect(reasonOf({ held: false }, 'agreed')).toEqual({ why: 'agreed' });
  expect(reasonOf(undefined, 'agreed')).toEqual({ why: 'agreed' });
});

test('Apply changes is offered only when a merge follows and the branch holds a change', () => {
  const ahead = [{ name: 'Merge', kind: 'merge' }];
  expect(appliesChanges({ branch, ahead }, merge)).toBe(true);
  expect(appliesChanges({ branch, ahead }, { files: 0 })).toBe(false);
  expect(appliesChanges({ branch, ahead }, { files: 0, uncommitted: true })).toBe(true);
  expect(appliesChanges({ branch: null, ahead }, null)).toBe(false);
});

test('a spike says that accepting removes the branch and keeps a snapshot', () => {
  expect(decisionOutcome(words, { branch, ahead: [], kept_branch: 'snapshot' }, null, 'Accept')).toBe('the branch is removed, a snapshot is kept');
  expect(decisionOutcome(words, { branch, ahead: [], kept_branch: 'keep' }, null, 'Accept')).toBe('the changes stay on the task branch');
});

test('a task is asked for its changes only while it has a working copy', () => {
  expect(copySourceOf({ id: 't1', project_id: 'p1', worktree: '/work/t1' })).toEqual({ projectId: 'p1', copy: 't1' });
  expect(copySourceOf({ id: 't1', project_id: 'p1', worktree: null })).toBeNull();
  expect(copySourceOf({ id: 't1', project_id: 'p1' })).toBeNull();
});
