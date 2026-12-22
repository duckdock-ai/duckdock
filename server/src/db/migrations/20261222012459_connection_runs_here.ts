import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261222012459_connection_runs_here',
  statements: [
    "ALTER TABLE `connections` ADD `runs_here` integer DEFAULT 0 NOT NULL;",
  ],
};
