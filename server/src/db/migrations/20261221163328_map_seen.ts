import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221163328_map_seen',
  statements: [
    "CREATE TABLE `map_seen` (\n\t`project_id` text NOT NULL,\n\t`person` text NOT NULL,\n\t`head` text NOT NULL,\n\t`at` integer NOT NULL,\n\tCONSTRAINT `map_seen_pk` PRIMARY KEY(`project_id`, `person`),\n\tCONSTRAINT `fk_map_seen_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "ALTER TABLE `map_state` ADD `first_head` text DEFAULT '' NOT NULL;",
  ],
};
