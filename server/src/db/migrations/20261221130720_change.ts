import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221130720_change',
  statements: [
    "ALTER TABLE `connections` ADD `properties` text DEFAULT '{}' NOT NULL;",
  ],
};
