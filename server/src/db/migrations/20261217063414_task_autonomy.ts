import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217063414_task_autonomy',
  statements: [
    "ALTER TABLE `tasks` ADD `autonomy` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `tasks` ADD `autonomy_by` text DEFAULT '' NOT NULL;",
  ],
};
