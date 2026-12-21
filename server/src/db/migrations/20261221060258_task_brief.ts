import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221060258_task_brief',
  statements: [
    "ALTER TABLE `tasks` ADD `brief` text DEFAULT '{}' NOT NULL;",
  ],
};
