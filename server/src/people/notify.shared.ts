export const NOTIFY_CHANNELS = ['inbox', 'desktop', 'chat'] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

export const NOTIFY_KINDS = ['decision', 'question', 'stopped', 'merged', 'budget', 'improvement', 'problem', 'digest', 'answered', 'permission'] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

export type KindChannels = Record<NotifyChannel, boolean>;
export type KindRules = Record<NotifyKind, KindChannels>;

const ALL_ON: KindChannels = { inbox: true, desktop: true, chat: false };
const INBOX_ONLY: KindChannels = { inbox: true, desktop: false, chat: false };
const DESKTOP_ONLY: KindChannels = { inbox: false, desktop: true, chat: false };
export const DEFAULT_KIND_RULES: KindRules = {
  decision: ALL_ON,
  question: ALL_ON,
  stopped: ALL_ON,
  merged: INBOX_ONLY,
  budget: ALL_ON,
  improvement: INBOX_ONLY,
  problem: INBOX_ONLY,
  digest: INBOX_ONLY,
  answered: DESKTOP_ONLY,
  permission: ALL_ON,
};

const EVERY_CHANNEL: readonly NotifyChannel[] = NOTIFY_CHANNELS;
const KIND_CHANNELS: Partial<Record<NotifyKind, readonly NotifyChannel[]>> = { answered: ['desktop'] };
export const offers = (kind: NotifyKind, channel: NotifyChannel): boolean => (KIND_CHANNELS[kind] ?? EVERY_CHANNEL).includes(channel);

export interface QuietHours { on: boolean; from: string; to: string }
export interface ChatTarget { connection: string; channel: string }
export interface DigestPlan { on: boolean; at: string; lead: boolean }
export interface NotifySettings { kinds: KindRules; quiet: QuietHours; chat: ChatTarget; digest: DigestPlan }

export const DEFAULT_QUIET: QuietHours = { on: false, from: '22:00', to: '08:00' };
export const DEFAULT_DIGEST: DigestPlan = { on: true, at: '09:00', lead: false };
export const NO_CHAT: ChatTarget = { connection: '', channel: '' };
export const DEFAULT_NOTIFY: NotifySettings = { kinds: DEFAULT_KIND_RULES, quiet: DEFAULT_QUIET, chat: NO_CHAT, digest: DEFAULT_DIGEST };

export const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MINUTES_IN_HOUR = 60;

export function minuteOfDay(clock: string): number | null {
  const found = CLOCK_TIME.exec(clock);
  if (!found) return null;
  return Number(found[1]) * MINUTES_IN_HOUR + Number(found[2]);
}

export function isQuiet(quiet: QuietHours, at: Date): boolean {
  const from = minuteOfDay(quiet.from);
  const to = minuteOfDay(quiet.to);
  if (!quiet.on || from === null || to === null || from === to) return false;
  const now = at.getHours() * MINUTES_IN_HOUR + at.getMinutes();
  return from < to ? now >= from && now < to : now >= from || now < to;
}

export const wants = (settings: NotifySettings, kind: string, channel: NotifyChannel): boolean => {
  const known = NOTIFY_KINDS.find((one) => one === kind);
  return known ? settings.kinds[known][channel] && offers(known, channel) : false;
};

export const sounds = (settings: NotifySettings, kind: string, channel: Exclude<NotifyChannel, 'inbox'>, at: Date): boolean =>
  wants(settings, kind, channel) && !isQuiet(settings.quiet, at);
