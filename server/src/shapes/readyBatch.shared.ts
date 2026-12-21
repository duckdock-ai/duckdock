export const SINGLE_REASONS = ['waits', 'held', 'checks', 'unchecked', 'risk'] as const;
export type SingleReason = (typeof SINGLE_REASONS)[number];
export const READY_TOGETHER_LEAST = 2;
