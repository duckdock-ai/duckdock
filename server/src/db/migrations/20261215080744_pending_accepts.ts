import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215080744_pending_accepts',
  statements: [
    "CREATE TABLE `pending_accepts` (\n\t`task_id` text PRIMARY KEY,\n\t`input` text NOT NULL,\n\t`actor` text NOT NULL,\n\t`due` integer NOT NULL,\n\t`ts` integer NOT NULL,\n\tCONSTRAINT `fk_pending_accepts_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `pending_accepts_due` ON `pending_accepts` (`due`);",
  ],
};
