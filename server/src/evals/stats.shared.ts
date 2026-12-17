export const PASSING_SCORE = 1;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export const passRate = (scores: number[]): number => mean(scores.map((score) => (score >= PASSING_SCORE ? 1 : 0)));
export const differs = (a: number[], b: number[]): boolean => a.length > 0 && b.length > 0 && passRate(a) !== passRate(b);
