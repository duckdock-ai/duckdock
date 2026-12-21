import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221192353_map_lesson',
  statements: [
    "CREATE TABLE `map_lesson` (\n\t`project_id` text NOT NULL,\n\t`file` text NOT NULL,\n\t`blob` text NOT NULL,\n\t`overview` text NOT NULL,\n\t`sections` text DEFAULT '[]' NOT NULL,\n\t`model` text DEFAULT '' NOT NULL,\n\t`written_at` integer NOT NULL,\n\tCONSTRAINT `map_lesson_pk` PRIMARY KEY(`project_id`, `file`),\n\tCONSTRAINT `fk_map_lesson_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
  ],
};
