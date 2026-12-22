import { Database } from 'bun:sqlite';
import { migrate } from '../../src/db/migrate.js';

export function buildTemplate(file: string): void {
  const client = new Database(file, { create: true });
  client.exec('PRAGMA foreign_keys = ON');
  migrate(client, () => undefined);
  client.close();
}
