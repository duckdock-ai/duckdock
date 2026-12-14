import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214144213_run_token',
  statements: [
    "ALTER TABLE `flow_steps` ADD `interrupted` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `tasks` ADD `run_token` text DEFAULT '' NOT NULL;",
  ],
};
