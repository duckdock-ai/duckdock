export const PLAN_ACTION = { add: 'add', change: 'change', remove: 'remove' } as const;
export const PLAN_ACTIONS = [PLAN_ACTION.add, PLAN_ACTION.change, PLAN_ACTION.remove] as const;
export type PlanAction = (typeof PLAN_ACTION)[keyof typeof PLAN_ACTION];
export interface PlanItem { file: string; name: string; action: PlanAction; why: string }
