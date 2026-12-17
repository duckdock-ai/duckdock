export const LEAD_MODES = ['read', 'ask', 'auto'] as const;
export type LeadMode = (typeof LEAD_MODES)[number];

export const nextLeadMode = (mode: LeadMode): LeadMode => LEAD_MODES[(LEAD_MODES.indexOf(mode) + 1) % LEAD_MODES.length] ?? mode;
