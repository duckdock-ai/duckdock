import { commandLines } from '../flows/shellWords.js';
import { redacted } from '../platform/redact.js';
import { WATCH_DEFAULTS, WATCH_SETTINGS } from '../shapes/pullWatch.shared.js';

export { WATCH_DEFAULTS } from '../shapes/pullWatch.shared.js';


const DAY_MS = 86_400_000;
const MAX_DAYS = 30;
const MAX_PUSHES = 20;
const SEPARATOR = '|';
const WHERE = ['comment', 'check'] as const;
export type ReasonPlace = (typeof WHERE)[number];
interface Reason { reason: string; where: ReasonPlace; pattern: RegExp }
export interface WatchLimits { days: number; pushes: number; repeats: number; protectedFiles: string[]; toPerson: Reason[]; flaky: RegExp[]; never: string[][] }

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
    days: numberIn(settings[WATCH_SETTINGS.days], WATCH_DEFAULTS.days, MAX_DAYS),
    pushes: numberIn(settings[WATCH_SETTINGS.pushes], WATCH_DEFAULTS.pushes, MAX_PUSHES),
    repeats: numberIn(settings[WATCH_SETTINGS.repeats], WATCH_DEFAULTS.repeats, MAX_PUSHES),
    protectedFiles: linesOf(given(settings, WATCH_SETTINGS.protectedFiles, WATCH_DEFAULTS.protectedFiles)),
    toPerson: linesOf(given(settings, WATCH_SETTINGS.toPerson, WATCH_DEFAULTS.toPerson)).flatMap((line) => reasonOf(line) ?? []),
    flaky: linesOf(given(settings, WATCH_SETTINGS.flaky, WATCH_DEFAULTS.flaky)).flatMap((line) => patternOf(line) ?? []),
    never: [...new Set([...linesOf(WATCH_DEFAULTS.never), ...linesOf(settings[WATCH_SETTINGS.never] ?? '')])].map((line) => line.split(/\s+/)),
  };
}
export const watchSpan = (limits: WatchLimits): number => limits.days * DAY_MS;

export const protectedOf = (files: string[], limits: WatchLimits): string[] => files.filter((file) => limits.protectedFiles.some((glob) => new Bun.Glob(glob).match(file)));
export const reasonFor = (text: string, where: ReasonPlace, limits: WatchLimits): string => limits.toPerson.find((one) => one.where === where && one.pattern.test(text))?.reason ?? '';
export const reasonNames = (limits: WatchLimits): string[] => [...new Set(limits.toPerson.map((one) => one.reason))];
export const flakyCause = (log: string, limits: WatchLimits): string => limits.flaky.map((pattern) => pattern.exec(log)?.[0] ?? '').find(Boolean) ?? '';

const baseName = (word: string): string => word.split('/').at(-1) ?? word;
const SPECIAL = /[.+^${}()|[\]\\]/g;
const wildcard = (glob: string): RegExp => new RegExp(`^${glob.replace(SPECIAL, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 's');
const wordMatches = (glob: string, word: string): boolean => glob === word || wildcard(glob).test(word);
function lineHits(argv: string[], rule: string[]): boolean {
  const [program = '', ...words] = rule;
  return argv.some((word, at) => baseName(word) === program && words.every((glob) => argv.slice(at + 1).some((one) => wordMatches(glob, one))));
}
export function neverHit(command: string, limits: WatchLimits): string {
  const lines = commandLines(command);
  return limits.never.find((rule) => lines.some((argv) => lineHits(argv, rule)))?.join(' ') ?? '';
}

const LOG_LINES = 120;
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const ESCAPE = 27;
const COLOURS = new RegExp(`${String.fromCharCode(ESCAPE)}\\[[0-9;]*[A-Za-z]`, 'g');
export const trimmedLog = (text: string): string => redacted(text.split('\n').map((line) => line.replace(COLOURS, '').replace(STAMP, '')).filter((line) => line.trim()).slice(-LOG_LINES).join('\n'));
