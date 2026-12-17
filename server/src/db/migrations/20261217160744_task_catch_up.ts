import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217160744_task_catch_up',
  statements: [
    "ALTER TABLE `tasks` ADD `catch_up` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `tasks` ADD `catch_up_at` integer;",
  ],
};
