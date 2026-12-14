import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214183135_drop_memory_chunks',
  statements: [
    "ALTER TABLE `projects` ADD `knowledge_globs` text DEFAULT '[]' NOT NULL;",
    "DROP INDEX `memory_chunks_page`;",
    "DROP INDEX `memory_chunks_project`;",
    "DROP TABLE `memory_chunks`;",
  ],
};
