import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221151510_change',
  statements: [
    "ALTER TABLE `tasks` ADD `touched` text DEFAULT '{}' NOT NULL;",
  ],
};
