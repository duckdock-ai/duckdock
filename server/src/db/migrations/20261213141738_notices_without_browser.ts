import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213141738_notices_without_browser',
  statements: [
    "ALTER TABLE `notices` DROP COLUMN `browser`;",
  ],
};
