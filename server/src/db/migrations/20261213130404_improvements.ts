import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213130404_improvements',
  statements: [
    "CREATE TABLE `improvements` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`source` text NOT NULL,\n\t`author` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`title` text NOT NULL,\n\t`why` text DEFAULT '' NOT NULL,\n\t`attempted` text DEFAULT '' NOT NULL,\n\t`evidence` text DEFAULT '[]' NOT NULL,\n\t`change` text DEFAULT '[]' NOT NULL,\n\t`fingerprint` text NOT NULL,\n\t`status` text DEFAULT 'open' NOT NULL,\n\t`eval` text DEFAULT 'none' NOT NULL,\n\t`eval_note` text DEFAULT '' NOT NULL,\n\t`reason` text DEFAULT '' NOT NULL,\n\t`result` text DEFAULT '' NOT NULL,\n\t`decided_by` text,\n\t`decided` integer,\n\t`run_id` text,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `fk_improvements_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `improvements_project` ON `improvements` (`project_id`,`status`);",
    "CREATE INDEX `improvements_fingerprint` ON `improvements` (`project_id`,`fingerprint`);",
  ],
};
