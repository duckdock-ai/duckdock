import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221154147_change',
  statements: [
    "ALTER TABLE `projects` ADD `queue_overlaps` text DEFAULT 'apart' NOT NULL;",
  ],
};
