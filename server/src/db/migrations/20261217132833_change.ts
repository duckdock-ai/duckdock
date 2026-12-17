import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217132833_change',
  statements: [
    "ALTER TABLE `tasks` ADD `start_commit` text DEFAULT '' NOT NULL;",
  ],
};
