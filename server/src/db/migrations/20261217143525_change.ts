import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217143525_change',
  statements: [
    "ALTER TABLE `projects` ADD `process_pipelines` text DEFAULT '[]' NOT NULL;",
  ],
};
