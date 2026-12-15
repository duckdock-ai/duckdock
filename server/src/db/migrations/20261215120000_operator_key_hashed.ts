import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215120000_operator_key_hashed',
  statements: [
    "DELETE FROM settings WHERE key = 'operator_key'",
  ],
};
