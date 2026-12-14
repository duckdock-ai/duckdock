import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214100549_cache_write_hour',
  statements: [
    "ALTER TABLE `flow_steps` ADD `cache_write_hour` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `runs` ADD `cache_write_hour` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `tasks` ADD `cache_write_hour` integer DEFAULT 0 NOT NULL;",
  ],
};
