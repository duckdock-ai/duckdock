import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214155328_fork_lanes',
  statements: [
    "ALTER TABLE `tasks` ADD `lane` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `flow_steps` DROP COLUMN `part_of`;",
  ],
};
