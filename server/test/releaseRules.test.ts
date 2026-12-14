import { describe, expect, test } from 'bun:test';
import {
  LANE_NAMES, canariesToPrune, canaryCore, canaryStamp, canaryTag, gateFailures, jobsToRun, laneFlags, lanesOfFlags,
  nextAttempt, parseClaim, payloadOf, platformsOf, selectLanes,
} from '../../scripts/release-rules.js';

const COMMIT = 'a'.repeat(40);
const stableClaim = (lanes: string[] = LANE_NAMES) => JSON.stringify({ schema: 1, kind: 'stable', version: '0.2.0', attempt: 1, commit: COMMIT, lanes });
const canaryClaim = JSON.stringify({ schema: 1, kind: 'canary', version: '0.1.1', commit: COMMIT, lanes: LANE_NAMES, requireGreen: false });

describe('the lanes a claim runs', () => {
  test('a stable claim and a canary start from every lane', () => {
    expect(selectLanes({ policy: 'stable' })).toEqual(LANE_NAMES);
    expect(selectLanes({ policy: 'canary' })).toEqual(LANE_NAMES);
  });

  test('a claim narrows or widens its lanes and refuses an unknown or contradictory one', () => {
    expect(selectLanes({ policy: 'stable', without: ['install'] })).not.toContain('install');
    expect(selectLanes({ policy: 'stable', only: ['checks'], with: ['linux'] })).toEqual(['checks', 'linux']);
    expect(() => selectLanes({ policy: 'stable', with: ['docker'] })).toThrow(/unknown lane docker/);
    expect(() => selectLanes({ policy: 'stable', with: ['linux'], without: ['linux'] })).toThrow(/both name linux/);
  });

  test('a release is published only when every desktop package of the channel was built', () => {
    expect(jobsToRun(LANE_NAMES, 'stable')).toMatchObject({ candidates: true, 'publish-bundles': true, 'publish-canary': false });
    expect(jobsToRun(LANE_NAMES, 'canary')).toMatchObject({ 'publish-bundles': false, 'publish-canary': true });
    const noLinux = selectLanes({ policy: 'canary', without: ['linux'] });
    expect(jobsToRun(noLinux, 'canary')).toMatchObject({ candidates: true, 'publish-canary': false });
    expect(platformsOf(noLinux)).toEqual(['macos', 'windows']);
  });

  test('the flags handed to the workflow read back as the same lanes', () => {
    const lanes = selectLanes({ policy: 'stable', without: ['sbom'] });
    expect(lanesOfFlags(laneFlags(lanes))).toEqual(lanes);
    expect(() => lanesOfFlags({ checks: true })).toThrow(/boolean for every lane/);
  });
});

describe('the gates', () => {
  const all = (result: string) => Object.fromEntries(['checks', 'install-e2e', 'candidates', 'sbom', 'candidate-manifest', 'publish-bundles', 'publish-canary'].map((job) => [job, { result }]));

  test('a job a lane turned off must really be skipped, every other job must succeed', () => {
    const lanes = selectLanes({ policy: 'stable', without: ['install'] });
    const needs = { ...all('success'), 'install-e2e': { result: 'skipped' }, 'publish-canary': { result: 'skipped' } };
    expect(gateFailures(needs, ['checks', 'install-e2e', 'publish-bundles', 'publish-canary'], lanes, 'stable')).toEqual([]);
    expect(gateFailures({ ...needs, 'install-e2e': { result: 'success' } }, ['install-e2e'], lanes, 'stable')).toEqual(['install-e2e=success (expected skipped)']);
  });

  test('a failed or missing job blocks the release', () => {
    expect(gateFailures({ checks: { result: 'failure' } }, ['checks', 'sbom'], LANE_NAMES, 'canary')).toEqual(['checks=failure (expected success)', 'sbom=missing (expected success)']);
    expect(() => gateFailures({}, [], LANE_NAMES, 'stable')).toThrow();
  });
});

describe('claims', () => {
  test('a stable claim is vX.Y.Z-rc.N and publishes vX.Y.Z', () => {
    expect(parseClaim(stableClaim(), 'v0.2.0-rc.1', COMMIT)).toMatchObject({ kind: 'stable', version: '0.2.0', attempt: 1, lanes: LANE_NAMES });
    expect(payloadOf('v0.2.0-rc.1')).toEqual({ tag: 'v0.2.0', version: '0.2.0', policy: 'stable' });
  });

  test('a canary claim is its own payload and says whether a red suite holds it', () => {
    expect(parseClaim(canaryClaim, 'v0.1.1-canary.202612140641', COMMIT)).toMatchObject({ kind: 'canary', requireGreen: false });
    expect(payloadOf('v0.1.1-canary.202612140641')).toEqual({ tag: 'v0.1.1-canary.202612140641', version: '0.1.1-canary.202612140641', policy: 'canary' });
  });

  test('a claim for another commit, version, attempt or shape is refused', () => {
    expect(() => parseClaim(stableClaim(), 'v0.2.0-rc.1', 'b'.repeat(40))).toThrow(/another kind, version or commit/);
    expect(() => parseClaim(stableClaim(), 'v0.2.1-rc.1', COMMIT)).toThrow(/another kind, version or commit/);
    expect(() => parseClaim(stableClaim(), 'v0.2.0-rc.2', COMMIT)).toThrow(/attempt/);
    expect(() => parseClaim(stableClaim(['linux', 'checks']), 'v0.2.0-rc.1', COMMIT)).toThrow(/order/);
    expect(() => parseClaim('not json', 'v0.2.0-rc.1', COMMIT)).toThrow(/not a claim/);
    expect(() => parseClaim(stableClaim(), 'v0.2.0', COMMIT)).toThrow(/neither a stable claim/);
    expect(() => parseClaim(canaryClaim, 'canary-202612140641', COMMIT)).toThrow(/neither a stable claim/);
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
