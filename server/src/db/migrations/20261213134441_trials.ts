import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213134441_trials',
  statements: [
    "CREATE TABLE `flow_trials` (\n\t`id` text PRIMARY KEY,\n\t`flow_id` text NOT NULL,\n\t`project_id` text NOT NULL,\n\t`task_id` text,\n\t`task_title` text DEFAULT '' NOT NULL,\n\t`author` text DEFAULT '' NOT NULL,\n\t`ended_by` text NOT NULL,\n\t`why` text DEFAULT '' NOT NULL,\n\t`graph` text NOT NULL,\n\t`steps` text DEFAULT '[]' NOT NULL,\n\t`started` integer NOT NULL,\n\t`ended` integer NOT NULL\n);",
    "ALTER TABLE `pipelines` ADD `pins` text DEFAULT '{}' NOT NULL;",
    "CREATE INDEX `flow_trials_flow` ON `flow_trials` (`flow_id`,`started`);",
  ],
};
