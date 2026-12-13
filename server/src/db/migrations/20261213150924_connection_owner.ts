import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213150924_connection_owner',
  statements: [
    "ALTER TABLE `service_connections` ADD `person_id` text DEFAULT '' NOT NULL;",
  ],
};
