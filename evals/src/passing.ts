function choose(n: number, of: number): number {
  let ways = 1;
  for (let i = 0; i < of; i++) ways = (ways * (n - i)) / (i + 1);
  return ways;
}

export interface Passing { trials: number; passed: number; passAt1: number; passHatK: number }

export function passing(scores: number[], trialsK: number, pass: number): Passing {
  const passed = scores.filter((score) => score >= pass).length;
  const trials = scores.length;
  const kept = Math.min(trialsK, trials);
  return { trials, passed, passAt1: trials ? passed / trials : 0, passHatK: kept ? choose(passed, kept) / choose(trials, kept) : 0 };
}
