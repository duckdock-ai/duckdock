import type { Way } from './ways.shared.js';

export const BUDGET_PERIODS = ['none', 'day', 'month'] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];
export const SPEND_UNITS = ['usd', 'tokens'] as const;
export type SpendUnit = (typeof SPEND_UNITS)[number];

export interface BudgetState { limit: number; spent: number; left: number; period: BudgetPeriod; since: number | null; resets: number | null }
export interface OrganizationCosts { failed: boolean; detail: string; total: number | null; since: number | null }
export interface ConnectionSpend { unit: SpendUnit; today: number; month: number; total: number; unpriced: string[]; budget: BudgetState | null }

const CENTS = 2;
const SMALL_DIGITS = 4;
const CENT = 0.01;
export const dollarsText = (n: number): string => `$${n.toFixed(n > 0 && n < CENT ? SMALL_DIGITS : CENTS)}`;

const BILLED_PER_USE: readonly Way[] = ['api_key', 'endpoint'];
export const unitOfWay = (way: Way): SpendUnit => (BILLED_PER_USE.includes(way) ? 'usd' : 'tokens');
