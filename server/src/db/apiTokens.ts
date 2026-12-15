import { asc, eq, isNull } from 'drizzle-orm';
import { newId } from './core.js';
import { orm } from './connection.js';
import { apiTokens, type ApiToken } from './schema/index.js';

export type { ApiToken } from './schema/index.js';

export const tokensOf = (personId: string | null): ApiToken[] => orm.select().from(apiTokens).where(personId === null ? isNull(apiTokens.person_id) : eq(apiTokens.person_id, personId)).orderBy(asc(apiTokens.created)).all();
export const tokenByHash = (hash: string): ApiToken | undefined => orm.select().from(apiTokens).where(eq(apiTokens.hash, hash)).get();
export const getToken = (id: string): ApiToken | undefined => orm.select().from(apiTokens).where(eq(apiTokens.id, id)).get();
export function addToken(row: Omit<ApiToken, 'id' | 'last_used'>): ApiToken {
  const saved = orm.insert(apiTokens).values({ ...row, id: newId() }).returning().get();
  if (!saved) throw new Error('token not kept');
  return saved;
}
export const tokenUsed = (id: string, at: number) => { orm.update(apiTokens).set({ last_used: at }).where(eq(apiTokens.id, id)).run(); };
export const deleteToken = (id: string) => { orm.delete(apiTokens).where(eq(apiTokens.id, id)).run(); };
