import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213113036_run_context',
  statements: [
    "ALTER TABLE `runs` ADD `context` text DEFAULT '' NOT NULL;",
  ],
};
