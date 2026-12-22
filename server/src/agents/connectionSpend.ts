import { connectionModels, connectionSpentSince, type Connection } from '../db.js';
import { catalogPrice, dollarsOf, servedHere, weightedOfDollars } from './prices.js';
import { unitOfWay, type BudgetPeriod, type BudgetState, type ConnectionSpend, type SpendUnit } from '../shapes/budget.shared.js';

export const unitOf = (c: Pick<Connection, 'auth'>): SpendUnit => unitOfWay(c.auth);
export const inUnit = (unit: SpendUnit, weighted: number): number => (unit === 'usd' ? dollarsOf(weighted) : weighted);
export const weightedOfAmount = (unit: SpendUnit, amount: number): number => (unit === 'usd' ? weightedOfDollars(amount) : Math.round(amount));

const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
const monthStart = (at: number): number => { const day = new Date(dayStart(at)); day.setDate(1); return day.getTime(); };
function monthDay(year: number, month: number, day: number): number {
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, last)).getTime();
}
function monthWindow(since: number | null, now: number): { from: number; resets: number } {
  const anchor = since === null ? 1 : new Date(since).getDate();
  const at = new Date(now);
  const thisMonth = monthDay(at.getFullYear(), at.getMonth(), anchor);
  const back = thisMonth > now ? 1 : 0;
  const from = monthDay(at.getFullYear(), at.getMonth() - back, anchor);
  return { from, resets: monthDay(at.getFullYear(), at.getMonth() - back + 1, anchor) };
}
const later = (window: { from: number; resets: number | null }, since: number | null) => ({ ...window, from: Math.max(window.from, since ?? 0) });

export function budgetWindow(period: BudgetPeriod, since: number | null, now: number): { from: number; resets: number | null } {
  if (period === 'none') return { from: since ?? 0, resets: null };
  if (period === 'day') return later({ from: dayStart(now), resets: new Date(dayStart(now)).setDate(new Date(now).getDate() + 1) }, since);
  return later(monthWindow(since, now), since);
}

export function budgetUsed(c: Connection, now: number): { limit: number; spent: number; resets: number | null } | null {
  if (c.budget <= 0) return null;
  const window = budgetWindow(c.budget_period, c.budget_since, now);
  return { limit: c.budget, spent: connectionSpentSince(c.id, window.from), resets: window.resets };
}

function budgetOf(c: Connection, unit: SpendUnit, now: number): BudgetState | null {
  const used = budgetUsed(c, now);
  if (!used) return null;
  const limit = inUnit(unit, used.limit);
  const spent = inUnit(unit, used.spent);
  return { limit, spent, left: Math.max(0, limit - spent), period: c.budget_period, since: c.budget_since, resets: used.resets };
}

export function connectionSpend(c: Connection, now = Date.now()): ConnectionSpend {
  const unit = unitOf(c);
  const since = (from: number) => inUnit(unit, connectionSpentSince(c.id, from));
  const here = servedHere(c);
  return {
    unit, here, today: since(dayStart(now)), month: since(monthStart(now)), total: since(0),
    unpriced: here ? [] : connectionModels(c.id).filter((model) => !catalogPrice(model)),
    budget: budgetOf(c, unit, now),
  };
}
