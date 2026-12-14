import { languageOfLocale, messagesIn, type Language } from '../../../server/src/platform/i18n.js';

let chosen: Language = languageOfLocale(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '');
export const useLanguage = (next: string) => { if (next === 'ru' || next === 'en') chosen = next; };
export const language = (): Language => chosen;
export const w = () => messagesIn(chosen).cli;
