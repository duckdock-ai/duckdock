import { app } from 'electron';
import { DESKTOP_TEXTS, type DesktopText } from './texts.js';

export type { DesktopText } from './texts.js';
export const t = (): DesktopText => (app.getLocale().startsWith('ru') ? DESKTOP_TEXTS.ru : DESKTOP_TEXTS.en);
