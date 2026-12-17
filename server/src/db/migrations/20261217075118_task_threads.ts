import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217075118_task_threads',
  statements: [
    "ALTER TABLE `conversations` ADD `task_id` text;",
    "CREATE INDEX `conversations_task` ON `conversations` (`task_id`,`person_id`);",
  ],
};
