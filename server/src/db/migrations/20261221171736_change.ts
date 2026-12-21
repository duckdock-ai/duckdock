import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221171736_change',
  statements: [
    "ALTER TABLE `projects` ADD `copy_days` integer DEFAULT 1 NOT NULL;",
    "UPDATE `projects` SET `copy_days` = -1;",
  ],
};
