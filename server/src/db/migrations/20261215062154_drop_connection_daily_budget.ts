import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215062154_drop_connection_daily_budget',
  statements: [
    "ALTER TABLE `connections` DROP COLUMN `daily_budget_tokens`;",
  ],
};
