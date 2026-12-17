import { DESKTOP_TEXTS, type DesktopText } from './texts.js';

export type { DesktopText } from './texts.js';
export const t = (): DesktopText => DESKTOP_TEXTS.en;
