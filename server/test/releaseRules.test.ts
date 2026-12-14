import { describe, expect, test } from 'bun:test';
import {
  PARTS, canariesToPrune, canaryCore, canaryStamp, canaryTag, chooseParts, jobsToRun, nextAttempt, platformsOf, readParts,
  readRecord, releaseOfTag, unmetJobs, type Part,
} from '../../scripts/release-rules.js';

const COMMIT = 'a'.repeat(40);
const ALL: Part[] = [...PARTS];
const stableRecord = (parts: string[] = ALL) => JSON.stringify({ format: 1, kind: 'stable', version: '0.2.0', attempt: 1, commit: COMMIT, parts });
const canaryRecord = JSON.stringify({ format: 1, kind: 'canary', version: '0.1.1', commit: COMMIT, parts: ALL, publishAfter: 'build' });

describe('the parts a claim builds', () => {
  test('a claim starts from every part', () => {
    expect(chooseParts({})).toEqual(ALL);
  });

  test('a claim narrows or widens its parts and refuses an unknown or contradictory one', () => {
    expect(chooseParts({ drop: ['install'] })).not.toContain('install');
    expect(chooseParts({ only: ['checks'], add: ['linux'] })).toEqual(['checks', 'linux']);
    expect(() => chooseParts({ add: ['docker'] })).toThrow(/no release part is called docker/);
    expect(() => chooseParts({ add: ['linux'], drop: ['linux'] })).toThrow(/added and dropped/);
  });

  test('a release is published only when every desktop package of the channel was built', () => {
    expect(jobsToRun(ALL, 'stable')).toMatchObject({ 'desktop-builds': true, 'draft-stable': true, 'ship-canary': false });
    expect(jobsToRun(ALL, 'canary')).toMatchObject({ 'draft-stable': false, 'ship-canary': true });
    const noLinux = chooseParts({ drop: ['linux'] });
    expect(jobsToRun(noLinux, 'canary')).toMatchObject({ 'desktop-builds': true, 'ship-canary': false });
    expect(platformsOf(noLinux)).toEqual(['macos', 'windows']);
  });

  test('the parts handed to the workflow read back the same and nothing else does', () => {
    const parts = chooseParts({ drop: ['sbom'] });
    expect(readParts(JSON.parse(JSON.stringify(parts)))).toEqual(parts);
    expect(() => readParts({ checks: true })).toThrow(/not a list of release parts/);
    expect(() => readParts(['linux', 'checks'])).toThrow(/out of order/);
  });
});

describe('expecting job results', () => {
  const every = (result: string) => Object.fromEntries(['verify', 'install-test', 'desktop-builds', 'bill-of-materials', 'assemble', 'draft-stable', 'ship-canary'].map((job) => [job, { result }]));

  test('a job the claim left out must be skipped, every other job must succeed', () => {
    const parts = chooseParts({ drop: ['install'] });
    const results = { ...every('success'), 'install-test': { result: 'skipped' }, 'ship-canary': { result: 'skipped' } };
    expect(unmetJobs(results, ['verify', 'install-test', 'draft-stable', 'ship-canary'], parts, 'stable')).toEqual([]);
    expect(unmetJobs({ ...results, 'install-test': { result: 'success' } }, ['install-test'], parts, 'stable')).toEqual(['install-test ended success, wanted skipped']);
  });

  test('a failed or absent job stops the release', () => {
    expect(unmetJobs({ verify: { result: 'failure' } }, ['verify', 'bill-of-materials'], ALL, 'canary')).toEqual(['verify ended failure, wanted success', 'bill-of-materials ended without running, wanted success']);
    expect(() => unmetJobs({}, [], ALL, 'stable')).toThrow();
  });
});

describe('release records', () => {
  test('a stable candidate is vX.Y.Z-rc.N and releases vX.Y.Z', () => {
    expect(readRecord(stableRecord(), 'v0.2.0-rc.1', COMMIT)).toMatchObject({ kind: 'stable', version: '0.2.0', attempt: 1, parts: ALL });
    expect(releaseOfTag('v0.2.0-rc.1')).toEqual({ tag: 'v0.2.0', version: '0.2.0', kind: 'stable' });
  });

  test('a canary releases its own tag and says when it goes out', () => {
    expect(readRecord(canaryRecord, 'v0.1.1-canary.202612140641', COMMIT)).toMatchObject({ kind: 'canary', publishAfter: 'build' });
    expect(releaseOfTag('v0.1.1-canary.202612140641')).toEqual({ tag: 'v0.1.1-canary.202612140641', version: '0.1.1-canary.202612140641', kind: 'canary' });
  });

  test('a record for another commit, version, attempt or shape is refused', () => {
    expect(() => readRecord(stableRecord(), 'v0.2.0-rc.1', 'b'.repeat(40))).toThrow(/different version or commit/);
    expect(() => readRecord(stableRecord(), 'v0.2.1-rc.1', COMMIT)).toThrow(/different version or commit/);
    expect(() => readRecord(stableRecord(), 'v0.2.0-rc.2', COMMIT)).toThrow(/attempt 1/);
    expect(() => readRecord(stableRecord(['linux', 'checks']), 'v0.2.0-rc.1', COMMIT)).toThrow(/out of order/);
    expect(() => readRecord(JSON.stringify({ ...JSON.parse(stableRecord()), extra: 1 }), 'v0.2.0-rc.1', COMMIT)).toThrow(/malformed/);
    expect(() => readRecord('not json', 'v0.2.0-rc.1', COMMIT)).toThrow(/does not carry a release record/);
    expect(() => readRecord(stableRecord(), 'v0.2.0', COMMIT)).toThrow(/not a release tag/);
    expect(() => readRecord(canaryRecord, 'canary-202612140641', COMMIT)).toThrow(/not a release tag/);
  });

  test('each new attempt at a version gets the next number', () => {
    expect(nextAttempt(['v0.1.0', 'v0.2.0-rc.1', 'v0.2.0-rc.2', 'v0.3.0-rc.5'], '0.2.0')).toBe(3);
    expect(nextAttempt(['v0.1.0'], '0.2.0')).toBe(1);
  });
});

describe('canaries', () => {
  test('a canary is the next patch after the newest stable version, stamped to the minute in UTC', () => {
    const tags = ['v0.1.0', 'v0.10.2', 'v0.9.9', 'v0.11.0-rc.1', 'v0.10.3-canary.202612010000'];
    expect(canaryCore(tags)).toBe('0.10.3');
    expect(canaryTag(canaryCore(tags), canaryStamp(new Date('2026-12-14T06:41:59Z')))).toBe('v0.10.3-canary.202612140641');
    expect(() => canaryCore(['v0.1.0-rc.1'])).toThrow(/no stable version/);
  });

  test('pruning keeps the newest five canaries by their stamp and touches nothing else', () => {
    const canaries = ['v0.1.1-canary.202612100641', 'v0.1.1-canary.202612110641', 'v0.1.1-canary.202612120641', 'v0.1.2-canary.202612130641', 'v0.1.2-canary.202612140641', 'v0.1.1-canary.202612090641', 'v0.1.1-canary.202612080641'];
    expect(canariesToPrune([...canaries, 'v0.1.0', 'v0.2.0-rc.1'])).toEqual(['v0.1.1-canary.202612090641', 'v0.1.1-canary.202612080641']);
    expect(canariesToPrune(canaries.slice(0, 5))).toEqual([]);
  });
});
