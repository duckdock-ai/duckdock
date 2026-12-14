import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214151831_pull_watches',
  statements: [
    "CREATE TABLE `pull_watches` (\n\t`task_id` text PRIMARY KEY,\n\t`pull_id` text NOT NULL,\n\t`started` integer NOT NULL,\n\t`until` integer NOT NULL,\n\t`ended` integer,\n\t`ended_why` text DEFAULT '' NOT NULL,\n\t`stop` integer DEFAULT 0 NOT NULL,\n\t`checks_etag` text DEFAULT '' NOT NULL,\n\t`checks_sha` text DEFAULT '' NOT NULL,\n\t`base_etag` text DEFAULT '' NOT NULL,\n\t`allow_sha` text DEFAULT '' NOT NULL,\n\t`problems` text DEFAULT '[]' NOT NULL,\n\t`pending` text DEFAULT '[]' NOT NULL,\n\t`reacted` text DEFAULT '[]' NOT NULL,\n\tCONSTRAINT `fk_pull_watches_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_pull_watches_pull_id_pull_requests_id_fk` FOREIGN KEY (`pull_id`) REFERENCES `pull_requests`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `review_kinds` (\n\t`project_id` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`pull_id` text NOT NULL,\n\t`sample` text DEFAULT '' NOT NULL,\n\t`ts` integer NOT NULL,\n\tCONSTRAINT `review_kinds_pk` PRIMARY KEY(`project_id`, `kind`, `pull_id`),\n\tCONSTRAINT `fk_review_kinds_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_review_kinds_pull_id_pull_requests_id_fk` FOREIGN KEY (`pull_id`) REFERENCES `pull_requests`(`id`) ON DELETE CASCADE\n);",
    "ALTER TABLE `pull_requests` ADD `mergeable` text DEFAULT '' NOT NULL;",
    "CREATE INDEX `pull_watches_pull` ON `pull_watches` (`pull_id`);",
  ],
};
