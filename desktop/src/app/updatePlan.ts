import { z } from 'zod';
import type { UpdatePreferences, UpdateState } from './bridge.js';
import type { UpdateFeed } from './feed.js';

export const UPDATE_START_DELAY_MS = 10_000;
export const UPDATE_CHECK_INTERVAL_MS = 3_600_000;
const MAX_REASON_CHARS = 240;
const DISK_IMAGE = /\.dmg$/;
const FULL_PERCENT = 100;

export const UpdatePreferencesShape = z.object({ automatic: z.boolean(), preview: z.boolean() });
export const STABLE_CHANNEL = 'latest';
export const PREVIEW_CHANNEL = 'canary';

export interface UpdaterChannel { allowPrerelease: boolean; channel: string }

export const updaterChannelOf = (preferences: UpdatePreferences): UpdaterChannel => (preferences.preview ? { allowPrerelease: true, channel: PREVIEW_CHANNEL } : { allowPrerelease: false, channel: STABLE_CHANNEL });
const TaggedRelease = z.object({ tag: z.string().min(1) });

export type UpdateEvent =
  | { kind: 'checking' }
  | { kind: 'none'; version: string; at: number }
  | { kind: 'found'; version: string; download: string }
  | { kind: 'progress'; percent: number }
  | { kind: 'downloaded'; version: string }
  | { kind: 'error'; message: string };

const settled = (state: UpdateState) => state.kind === 'downloading' || state.kind === 'ready';

export function failureReason(message: string): string {
  const line = message.split('\n').map((part) => part.trim()).find((part) => part !== '') ?? message;
  return line.length > MAX_REASON_CHARS ? `${line.slice(0, MAX_REASON_CHARS)}…` : line;
}

export function nextUpdateState(state: UpdateState, event: UpdateEvent, installsItself: boolean): UpdateState {
  switch (event.kind) {
    case 'checking': return settled(state) ? state : { kind: 'checking' };
    case 'none': return settled(state) ? state : { kind: 'current', version: event.version, checkedAt: event.at };
    case 'found':
      if (state.kind === 'ready' && state.version === event.version) return state;
      if (state.kind === 'downloading' && state.version === event.version) return state;
      return installsItself ? { kind: 'downloading', version: event.version, percent: 0 } : { kind: 'available', version: event.version, download: event.download };
    case 'progress': return state.kind === 'downloading' ? { ...state, percent: Math.min(FULL_PERCENT, Math.max(0, Math.round(event.percent))) } : state;
    case 'downloaded': return { kind: 'ready', version: event.version };
    case 'error': return state.kind === 'ready' ? state : { kind: 'failed', message: failureReason(event.message) };
    default: { const unknown: never = event; return unknown; }
  }
}

export function updateLogLine(event: UpdateEvent): string | null {
  switch (event.kind) {
    case 'checking': return null;
    case 'progress': return null;
    case 'none': return `update check: ${event.version} is the newest version`;
    case 'found': return `update check: ${event.version} is available (${event.download})`;
    case 'downloaded': return `update downloaded: ${event.version} installs on restart`;
    case 'error': return `update check failed: ${event.message}`;
    default: { const unknown: never = event; return unknown; }
  }
}

export const feedLine = (feed: UpdateFeed): string => (feed.provider === 'generic' ? `updates: reading ${feed.url}` : `updates: reading the releases of ${feed.owner}/${feed.repo} on GitHub`);

export const checkAllowed = (state: UpdateState): boolean => state.kind !== 'unconfigured' && state.kind !== 'checking' && !settled(state);

export const checkDue = (lastCheckedAt: number | null, now: number): boolean => lastCheckedAt === null || now - lastCheckedAt >= UPDATE_CHECK_INTERVAL_MS;

export const passiveCheckWanted = (preferences: UpdatePreferences | null, lastCheckedAt: number | null, now: number): boolean => preferences !== null && preferences.automatic && checkDue(lastCheckedAt, now);

interface ReleaseFiles { version: string; files: { url: string }[]; path: string }

export function downloadOf(feed: UpdateFeed, release: ReleaseFiles): string {
  const file = release.files.find((entry) => DISK_IMAGE.test(entry.url))?.url ?? release.path;
  if (feed.provider === 'generic') return new URL(file, feed.url.endsWith('/') ? feed.url : `${feed.url}/`).toString();
  const tagged = TaggedRelease.safeParse(release);
  const tag = tagged.success ? tagged.data.tag : `v${release.version}`;
  return `https://github.com/${feed.owner}/${feed.repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`;
}
