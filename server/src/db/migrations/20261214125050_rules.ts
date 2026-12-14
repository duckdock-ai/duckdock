import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214125050_rules',
  statements: [
    "CREATE TABLE `rules` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`template` text DEFAULT '' NOT NULL,\n\t`name` text NOT NULL,\n\t`event` text NOT NULL,\n\t`checks` text DEFAULT '[]' NOT NULL,\n\t`combine` text DEFAULT 'all' NOT NULL,\n\t`command` text DEFAULT '' NOT NULL,\n\t`input` text DEFAULT '{}' NOT NULL,\n\t`off` integer DEFAULT 0 NOT NULL,\n\t`turned_on_by` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `fk_rules_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "ALTER TABLE `projects` ADD `risk_paths` text DEFAULT '[]' NOT NULL;",
    "ALTER TABLE `decisions` ADD `would` text DEFAULT '[]' NOT NULL;",
    "CREATE INDEX `rules_project` ON `rules` (`project_id`,`event`);",
  ],
};
