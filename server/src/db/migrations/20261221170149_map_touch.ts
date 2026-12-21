import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221170149_map_touch',
  statements: [
    "CREATE TABLE `map_touch` (\n\t`project_id` text NOT NULL,\n\t`task_id` text NOT NULL,\n\t`node_id` text NOT NULL,\n\tCONSTRAINT `map_touch_pk` PRIMARY KEY(`task_id`, `node_id`),\n\tCONSTRAINT `fk_map_touch_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `map_touch_project` ON `map_touch` (`project_id`);",
  ],
};
