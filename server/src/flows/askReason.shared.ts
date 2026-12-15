export interface AskReason { text: string; rule_id: string | null }

export const PERMISSIONS_PLACE = 'permissions' as const;
export const ruleLink = (base: string, projectId: string, ruleId: string | null): string => {
  const query = new URLSearchParams({ project: projectId, ...(ruleId ? { id: ruleId } : {}) });
  return `${base.replace(/\/$/, '')}/settings/${PERMISSIONS_PLACE}?${query}`;
};
