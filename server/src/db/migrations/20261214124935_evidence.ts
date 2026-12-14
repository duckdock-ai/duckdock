import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214124935_evidence',
  statements: [
    "CREATE TABLE `evidence` (\n\t`id` text PRIMARY KEY,\n\t`task_id` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`step` text DEFAULT '' NOT NULL,\n\t`source` text NOT NULL,\n\t`head` text DEFAULT '' NOT NULL,\n\t`tree` text DEFAULT '' NOT NULL,\n\t`base` text DEFAULT '' NOT NULL,\n\t`uncommitted` integer DEFAULT 0 NOT NULL,\n\t`status` text NOT NULL,\n\t`data` text DEFAULT '{}' NOT NULL,\n\t`ts` integer NOT NULL,\n\t`stale` integer DEFAULT 0 NOT NULL,\n\tCONSTRAINT `fk_evidence_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `evidence_kinds` (\n\t`id` text PRIMARY KEY,\n\t`key` text NOT NULL,\n\t`name` text DEFAULT '' NOT NULL,\n\t`shipped` text DEFAULT '' NOT NULL,\n\t`applies` text DEFAULT 'always' NOT NULL,\n\t`counts` text DEFAULT '' NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`off` integer DEFAULT 0 NOT NULL,\n\t`created` integer NOT NULL\n);",
    "CREATE INDEX `evidence_task` ON `evidence` (`task_id`,`kind`,`ts`);",
    "CREATE UNIQUE INDEX `evidence_kinds_key` ON `evidence_kinds` (`key`);",
  ],
};
