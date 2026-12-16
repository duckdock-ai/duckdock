import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import {
  PARTS, RELEASE_WORKFLOW, canariesToPrune, canaryCore, canaryStamp, canaryTag, chooseParts, claimedCommit, jobsToRun, nextAttempt,
  platformsOf, readParts, readRecord, releaseOfTag, startCommand, unmetJobs, type Part, type ReleaseRun,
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

describe('a release starts on its own tag', () => {
  const REPO = 'duckdock-ai/duckdock';
  const CLAIM = 'v0.2.0-rc.1';
  const CANARY = 'v0.1.1-canary.202612140641';
  const runOn = (tag: string, change: Partial<ReleaseRun> = {}): ReleaseRun => ({
    repo: REPO, event: 'workflow_dispatch', ref: `refs/tags/${tag}`, workflowRef: `${REPO}/.github/workflows/${RELEASE_WORKFLOW}@refs/tags/${tag}`, sha: COMMIT, ...change,
  });

  test('a claim and a canary are started on the tag they name', () => {
    expect(startCommand(CLAIM)).toEqual(['gh', 'workflow', 'run', RELEASE_WORKFLOW, '--ref', CLAIM, '-f', `tag=${CLAIM}`]);
    expect(startCommand(CANARY)).toEqual(['gh', 'workflow', 'run', RELEASE_WORKFLOW, '--ref', CANARY, '-f', `tag=${CANARY}`]);
    expect(() => startCommand('v0.2.0')).toThrow(/not a release tag/);
  });

  test('the claimed commit is the commit of the run when the run is on the tag', () => {
    expect(claimedCommit(runOn(CLAIM), CLAIM, COMMIT)).toBe(COMMIT);
    expect(claimedCommit(runOn(CANARY), CANARY, COMMIT)).toBe(COMMIT);
  });

  test('a run on main, on a branch named like the tag, on another tag or not by hand is refused', () => {
    const onMain = runOn(CLAIM, { ref: 'refs/heads/main', workflowRef: `${REPO}/.github/workflows/${RELEASE_WORKFLOW}@refs/heads/main` });
    expect(() => claimedCommit(onMain, CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    const branch = runOn(CLAIM, { ref: `refs/heads/${CLAIM}`, workflowRef: `${REPO}/.github/workflows/${RELEASE_WORKFLOW}@refs/heads/${CLAIM}` });
    expect(() => claimedCommit(branch, CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    expect(() => claimedCommit(runOn('v0.2.0-rc.2'), CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    expect(() => claimedCommit(runOn(CLAIM, { workflowRef: `${REPO}/.github/workflows/other.yml@refs/tags/${CLAIM}` }), CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    expect(() => claimedCommit(runOn(CLAIM, { repo: 'someone/fork' }), CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    expect(() => claimedCommit(runOn(CLAIM, { event: 'push' }), CLAIM, COMMIT)).toThrow(/started by hand on the tag/);
    expect(() => claimedCommit(runOn('v0.2.0'), 'v0.2.0', COMMIT)).toThrow(/not a release tag/);
  });

  test('a run whose commit is not the one the tag points at is refused', () => {
    expect(() => claimedCommit(runOn(CLAIM, { sha: 'b'.repeat(40) }), CLAIM, COMMIT)).toThrow(/points at/);
    expect(() => claimedCommit(runOn(CLAIM, { sha: undefined }), CLAIM, COMMIT)).toThrow(/no commit/);
  });

  test('every checkout of the release graph takes the run\'s own commit', () => {
    const workflows = resolve(import.meta.dirname, '../../.github/workflows');
    const step = z.object({ uses: z.string().optional(), with: z.record(z.string(), z.unknown()).optional() }).loose();
    const job = z.object({ uses: z.string().optional(), steps: z.array(step).optional() }).loose();
    const workflow = z.object({ jobs: z.record(z.string(), job) }).loose();
    const read = (file: string) => workflow.parse(Bun.YAML.parse(readFileSync(join(workflows, file), 'utf8')));
    const called = Object.values(read(RELEASE_WORKFLOW).jobs).flatMap((one) => (one.uses?.startsWith('./.github/workflows/') ? [one.uses.slice('./.github/workflows/'.length)] : []));
    expect(called).toEqual(expect.arrayContaining(['check.yml', 'install.yml', 'desktop.yml']));
    const refs = [RELEASE_WORKFLOW, ...called].flatMap((file) => Object.values(read(file).jobs).flatMap((one) => (one.steps ?? [])
      .filter((one) => one.uses?.startsWith('actions/checkout@'))
      .map((one) => `${file}: ${String(one.with?.ref)}`)));
    expect(refs.length).toBeGreaterThan(called.length);
    expect(refs.filter((ref) => !ref.endsWith(': ${{ github.sha }}'))).toEqual([]);
  });
});
