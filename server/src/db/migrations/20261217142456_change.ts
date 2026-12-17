import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217142456_change',
  statements: [
    "CREATE TABLE `eval_cases` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`task_id` text,\n\t`title` text NOT NULL,\n\t`request` text NOT NULL,\n\t`start_commit` text NOT NULL,\n\t`started_at` integer NOT NULL,\n\t`reference` text DEFAULT '' NOT NULL,\n\t`checks` text DEFAULT '[]' NOT NULL,\n\t`rubric` text DEFAULT '[]' NOT NULL,\n\t`pipeline_id` text,\n\t`agent_id` text,\n\t`tokens_in` integer DEFAULT 0 NOT NULL,\n\t`tokens_out` integer DEFAULT 0 NOT NULL,\n\t`cache_read` integer DEFAULT 0 NOT NULL,\n\t`cache_write` integer DEFAULT 0 NOT NULL,\n\t`cache_write_hour` integer DEFAULT 0 NOT NULL,\n\t`weighted` integer DEFAULT 0 NOT NULL,\n\t`state` text DEFAULT 'checking' NOT NULL,\n\t`check_note` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\tCONSTRAINT `fk_eval_cases_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_eval_cases_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL\n);",
    "CREATE INDEX `eval_cases_project` ON `eval_cases` (`project_id`,`created`);",
  ],
};
