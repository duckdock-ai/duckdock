export const CONFIDENCE_Z = 1.96;
export const NOTICED_EFFECT = 0.1;
export const PASSING_SCORE = 1;
const POWER_Z = 0.84;
const RULE_OF_THREE = 3;
export const FEWEST_EXAMPLES = 5;
const STUDENT_T_975: Readonly<Record<number, number>> = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145, 15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086, 21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042 };
const STUDENT_T_FAR = 2.042;

export interface Interval { value: number; low: number; high: number }
export interface Share extends Interval { passed: number; of: number }
export type Verdict = 'better' | 'same' | 'worse' | 'unclear';
export interface Compared extends Interval { verdict: Verdict; cases: number; more: number }

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const spread = (xs: number[]) => { if (xs.length < 2) return 0; const m = mean(xs); return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1)); };
const bounded = (low: number, high: number, value: number): number => Math.min(high, Math.max(low, value));

export const passRate = (scores: number[]): number => mean(scores.map((score) => (score >= PASSING_SCORE ? 1 : 0)));
export const differs = (a: number[], b: number[]): boolean => a.length > 0 && b.length > 0 && passRate(a) !== passRate(b);

export function wilson(passed: number, of: number): Share {
  if (of <= 0) return { value: 0, low: 0, high: 1, passed, of };
  const z2 = CONFIDENCE_Z ** 2;
  const p = passed / of;
  const scale = 1 + z2 / of;
  const centre = (p + z2 / (2 * of)) / scale;
  const half = (CONFIDENCE_Z * Math.sqrt((p * (1 - p)) / of + (CONFIDENCE_Z / (2 * of)) ** 2)) / scale;
  return { value: p, low: bounded(0, 1, centre - half), high: bounded(0, 1, centre + half), passed, of };
}

export const casesShare = (rates: number[]): Share => wilson(sum(rates), rates.length);

const studentT = (df: number): number => STUDENT_T_975[df] ?? STUDENT_T_FAR;

const casesFor = (spreadOfDifference: number): number => Math.ceil(Math.max(((CONFIDENCE_Z + POWER_Z) * spreadOfDifference / NOTICED_EFFECT) ** 2, RULE_OF_THREE / NOTICED_EFFECT));

export function compare(pairs: { a: number; b: number }[]): Compared {
  const differences = pairs.map((pair) => pair.b - pair.a);
  const n = differences.length;
  const value = mean(differences);
  const s = spread(differences);
  const half = n < 2 ? 1 : Math.max((studentT(n - 1) * s) / Math.sqrt(n), RULE_OF_THREE / n);
  const low = bounded(-1, 1, value - half);
  const high = bounded(-1, 1, value + half);
  const decided: Verdict = low > 0 ? 'better' : high < 0 ? 'worse' : low >= -NOTICED_EFFECT && high <= NOTICED_EFFECT ? 'same' : 'unclear';
  const verdict: Verdict = n < FEWEST_EXAMPLES ? 'unclear' : decided;
  return { value, low, high, verdict, cases: n, more: verdict === 'unclear' ? Math.max(1, Math.max(casesFor(s), FEWEST_EXAMPLES) - n) : 0 };
}
