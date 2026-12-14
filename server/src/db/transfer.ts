import { afterwards } from '../platform/bus.js';
import { getTableColumns, inArray } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { createInsertSchema } from 'drizzle-orm/zod';
import './core.js';
import { orm } from './connection.js';
import { chat, conversations, events, memory, memoryVersions, runs, tasks } from './schema/index.js';

const TRANSFER = { memory, memory_versions: memoryVersions, tasks, events, runs, chat, conversations } as const;
export type TransferTable = keyof typeof TRANSFER;
type Row = Record<string, unknown>;
const isTable = (table: string): table is TransferTable => table in TRANSFER;
const columnOf = (table: TransferTable, column: string): SQLiteColumn | undefined => Object.entries(getTableColumns(TRANSFER[table])).find(([name]) => name === column)?.[1];

export const transferRows = {
  memory: createInsertSchema(memory), memory_versions: createInsertSchema(memoryVersions), tasks: createInsertSchema(tasks), events: createInsertSchema(events),
  runs: createInsertSchema(runs), chat: createInsertSchema(chat), conversations: createInsertSchema(conversations),
} as const;

export function readRows(table: TransferTable, column: string, values: string[]): Row[] {
  const by = isTable(table) ? columnOf(table, column) : undefined;
  if (!by || !values.length) return [];
  return orm.select().from(TRANSFER[table]).where(inArray(by, values)).all();
}
export function writeRows(table: TransferTable, rows: Row[]) {
  if (!isTable(table) || !rows.length) return;
  const known = new Set(Object.keys(getTableColumns(TRANSFER[table])));
  const kept = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => known.has(key))));
  for (const row of kept) orm.insert(TRANSFER[table]).values(row).run();
}
export const transaction = (work: () => void): void => { afterwards(() => orm.transaction(() => { work(); })); };

export { backupDatabase } from './backup.js';
