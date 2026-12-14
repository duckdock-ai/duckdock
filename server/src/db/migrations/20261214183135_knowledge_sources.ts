import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214183135_knowledge_sources',
  statements: [
    "CREATE TABLE `knowledge_chunks` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`project_id` text NOT NULL,\n\t`source` text NOT NULL,\n\t`ref` text NOT NULL,\n\t`section` text DEFAULT '' NOT NULL,\n\t`part` integer DEFAULT 0 NOT NULL,\n\t`title` text DEFAULT '' NOT NULL,\n\t`heading` text DEFAULT '' NOT NULL,\n\t`text` text DEFAULT '' NOT NULL,\n\t`pages` text DEFAULT '' NOT NULL,\n\t`changed` integer DEFAULT 0 NOT NULL,\n\t`flag` text DEFAULT '' NOT NULL,\n\t`hash` text NOT NULL,\n\t`model` text DEFAULT '' NOT NULL,\n\t`embedding` blob,\n\t`terms` text DEFAULT '' NOT NULL,\n\t`terms_by` text DEFAULT '' NOT NULL,\n\tCONSTRAINT `fk_knowledge_chunks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `knowledge_items` (\n\t`project_id` text NOT NULL,\n\t`source` text NOT NULL,\n\t`ref` text NOT NULL,\n\t`version` text NOT NULL,\n\t`format` text DEFAULT '' NOT NULL,\n\t`state` text DEFAULT 'indexed' NOT NULL,\n\t`reason` text DEFAULT '' NOT NULL,\n\t`detail` text DEFAULT '' NOT NULL,\n\t`pages` integer DEFAULT 0 NOT NULL,\n\t`chars` integer DEFAULT 0 NOT NULL,\n\t`indexed` integer NOT NULL,\n\tCONSTRAINT `knowledge_items_pk` PRIMARY KEY(`project_id`, `source`, `ref`),\n\tCONSTRAINT `fk_knowledge_items_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `knowledge_chunks_ref` ON `knowledge_chunks` (`source`,`ref`);",
    "CREATE INDEX `knowledge_chunks_project` ON `knowledge_chunks` (`project_id`);",
  ],
};
