import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215065309_browser_key_ids',
  statements: [
    "ALTER TABLE `browser_keys` ADD `id` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `browser_keys` ADD `last_used` integer DEFAULT 0 NOT NULL;",
  ],
};
