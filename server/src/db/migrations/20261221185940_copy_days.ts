import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221185940_copy_days',
  statements: [
    "ALTER TABLE `projects` ADD `copy_days` integer DEFAULT 1 NOT NULL;",
    "UPDATE `projects` SET `copy_days` = -1;",
  ],
};
