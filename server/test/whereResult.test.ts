import { expect, test } from 'bun:test';
import { whereResult } from '../src/platform/whereResult.shared.js';

const delivered = (before: string, after: string) => JSON.stringify({ into: 'main', method: 'squash', branch: 'duck/x', before, after, files: [{ path: 'a.ts', added: 1, removed: 0 }, { path: 'b.ts', added: 2, removed: 1 }], cleanup: 'removed', at: 1 });

test('a finished task says where its result is: the pull request first, then what was merged, then the branch kept', () => {
  expect(whereResult({ branch: 'duck/x', pulls: [{ number: 12, url: 'https://h/p/12', state: 'merged', checks: 'passing' }] })).toEqual({ kind: 'pull', number: 12, url: 'https://h/p/12', state: 'merged', checks: 'passing' });
  expect(whereResult({ branch: 'duck/x', delivered: delivered('a1', 'b2') })).toEqual({ kind: 'merged', into: 'main', files: 2 });
  expect(whereResult({ branch: 'duck/x', delivered: delivered('a1', 'a1'), kept_branch: 'keep/x' })).toEqual({ kind: 'branch', branch: 'keep/x' });
  expect(whereResult({ branch: null })).toBeNull();
});
