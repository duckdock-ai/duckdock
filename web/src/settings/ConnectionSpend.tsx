import { DateInput } from '@astryxdesign/core/DateInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import type { ReactNode } from 'react';
import { leftShare, toneOfLeft } from '../../../server/src/agents/providers.shared';
import { BUDGET_PERIODS, unitOfWay, type BudgetPeriod, type ConnectionSpend, type SpendUnit } from '../../../server/src/shapes/budget.shared';
import type { Way } from '../../../server/src/shapes/ways.shared';
import { useT, type Dict } from '../platform/i18n';
import { compact, tokensCount } from '../platform/PulseNote';
import { isIsoDate } from '../platform/SchemaForm';
import { PERCENT } from '../platform/units';

const CENTS = 2;
const SMALL_DIGITS = 4;
const CENT = 0.01;
export const dollars = (n: number): string => `$${n.toFixed(n > 0 && n < CENT ? SMALL_DIGITS : CENTS)}`;
const amountOf = (t: Dict, unit: SpendUnit, n: number) => (unit === 'usd' ? dollars(n) : tokensCount(t, n));
const leftOfAmount = (t: Dict, unit: SpendUnit, n: number) => (unit === 'usd' ? dollars(n) : compact(t, n));
const dayText = (t: Dict, at: number) => new Date(at).toLocaleDateString(t.time.locale, { month: 'short', day: 'numeric' });

export function UsageFact({ label, left, value, under }: { label: string; left: number; value: string; under?: string | undefined }) {
  return (
    <div className="model-usage-fact" data-tone={toneOfLeft(left)}>
      <Text type="supporting" color="secondary">{label}</Text>
      <div className="model-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={PERCENT} aria-valuenow={left} aria-valuetext={value}><span style={{ width: `${left}%` }} /></div>
      <Text weight="semibold">{value}</Text>
      {under && <Text type="supporting" color="secondary">{under}</Text>}
    </div>
  );
}

function BudgetFact({ spend }: { spend: ConnectionSpend }) {
  const t = useT();
  const { budget, unit } = spend;
  if (!budget) return null;
  const label = budget.since && budget.period === 'none' ? t.models.spend.budgetSince(dayText(t, budget.since)) : t.models.spend.budget;
  return <UsageFact label={label} left={leftShare(budget.left, budget.limit)} value={t.models.spend.left(leftOfAmount(t, unit, budget.left), amountOf(t, unit, budget.limit))} under={budget.resets ? t.models.spend.renews(dayText(t, budget.resets)) : undefined} />;
}

function SpentFact({ spend }: { spend: ConnectionSpend }) {
  const t = useT();
  const figures: [string, ReactNode][] = [['today', t.models.spend.today(dollars(spend.today))], ['month', t.models.spend.month(dollars(spend.month))], ['total', t.models.spend.total(dollars(spend.total))]];
  return (
    <div className="model-spent">
      <Text type="supporting" color="secondary">{t.models.spend.through}</Text>
      <Text weight="semibold" hasTabularNumbers>{figures.map(([key, text], i) => <span key={key}>{i ? ' · ' : ''}{text}</span>)}</Text>
    </div>
  );
}

export function SpendLine({ spend, name }: { spend: ConnectionSpend; name: string }) {
  const t = useT();
  const perUse = spend.unit === 'usd';
  if (!perUse && !spend.budget) return null;
  return (
    <div className="model-usage model-spend">
      <BudgetFact spend={spend} />
      {perUse && <SpentFact spend={spend} />}
      {perUse && <div className="model-spend-note"><Text type="supporting" color="secondary">{t.models.spend.noCredit(name)}</Text></div>}
      {spend.unpriced.length > 0 && <div className="model-spend-note"><Text type="supporting" color="secondary">{t.models.spend.unpriced(spend.unpriced.join(', '))}</Text></div>}
    </div>
  );
}

export interface BudgetDraft { amount: number; period: BudgetPeriod; since: string | undefined }
const isoDay = (at: number) => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
export const budgetDraftOf = (spend: ConnectionSpend | undefined): BudgetDraft => ({ amount: spend?.budget?.limit ?? 0, period: spend?.budget?.period ?? 'none', since: spend?.budget?.since ? isoDay(spend.budget.since) : undefined });
export const budgetBody = (d: BudgetDraft) => (d.amount > 0 ? { amount: d.amount, period: d.period, since: d.since ?? null } : null);

export function BudgetFields({ way, draft, set }: { way: Way; draft: BudgetDraft; set: (d: BudgetDraft) => void }) {
  const t = useT();
  const unit = unitOfWay(way);
  return (
    <div className="model-budget">
      <NumberInput label={t.models.spend.amount[unit]} description={t.models.spend.amountHint} value={draft.amount} onChange={(amount) => set({ ...draft, amount })} min={0} step={unit === 'usd' ? 1 : null} />
      <Selector label={t.models.spend.period} options={BUDGET_PERIODS.map((period) => ({ value: period, label: t.models.spend.periods[period] }))} value={draft.period} onChange={(v) => { const period = BUDGET_PERIODS.find((one) => one === v); if (period) set({ ...draft, period }); }} />
      <DateInput label={t.models.spend.start} description={t.models.spend.startHint} isOptional hasClear value={isIsoDate(draft.since) ? draft.since : undefined} onChange={(since) => set({ ...draft, since })} />
    </div>
  );
}
