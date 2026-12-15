import { backupDatabase } from './backup.js';
import { openConnection } from './connection.js';
import { migrate } from './migrate.js';

export function openStorage(): void {
  const client = openConnection();
  client.exec('PRAGMA journal_mode = WAL');
  client.exec('PRAGMA synchronous = NORMAL');
  client.exec('PRAGMA busy_timeout = 5000');
  client.exec('PRAGMA foreign_keys = ON');
  migrate(client, backupDatabase);
}
