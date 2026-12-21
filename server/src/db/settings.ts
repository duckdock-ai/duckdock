import { eq, sql } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { settings } from './schema/index.js';
import { outsideRecording } from '../platform/command.js';


export const getSetting = (key: string): string | undefined => orm.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
export function setSetting(key: string, value: string) {
  orm.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}
export const forgetSetting = (key: string) => { orm.delete(settings).where(eq(settings.key, key)).run(); };
const bookkept: string[] = [];
export const keepsForItself = (prefix: string): void => { bookkept.push(prefix); };
export const isBookkeeping = (key: string): boolean => bookkept.some((prefix) => key.startsWith(prefix));
export const setBookkeeping = (key: string, value: string): void => outsideRecording(() => setSetting(key, value));
export const forgetBookkeeping = (key: string): void => outsideRecording(() => forgetSetting(key));
const startingWith = (prefix: string) => sql`substr(${settings.key}, 1, ${prefix.length}) = ${prefix}`;
export const settingKeysStartingWith = (prefix: string): string[] => orm.select({ key: settings.key }).from(settings).where(startingWith(prefix)).all().map((row) => row.key);
export const forgetSettingsStartingWith = (prefix: string) => { orm.delete(settings).where(startingWith(prefix)).run(); };
