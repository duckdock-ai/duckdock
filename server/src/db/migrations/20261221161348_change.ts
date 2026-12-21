import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221161348_change',
  statements: [
    "ALTER TABLE `projects` ADD `queue_overlaps` text DEFAULT 'apart' NOT NULL;",
    "ALTER TABLE `tasks` ADD `waits_on` text DEFAULT '' NOT NULL;",
  ],
};
