import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221083001_change',
  statements: [
    "ALTER TABLE `changes` ADD `action` text;",
  ],
};
