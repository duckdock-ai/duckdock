import { expect, test } from 'bun:test';
import { stableReleases } from '../../cli/src/lib/releases.js';

test('an update takes only stable versions, never a canary or a release claim', () => {
  const listed = ['v0.2.1-canary.202612140641', 'v0.2.0-rc.2', 'v0.2.0', 'v0.1.0', 'docs-v1'].join('\n');
  expect(stableReleases(listed)).toEqual(['v0.2.0', 'v0.1.0']);
  expect(stableReleases('v0.2.1-canary.202612140641\n')).toEqual([]);
});
