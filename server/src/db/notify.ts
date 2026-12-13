import { eq } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { notifySettings, type NotifySettingsRow } from './schema/index.js';

export type { NotifySettingsRow } from './schema/index.js';
type Saved = Partial<Pick<NotifySettingsRow, 'kinds' | 'quiet' | 'chat' | 'digest' | 'digest_sent' | 'chat_problem'>>;

export const notifyStore = {
  of: (person: string): NotifySettingsRow | undefined => orm.select().from(notifySettings).where(eq(notifySettings.person, person)).get(),
  all: (): NotifySettingsRow[] => orm.select().from(notifySettings).all(),
  save(person: string, saved: Saved): NotifySettingsRow {
    const updated = Date.now();
    return orm.insert(notifySettings).values({ person, ...saved, updated }).onConflictDoUpdate({ target: notifySettings.person, set: { ...saved, updated } }).returning().get();
  },
};
