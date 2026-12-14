import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214125029_decisions',
  statements: [
    "CREATE TABLE `decisions` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`task_id` text NOT NULL,\n\t`task_title` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`decider_kind` text NOT NULL,\n\t`decider` text NOT NULL,\n\t`rule_id` text,\n\t`why` text DEFAULT '' NOT NULL,\n\t`evidence` text DEFAULT '[]' NOT NULL,\n\t`gate` text DEFAULT '{}' NOT NULL,\n\t`page_id` text,\n\t`ts` integer NOT NULL,\n\tCONSTRAINT `fk_decisions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "ALTER TABLE `projects` ADD `gate` text DEFAULT '{}' NOT NULL;",
    "CREATE INDEX `decisions_project` ON `decisions` (`project_id`,`ts`);",
    "CREATE INDEX `decisions_task` ON `decisions` (`task_id`,`ts`);",
  ],
};
