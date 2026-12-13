export const THEMES = ['system', 'dark', 'light'] as const;
export type ThemeChoice = (typeof THEMES)[number];
export const THEME_SETTING = 'theme';
export const DEFAULT_THEME: ThemeChoice = 'system';
