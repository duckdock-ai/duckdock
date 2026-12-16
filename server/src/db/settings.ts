import { eq, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { LANGUAGES, type Language, languageOfLocale, setLanguage } from '../platform/i18n.js';
import './core.js';
import { orm } from './connection.js';
import { agents, settings } from './schema/index.js';

const LANGUAGE_BEFORE_CHOICE: Language = 'ru';
const LANGUAGE_KEY = 'language';
const LANGUAGE_CHOSEN_KEY = 'language_chosen';
const CHOSEN = 'on';

export const getSetting = (key: string): string | undefined => orm.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
export function setSetting(key: string, value: string) {
  orm.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}
export const forgetSetting = (key: string) => { orm.delete(settings).where(eq(settings.key, key)).run(); };
const startingWith = (prefix: string) => sql`substr(${settings.key}, 1, ${prefix.length}) = ${prefix}`;
export const settingKeysStartingWith = (prefix: string): string[] => orm.select({ key: settings.key }).from(settings).where(startingWith(prefix)).all().map((row) => row.key);
export const forgetSettingsStartingWith = (prefix: string) => { orm.delete(settings).where(startingWith(prefix)).run(); };
const usedBefore = () => orm.select({ id: agents.id }).from(agents).limit(1).get() !== undefined;
const isLanguage = (value: string | undefined): value is Language => !!value && LANGUAGES.some((one) => one === value);
function firstLanguage(): Language {
  const language = usedBefore() ? LANGUAGE_BEFORE_CHOICE : languageOfLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  setSetting(LANGUAGE_KEY, language);
  return language;
}
export function loadLanguage(): void {
  const stored = getSetting(LANGUAGE_KEY);
  setLanguage(isLanguage(stored) ? stored : firstLanguage());
}
export const languageChosen = (): boolean => getSetting(LANGUAGE_CHOSEN_KEY) === CHOSEN;
export function keepLanguage(language: Language) {
  setSetting(LANGUAGE_KEY, language);
  setLanguage(language);
  announce({ type: 'state' });
}
export function saveLanguage(language: Language) {
  setSetting(LANGUAGE_CHOSEN_KEY, CHOSEN);
  keepLanguage(language);
}
