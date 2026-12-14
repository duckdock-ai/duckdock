import { integer, text } from 'drizzle-orm/sqlite-core';

export const checkState = {
  checked: integer(),
  ok: integer().notNull().default(0),
  detail: text().notNull().default(''),
};

export const spentTokens = {
  tokens_in: integer().notNull().default(0),
  tokens_out: integer().notNull().default(0),
  cache_read: integer().notNull().default(0),
  cache_write: integer().notNull().default(0),
  cache_write_hour: integer().notNull().default(0),
  weighted: integer().notNull().default(0),
};
