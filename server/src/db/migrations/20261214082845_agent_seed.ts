import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214082845_agent_seed',
  statements: [
    "ALTER TABLE `agents` ADD `seed` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `agents` ADD `seed_hash` text DEFAULT '' NOT NULL;",
  ],
};
