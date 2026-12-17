import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217134026_change',
  statements: [
    "ALTER TABLE `projects` ADD `process_source` text DEFAULT '' NOT NULL;",
  ],
};
