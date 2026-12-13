import { END, START, type StepGroup } from './pipeline.shared.js';

export const MAX_GROUP_NAME_CHARS = 60;
export const MAX_GROUP_ABOUT_CHARS = 145;
export const MAX_GROUPS = 24;
export const GROUP_PROBLEMS = ['empty', 'terminal', 'missing', 'grouped', 'entries', 'exits', 'apart'] as const;
export type GroupProblem = (typeof GROUP_PROBLEMS)[number];
interface Line { from: string; to: string }

export const groupAbout = (text: string | undefined): string | undefined => {
  const capped = (text ?? '').trim().slice(0, MAX_GROUP_ABOUT_CHARS);
  return capped || undefined;
};

function reaches(from: string, to: string, lines: Line[]): boolean {
  const seen = new Set([from]);
  for (let wave = [from]; wave.length;) {
    wave = lines.filter((l) => wave.includes(l.from) && !seen.has(l.to)).map((l) => l.to);
    for (const one of wave) seen.add(one);
  }
  return seen.has(to);
}

function connected(steps: string[], within: Line[]): boolean {
  const both = within.flatMap((l) => [l, { from: l.to, to: l.from }]);
  const [first] = steps;
  return !first || steps.every((step) => reaches(first, step, both));
}

function boundary(steps: string[], inner: Line[], outer: Line[], side: 'to' | 'from'): string | null | false {
  const facing = new Set(outer.map((l) => l[side]));
  let free = new Set(steps.filter((step) => !inner.some((l) => l[side] === step)));
  if (!free.size && facing.size === 1) free = facing;
  if ([...facing].some((step) => !free.has(step))) return false;
  const ends = [...facing].filter((step) => free.has(step));
  if (ends.length > 1) return false;
  return ends[0] ?? null;
}

export function groupProblem(steps: string[], known: ReadonlySet<string>, lines: Line[], others: StepGroup[]): GroupProblem | null {
  if (!steps.length) return 'empty';
  if (steps.some((step) => step === START || step === END)) return 'terminal';
  if (steps.some((step) => !known.has(step))) return 'missing';
  if (others.some((group) => group.steps.some((step) => steps.includes(step)))) return 'grouped';
  const inside = new Set(steps);
  const within = lines.filter((l) => inside.has(l.from) && inside.has(l.to) && l.from !== l.to);
  const entry = boundary(steps, within, lines.filter((l) => inside.has(l.to) && !inside.has(l.from)), 'to');
  if (entry === false) return 'entries';
  const exit = boundary(steps, within, lines.filter((l) => inside.has(l.from) && !inside.has(l.to)), 'from');
  if (exit === false) return 'exits';
  if (!connected(steps, within) || (entry && exit && !reaches(entry, exit, within))) return 'apart';
  return null;
}

export function nextGroupName(base: string, taken: string[]): string {
  const names = new Set(taken);
  let n = 1;
  while (names.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
