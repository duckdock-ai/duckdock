import { integer, text } from 'drizzle-orm/sqlite-core';

export const checkState = {
  checked: integer(),
  ok: integer().notNull().default(0),
  detail: text().notNull().default(''),
};
