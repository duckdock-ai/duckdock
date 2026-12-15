import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215054920_connection_budget',
  statements: [
    "ALTER TABLE `connections` ADD `budget` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `connections` ADD `budget_period` text DEFAULT 'none' NOT NULL;",
    "ALTER TABLE `connections` ADD `budget_since` integer;",
  ],
};
