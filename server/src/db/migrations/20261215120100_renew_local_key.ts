import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215120100_renew_local_key',
  statements: [
    "INSERT INTO settings (key, value) VALUES ('local_key_renew', 'due') ON CONFLICT(key) DO UPDATE SET value = 'due'",
  ],
};
