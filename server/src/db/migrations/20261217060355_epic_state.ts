import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217060355_epic_state',
  statements: [
    "ALTER TABLE `tasks` ADD `epic_state` text;",
  ],
};
