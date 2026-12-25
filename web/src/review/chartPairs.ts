interface Step { from: string; to: string; label: string }
export interface Paired { from: string; to: string; both: boolean; head: string; tail: string; middle: string }

const PART_JOIN = ', ';
const KEY_GAP = '\u0000';
const keyOf = (from: string, to: string) => `${from}${KEY_GAP}${to}`;
const partsOf = (label: string): string[] => label.split(PART_JOIN).map((part) => part.trim()).filter(Boolean);
const joined = (parts: Set<string>): string => [...parts].join(PART_JOIN);
const same = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((part) => b.has(part));

interface Pair { from: string; to: string; ahead: Set<string>; back: Set<string>; returns: boolean }

export function pairedSteps(steps: Step[]): Paired[] {
  const pairs = new Map<string, Pair>();
  for (const step of steps) {
    const reverse = pairs.get(keyOf(step.to, step.from));
    const known = step.from === step.to ? undefined : reverse;
    const pair = known ?? pairs.get(keyOf(step.from, step.to)) ?? { from: step.from, to: step.to, ahead: new Set<string>(), back: new Set<string>(), returns: false };
    pairs.set(keyOf(pair.from, pair.to), pair);
    const ahead = pair.from === step.from;
    if (!ahead) pair.returns = true;
    for (const part of partsOf(step.label)) (ahead ? pair.ahead : pair.back).add(part);
  }
  return [...pairs.values()].map(({ from, to, ahead, back, returns }) => {
    const middle = !returns || same(ahead, back);
    return { from, to, both: returns, head: middle ? '' : joined(ahead), tail: middle ? '' : joined(back), middle: middle ? joined(ahead) : '' };
  });
}
