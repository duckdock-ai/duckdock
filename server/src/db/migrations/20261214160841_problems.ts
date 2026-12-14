import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214160841_problems',
  statements: [
    "CREATE TABLE `problems` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`task_id` text,\n\t`place` text NOT NULL,\n\t`what` text NOT NULL,\n\t`seen` text DEFAULT '' NOT NULL,\n\t`agent` text DEFAULT '' NOT NULL,\n\t`run_id` text,\n\t`created` integer NOT NULL,\n\t`resolved` integer,\n\t`resolved_by` text,\n\tCONSTRAINT `fk_problems_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_problems_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `problems_project` ON `problems` (`project_id`,`resolved`);",
  ],
};
