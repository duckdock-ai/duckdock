import { expect, test } from 'bun:test';
import { UNQUARANTINE_COMMAND, updateOfferOf } from '../../web/src/platform/updateOffer.js';

test('macOS offers to download a found version, with the line that lets an unsigned copy open', () => {
  expect(updateOfferOf({ kind: 'available', version: '0.1.3', download: 'https://example.test/DuckDock.dmg' })).toEqual({ version: '0.1.3', step: 'download', percent: null, unquarantine: UNQUARANTINE_COMMAND });
  expect(UNQUARANTINE_COMMAND).toBe('xattr -dr com.apple.quarantine /Applications/DuckDock.app');
});

test('Windows and Linux show the download and then offer a restart', () => {
  expect(updateOfferOf({ kind: 'downloading', version: '0.1.3', percent: 40 })).toEqual({ version: '0.1.3', step: 'downloading', percent: 40, unquarantine: null });
  expect(updateOfferOf({ kind: 'ready', version: '0.1.3' })).toEqual({ version: '0.1.3', step: 'restart', percent: null, unquarantine: null });
});

test('nothing is offered while no newer version is known', () => {
  for (const state of [{ kind: 'idle' as const }, { kind: 'checking' as const }, { kind: 'unconfigured' as const }, { kind: 'current' as const, version: '0.1.2', checkedAt: 1 }, { kind: 'failed' as const, message: 'offline' }]) expect(updateOfferOf(state)).toBeNull();
});
