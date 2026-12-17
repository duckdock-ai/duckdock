import { dollarsText } from '../../../server/src/shapes/budget.shared';
import type { EvalRun } from '../platform/api';
import type { Dict } from '../platform/i18n';
import { weightedCount } from '../platform/PulseNote';
import { PERCENT } from '../platform/units';

export const points = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * PERCENT)}`;
const percent = (n: number) => String(Math.round(n * PERCENT));
export const armName = (t: Dict, arm: string) => t.evals.arms[arm] ?? arm;
export const whenOf = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const costOf = (t: Dict, run: EvalRun) => t.evals.cost(run.dollars ? dollarsText(run.dollars.spent) : weightedCount(t, run.spent));

export function verdictWords(t: Dict, run: EvalRun): { head: string; facts: string[] } {
  const [before = '', after] = run.arms;
  const share = (arm: string | undefined) => run.answer.shares[arm ?? ''];
  const passed = (arm: string | undefined) => { const one = share(arm); return one ? t.evals.passedOf(Math.round(one.passed), one.of) : ''; };
  const tail = [costOf(t, run), run.answer.not_run ? t.evals.notRun(run.answer.not_run) : ''];
  const compared = run.answer.compared;
  if (!compared || !after) {
    const one = share(before);
    return { head: t.evals.verdict.single(passed(before)), facts: [one ? t.evals.shareSpan(percent(one.low), percent(one.high)) : '', ...tail].filter(Boolean) };
  }
  const difference = t.evals.difference(points(compared.value), points(compared.low), points(compared.high));
  const sides = `${armName(t, after)}: ${passed(after)} · ${armName(t, before)}: ${passed(before)}`;
  if (compared.verdict === 'unclear') return { head: t.evals.verdict.unclear(compared.more), facts: [sides, difference, ...tail].filter(Boolean) };
  return { head: t.evals.verdict[compared.verdict](passed(after), passed(before)), facts: [difference, ...tail].filter(Boolean) };
}

