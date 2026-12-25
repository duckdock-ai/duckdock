export const EVIDENCE_KIND = { review: 'review', check: 'check', goals: 'goals', risk: 'risk', links: 'links', fresh: 'fresh', decisions: 'decisions' } as const;
export const VERDICT_KINDS: readonly string[] = [EVIDENCE_KIND.review, EVIDENCE_KIND.decisions];
