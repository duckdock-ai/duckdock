import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215065901_connection_admin_key',
  statements: [
    "ALTER TABLE `connections` ADD `admin_secret` text DEFAULT '' NOT NULL;",
  ],
};
