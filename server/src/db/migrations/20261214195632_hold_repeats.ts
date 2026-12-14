import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214195632_hold_repeats',
  statements: [
    "ALTER TABLE `tasks` ADD `hold_reason` text;",
    "ALTER TABLE `tasks` ADD `hold_repeats` integer DEFAULT 0 NOT NULL;",
  ],
};
