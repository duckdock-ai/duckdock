import { describe, expect, test } from 'bun:test';
import type { UpdateState } from '../../desktop/src/app/bridge.js';
import { feedOf } from '../../desktop/src/app/feed.js';
import { UPDATE_CHECK_INTERVAL_MS, checkAllowed, downloadOf, failureReason, feedLine, nextUpdateState, passiveCheckWanted, updateLogLine, updaterChannelOf, UpdatePreferencesShape, type UpdateEvent } from '../../desktop/src/app/updatePlan.js';

const NOW = 1_800_000_000_000;
const HOUR_MS = 3_600_000;
const MAX_REASON = 241;
const release = { version: '0.2.0', path: 'DuckDock-macOS-arm64.zip', files: [{ url: 'DuckDock-macOS-arm64.zip' }, { url: 'DuckDock-macOS-arm64.dmg' }] };
const canary = { ...release, version: '0.2.1-canary.202612140641', tag: 'v0.2.1-canary.202612140641' };
const walk = (events: UpdateEvent[], installsItself: boolean, from: UpdateState = { kind: 'idle' }) => events.reduce((state, event) => nextUpdateState(state, event, installsItself), from);

describe('the update state a person sees', () => {
  test('Windows and Linux download a found version and offer a restart when it is ready', () => {
    expect(walk([{ kind: 'checking' }, { kind: 'found', version: '0.2.0', download: '' }], true)).toEqual({ kind: 'downloading', version: '0.2.0', percent: 0 });
    expect(walk([{ kind: 'checking' }, { kind: 'found', version: '0.2.0', download: '' }, { kind: 'progress', percent: 41.6 }], true)).toEqual({ kind: 'downloading', version: '0.2.0', percent: 42 });
    expect(walk([{ kind: 'found', version: '0.2.0', download: '' }, { kind: 'downloaded', version: '0.2.0' }], true)).toEqual({ kind: 'ready', version: '0.2.0' });
  });

  test('macOS shows the found version with the disk image to download', () => {
    expect(walk([{ kind: 'checking' }, { kind: 'found', version: '0.2.0', download: 'https://example.test/DuckDock.dmg' }], false)).toEqual({ kind: 'available', version: '0.2.0', download: 'https://example.test/DuckDock.dmg' });
  });

  test('a check with nothing new says up to date with the time of the check', () => {
    expect(walk([{ kind: 'checking' }, { kind: 'none', version: '0.1.0', at: NOW }], true)).toEqual({ kind: 'current', version: '0.1.0', checkedAt: NOW });
  });

  test('a later check or a failure does not hide a downloaded version', () => {
    const ready: UpdateState = { kind: 'ready', version: '0.2.0' };
    expect(walk([{ kind: 'checking' }, { kind: 'none', version: '0.1.0', at: NOW }, { kind: 'error', message: 'offline' }], true, ready)).toEqual(ready);
    expect(walk([{ kind: 'found', version: '0.2.0', download: '' }], true, ready)).toEqual(ready);
  });

  test('a failure carries its first line, shortened, as the reason', () => {
    expect(walk([{ kind: 'checking' }, { kind: 'error', message: '\nnet::ERR_INTERNET_DISCONNECTED\n    at stack line' }], true)).toEqual({ kind: 'failed', message: 'net::ERR_INTERNET_DISCONNECTED' });
    expect(failureReason('x'.repeat(500))).toHaveLength(MAX_REASON);
  });

  test('progress outside a download changes nothing', () => {
    expect(walk([{ kind: 'progress', percent: 50 }], true)).toEqual({ kind: 'idle' });
  });
});

describe('when the app checks', () => {
  test('a person may check again unless a check or a download is under way', () => {
    expect(checkAllowed({ kind: 'idle' })).toBe(true);
    expect(checkAllowed({ kind: 'failed', message: 'offline' })).toBe(true);
    expect(checkAllowed({ kind: 'available', version: '0.2.0', download: '' })).toBe(true);
    expect(checkAllowed({ kind: 'checking' })).toBe(false);
    expect(checkAllowed({ kind: 'downloading', version: '0.2.0', percent: 3 })).toBe(false);
    expect(checkAllowed({ kind: 'ready', version: '0.2.0' })).toBe(false);
    expect(checkAllowed({ kind: 'unconfigured' })).toBe(false);
  });

  test('a version published while the app runs is found within the hour', () => {
    const on = { automatic: true, preview: false };
    expect(UPDATE_CHECK_INTERVAL_MS).toBeLessThanOrEqual(HOUR_MS);
    expect(passiveCheckWanted(on, NOW - HOUR_MS, NOW)).toBe(true);
  });

  test('checks by themselves only when turned on, the interface has said so, and the interval has passed', () => {
    const on = { automatic: true, preview: false };
    expect(passiveCheckWanted(null, null, NOW)).toBe(false);
    expect(passiveCheckWanted({ ...on, automatic: false }, null, NOW)).toBe(false);
    expect(passiveCheckWanted(on, null, NOW)).toBe(true);
    expect(passiveCheckWanted(on, NOW - UPDATE_CHECK_INTERVAL_MS + 1, NOW)).toBe(false);
    expect(passiveCheckWanted(on, NOW - UPDATE_CHECK_INTERVAL_MS, NOW)).toBe(true);
  });
});

describe('where updates come from', () => {
  test('the newest GitHub release of the repository unless an address is given', () => {
    expect(feedOf(undefined)).toEqual({ provider: 'github', owner: 'duckdock-ai', repo: 'duckdock' });
    expect(feedOf('http://127.0.0.1:8123/feed')).toEqual({ provider: 'generic', url: 'http://127.0.0.1:8123/feed' });
  });

  test('the macOS download is the disk image of the release that was found', () => {
    expect(downloadOf(feedOf(undefined), canary)).toBe('https://github.com/duckdock-ai/duckdock/releases/download/v0.2.1-canary.202612140641/DuckDock-macOS-arm64.dmg');
    expect(downloadOf(feedOf(undefined), release)).toBe('https://github.com/duckdock-ai/duckdock/releases/download/v0.2.0/DuckDock-macOS-arm64.dmg');
    expect(downloadOf(feedOf('http://127.0.0.1:8123/feed'), release)).toBe('http://127.0.0.1:8123/feed/DuckDock-macOS-arm64.dmg');
  });
});

describe('which versions the app is offered', () => {
  test('preview versions are off unless the person turns them on', () => {
    expect(updaterChannelOf({ automatic: true, preview: false })).toEqual({ allowPrerelease: false, channel: 'latest' });
  });

  test('preview versions read the canary channel of pre-releases', () => {
    expect(updaterChannelOf({ automatic: false, preview: true })).toEqual({ allowPrerelease: true, channel: 'canary' });
  });

  test('preferences without the preview choice are refused', () => {
    expect(UpdatePreferencesShape.safeParse({ automatic: true, prerelease: true }).success).toBe(false);
  });
});

describe('what the desktop log keeps of updates', () => {
  test('every finished check leaves a line, with the whole error when it failed', () => {
    expect(updateLogLine({ kind: 'none', version: '0.1.2', at: NOW })).toBe('update check: 0.1.2 is the newest version');
    expect(updateLogLine({ kind: 'found', version: '0.1.3', download: 'https://example.test/DuckDock.dmg' })).toBe('update check: 0.1.3 is available (https://example.test/DuckDock.dmg)');
    expect(updateLogLine({ kind: 'downloaded', version: '0.1.3' })).toBe('update downloaded: 0.1.3 installs on restart');
    expect(updateLogLine({ kind: 'error', message: 'HttpError: 404\n    at stack line' })).toBe('update check failed: HttpError: 404\n    at stack line');
  });

  test('the start of a check and download progress leave no line', () => {
    expect(updateLogLine({ kind: 'checking' })).toBeNull();
    expect(updateLogLine({ kind: 'progress', percent: 12 })).toBeNull();
  });

  test('the log names where updates are read from', () => {
    expect(feedLine(feedOf(undefined))).toBe('updates: reading the releases of duckdock-ai/duckdock on GitHub');
    expect(feedLine(feedOf('http://127.0.0.1:8123/feed'))).toBe('updates: reading http://127.0.0.1:8123/feed');
  });
});
