import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221150617_map',
  statements: [
    "CREATE TABLE `map_change` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`project_id` text NOT NULL,\n\t`head` text NOT NULL,\n\t`file` text NOT NULL,\n\t`node_id` text NOT NULL,\n\t`change` text NOT NULL,\n\t`area` text NOT NULL,\n\t`at` integer NOT NULL,\n\tCONSTRAINT `fk_map_change_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `map_edge` (\n\t`project_id` text NOT NULL,\n\t`from_id` text NOT NULL,\n\t`to_id` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`conf` text NOT NULL,\n\t`count` integer DEFAULT 1 NOT NULL,\n\t`file` text NOT NULL,\n\tCONSTRAINT `map_edge_pk` PRIMARY KEY(`project_id`, `from_id`, `to_id`, `kind`),\n\tCONSTRAINT `fk_map_edge_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `map_file` (\n\t`project_id` text NOT NULL,\n\t`path` text NOT NULL,\n\t`blob` text NOT NULL,\n\t`print` text DEFAULT '' NOT NULL,\n\t`lang` text DEFAULT '' NOT NULL,\n\t`tier` text NOT NULL,\n\t`area` text NOT NULL,\n\tCONSTRAINT `map_file_pk` PRIMARY KEY(`project_id`, `path`),\n\tCONSTRAINT `fk_map_file_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `map_node` (\n\t`project_id` text NOT NULL,\n\t`id` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`sub` text DEFAULT '' NOT NULL,\n\t`name` text NOT NULL,\n\t`file` text NOT NULL,\n\t`line` integer NOT NULL,\n\t`end` integer NOT NULL,\n\t`head` text NOT NULL,\n\t`entry` integer DEFAULT false NOT NULL,\n\t`area` text NOT NULL,\n\t`starts` text DEFAULT '' NOT NULL,\n\t`hash` text DEFAULT '' NOT NULL,\n\tCONSTRAINT `map_node_pk` PRIMARY KEY(`project_id`, `id`),\n\tCONSTRAINT `fk_map_node_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `map_state` (\n\t`project_id` text PRIMARY KEY,\n\t`head` text DEFAULT '' NOT NULL,\n\t`built_at` integer DEFAULT 0 NOT NULL,\n\t`status` text DEFAULT 'empty' NOT NULL,\n\t`pass` text DEFAULT '' NOT NULL,\n\t`reason` text DEFAULT '' NOT NULL,\n\t`stage` text DEFAULT '' NOT NULL,\n\t`done` integer DEFAULT 0 NOT NULL,\n\t`of` integer DEFAULT 0 NOT NULL,\n\t`took_ms` integer DEFAULT 0 NOT NULL,\n\t`last_error` text DEFAULT '' NOT NULL,\n\t`files` integer DEFAULT 0 NOT NULL,\n\t`unread` text DEFAULT '[]' NOT NULL,\n\t`missing` text DEFAULT '[]' NOT NULL,\n\t`schema_version` integer DEFAULT 0 NOT NULL,\n\t`grammar` text DEFAULT '' NOT NULL,\n\tCONSTRAINT `fk_map_state_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `map_change_head` ON `map_change` (`project_id`,`head`);",
    "CREATE INDEX `map_edge_to` ON `map_edge` (`project_id`,`to_id`);",
    "CREATE INDEX `map_edge_file` ON `map_edge` (`project_id`,`file`);",
    "CREATE INDEX `map_node_file` ON `map_node` (`project_id`,`file`);",
  ],
};
