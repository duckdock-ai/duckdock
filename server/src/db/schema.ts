import { backupDatabase } from './backup.js';
import { db } from './connection.js';
import { migrate } from './migrate.js';

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = NORMAL');
db.exec('PRAGMA busy_timeout = 5000');
db.exec('PRAGMA foreign_keys = ON');
migrate(db, backupDatabase);
