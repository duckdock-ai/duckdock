export const LEAD_MODES = ['read', 'ask', 'auto'] as const;
export type LeadMode = (typeof LEAD_MODES)[number];
