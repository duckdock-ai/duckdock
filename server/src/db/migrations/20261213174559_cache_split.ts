import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213174559_cache_split',
  statements: [
    "ALTER TABLE `flow_steps` ADD `cache_read` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `flow_steps` ADD `cache_write` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `tasks` ADD `cache_read` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `tasks` ADD `cache_write` integer DEFAULT 0 NOT NULL;",
  ],
};
