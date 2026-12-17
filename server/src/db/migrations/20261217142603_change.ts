import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217142603_change',
  statements: [
    "CREATE TABLE `eval_runs` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`improvement_id` text,\n\t`arms` text DEFAULT '[]' NOT NULL,\n\t`case_ids` text DEFAULT '[]' NOT NULL,\n\t`connection_id` text,\n\t`model` text DEFAULT '' NOT NULL,\n\t`estimate` integer DEFAULT 0 NOT NULL,\n\t`budget` integer DEFAULT 0 NOT NULL,\n\t`spent` integer DEFAULT 0 NOT NULL,\n\t`budget_hit` integer DEFAULT 0 NOT NULL,\n\t`state` text DEFAULT 'running' NOT NULL,\n\t`note` text DEFAULT '' NOT NULL,\n\t`started_by` text DEFAULT '' NOT NULL,\n\t`started` integer NOT NULL,\n\t`ended` integer,\n\tCONSTRAINT `fk_eval_runs_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `eval_trials` (\n\t`run_id` text NOT NULL,\n\t`case_id` text NOT NULL,\n\t`arm` text NOT NULL,\n\t`rep` integer NOT NULL,\n\t`score` real NOT NULL,\n\t`outcome` text NOT NULL,\n\t`weighted` integer DEFAULT 0 NOT NULL,\n\t`wall_s` real DEFAULT 0 NOT NULL,\n\t`error` text DEFAULT '' NOT NULL,\n\t`notes` text DEFAULT '[]' NOT NULL,\n\t`record` text NOT NULL,\n\tCONSTRAINT `eval_trials_pk` PRIMARY KEY(`run_id`, `case_id`, `arm`, `rep`),\n\tCONSTRAINT `fk_eval_trials_run_id_eval_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `eval_runs`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `eval_runs_project` ON `eval_runs` (`project_id`,`started`);",
  ],
};
