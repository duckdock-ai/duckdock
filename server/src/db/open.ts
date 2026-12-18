import { backupDatabase } from './backup.js';
import { openConnection } from './connection.js';
import { migrate } from './migrate.js';
import { startRecording } from './changes.js';

const onOpen: (() => void)[] = [];
export const whenOpened = (start: () => void): void => { onOpen.push(start); };

export function openDatabase(): void {
  const client = openConnection();
  client.exec('PRAGMA journal_mode = WAL');
  client.exec('PRAGMA synchronous = NORMAL');
  client.exec('PRAGMA busy_timeout = 5000');
  client.exec('PRAGMA foreign_keys = ON');
  migrate(client, backupDatabase);
  startRecording(client);
  for (const start of onOpen) start();
}
