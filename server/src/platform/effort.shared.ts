export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORT_LEVELS)[number];
export const CHAT_EFFORT = 'chat_effort';
export const effortOf = (text: string | undefined): Effort | undefined => EFFORT_LEVELS.find((level) => level === text);
