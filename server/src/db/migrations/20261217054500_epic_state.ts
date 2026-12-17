import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217054500_epic_state',
  statements: [
    "ALTER TABLE `tasks` ADD `epic_state` text;",
  ],
};
