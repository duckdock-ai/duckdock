import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214133112_rules_without_template',
  statements: [
    "ALTER TABLE `rules` DROP COLUMN `template`;",
  ],
};
