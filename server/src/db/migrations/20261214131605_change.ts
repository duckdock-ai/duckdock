import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214131605_change',
  statements: [
    "ALTER TABLE `tasks` ADD `origin` text DEFAULT '' NOT NULL;",
  ],
};
