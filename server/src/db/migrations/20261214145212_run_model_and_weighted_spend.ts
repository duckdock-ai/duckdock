import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214145212_run_model_and_weighted_spend',
  statements: [
    "ALTER TABLE `flow_steps` ADD `weighted` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `projects` ADD `weekly_budget_tokens` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `runs` ADD `model` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `runs` ADD `weighted` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `runs` ADD `details` text DEFAULT '{}' NOT NULL;",
    "ALTER TABLE `tasks` ADD `weighted` integer DEFAULT 0 NOT NULL;",
    "ALTER TABLE `here_sessions` ADD `weighted` integer DEFAULT 0 NOT NULL;",
  ],
};
