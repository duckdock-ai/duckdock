export const KEPT_BRANCH_SETTING = 'kept_branch';
export const KEPT_BRANCH = ['keep', 'snapshot'] as const;
export type KeptBranch = (typeof KEPT_BRANCH)[number];
