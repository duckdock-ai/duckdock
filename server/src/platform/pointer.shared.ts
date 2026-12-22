export const POINT_KINDS = ['task', 'agent', 'setting', 'view', 'step', 'field', 'page'] as const;
export type PointKind = (typeof POINT_KINDS)[number];
export const POINT_ACTS = ['creates', 'changes', 'opens', 'writes', 'removes'] as const;
export type PointAct = (typeof POINT_ACTS)[number];
export interface Pointed { project_id: string; person: string | null; kind: PointKind; id: string; act: PointAct; item?: string; command?: string; input?: Record<string, unknown>; saved?: boolean; answers?: number }
