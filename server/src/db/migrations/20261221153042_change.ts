import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221153042_change',
  statements: [
    "ALTER TABLE `tasks` ADD `touched` text DEFAULT '{}' NOT NULL;",
  ],
};
