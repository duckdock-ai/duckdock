import { redacted } from '../platform/redact.js';
import { WATCH_DEFAULTS, WATCH_NEVER, WATCH_SETTINGS, type WatchRefusal } from '../shapes/pullWatch.shared.js';

export { WATCH_DEFAULTS } from '../shapes/pullWatch.shared.js';


const DAY_MS = 86_400_000;
const MAX_DAYS = 30;
const MAX_PUSHES = 20;
const SEPARATOR = '|';
const WHERE = ['comment', 'check'] as const;
export type ReasonPlace = (typeof WHERE)[number];
interface Reason { reason: string; where: ReasonPlace; pattern: RegExp }
export interface WatchLimits { untilGreen: boolean; days: number; pushes: number; repeats: number; protectedFiles: string[]; toPerson: Reason[]; flaky: RegExp[]; never: WatchRefusal[] }

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);
const patternOf = (text: string): RegExp | null => { try { return new RegExp(text, 'i'); } catch { return null; } };
const numberIn = (text: string | undefined, fallback: string, max: number): number => { const n = Math.floor(Number(text?.trim() || fallback)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : Number(fallback); };
const given = (settings: Record<string, string>, key: string, fallback: string): string => settings[key]?.trim() || fallback;

function reasonOf(line: string): Reason | null {
  const [reason = '', where = '', ...rest] = line.split(SEPARATOR).map((part) => part.trim());
  const place = WHERE.find((one) => one === where);
  const pattern = patternOf(rest.join(SEPARATOR));
  return reason && place && pattern ? { reason, where: place, pattern } : null;
}

export function limitsOf(settings: Record<string, string> = {}): WatchLimits {
  return {
    untilGreen: settings[WATCH_SETTINGS.until] === 'green',
    days: numberIn(settings[WATCH_SETTINGS.days], WATCH_DEFAULTS.days, MAX_DAYS),
    pushes: numberIn(settings[WATCH_SETTINGS.pushes], WATCH_DEFAULTS.pushes, MAX_PUSHES),
    repeats: numberIn(settings[WATCH_SETTINGS.repeats], WATCH_DEFAULTS.repeats, MAX_PUSHES),
    protectedFiles: linesOf(given(settings, WATCH_SETTINGS.protectedFiles, WATCH_DEFAULTS.protectedFiles)),
    toPerson: linesOf(given(settings, WATCH_SETTINGS.toPerson, WATCH_DEFAULTS.toPerson)).flatMap((line) => reasonOf(line) ?? []),
    flaky: linesOf(given(settings, WATCH_SETTINGS.flaky, WATCH_DEFAULTS.flaky)).flatMap((line) => patternOf(line) ?? []),
    never: [...WATCH_NEVER, ...linesOf(settings[WATCH_SETTINGS.never] ?? '').flatMap((line) => refusalOf(line) ?? [])],
  };
}
export const watchSpan = (limits: WatchLimits): number => limits.days * DAY_MS;

export const protectedOf = (files: string[], limits: WatchLimits): string[] => files.filter((file) => limits.protectedFiles.some((glob) => new Bun.Glob(glob).match(file)));
export const reasonFor = (text: string, where: ReasonPlace, limits: WatchLimits): string => limits.toPerson.find((one) => one.where === where && one.pattern.test(text))?.reason ?? '';
export const reasonNames = (limits: WatchLimits): string[] => [...new Set(limits.toPerson.map((one) => one.reason))];
export const flakyCause = (log: string, limits: WatchLimits): string => limits.flaky.map((pattern) => pattern.exec(log)?.[0] ?? '').find(Boolean) ?? '';

const QUOTED = /^"(.*)"$/;
const FLAG = '-';
export function refusalOf(line: string): WatchRefusal | null {
  const [program, ...rest] = line.split(/\s+/).filter(Boolean);
  if (!program) return null;
  const text = rest.flatMap((word) => QUOTED.exec(word)?.[1] ?? []);
  const flags = rest.filter((word) => word.startsWith(FLAG));
  const words = rest.filter((word) => !word.startsWith(FLAG) && !QUOTED.test(word)).map((word) => [word]);
  return { programs: [program], ...(words.length ? { words } : {}), ...(flags.length ? { flags } : {}), ...(text.length ? { text } : {}) };
}

const LOG_LINES = 120;
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const ESCAPE = 27;
const COLOURS = new RegExp(`${String.fromCharCode(ESCAPE)}\\[[0-9;]*[A-Za-z]`, 'g');
export const trimmedLog = (text: string): string => redacted(text.split('\n').map((line) => line.replace(COLOURS, '').replace(STAMP, '')).filter((line) => line.trim()).slice(-LOG_LINES).join('\n'));
