import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214135959_permissions',
  statements: [
    "CREATE TABLE `asks` (\n\t`id` text PRIMARY KEY,\n\t`kind` text NOT NULL,\n\t`asker` text NOT NULL,\n\t`subject` text NOT NULL,\n\t`tool` text DEFAULT '' NOT NULL,\n\t`input` text DEFAULT '{}' NOT NULL,\n\t`patterns` text DEFAULT '[]' NOT NULL,\n\t`options` text DEFAULT '[]' NOT NULL,\n\t`risk` text DEFAULT '' NOT NULL,\n\t`why` text DEFAULT '' NOT NULL,\n\t`place` text DEFAULT '' NOT NULL,\n\t`project_id` text NOT NULL,\n\t`task_id` text,\n\t`run_id` text,\n\t`session_id` text,\n\t`conversation_id` text,\n\t`agent` text DEFAULT '' NOT NULL,\n\t`person` text,\n\t`status` text DEFAULT 'open' NOT NULL,\n\t`choice` text,\n\t`note` text DEFAULT '' NOT NULL,\n\t`answered_by` text DEFAULT '' NOT NULL,\n\t`answered_at` integer,\n\t`rule_id` text,\n\t`asked_at` integer NOT NULL,\n\tCONSTRAINT `fk_asks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `permission_rules` (\n\t`id` text PRIMARY KEY,\n\t`kind` text NOT NULL,\n\t`pattern` text NOT NULL,\n\t`match` text DEFAULT '' NOT NULL,\n\t`effect` text NOT NULL,\n\t`place` text DEFAULT 'any' NOT NULL,\n\t`scope` text NOT NULL,\n\t`scope_id` text DEFAULT '' NOT NULL,\n\t`origin` text NOT NULL,\n\t`template` text DEFAULT '' NOT NULL,\n\t`category` text DEFAULT '' NOT NULL,\n\t`risk` text DEFAULT '' NOT NULL,\n\t`remember` integer DEFAULT 1 NOT NULL,\n\t`once` integer DEFAULT 0 NOT NULL,\n\t`note` text DEFAULT '' NOT NULL,\n\t`by` text DEFAULT '' NOT NULL,\n\t`ask_id` text,\n\t`at` integer NOT NULL,\n\t`last_used` integer,\n\t`revoked_at` integer,\n\t`revoked_by` text DEFAULT '' NOT NULL\n);",
    "ALTER TABLE `projects` ADD `permission_template` text DEFAULT '' NOT NULL;",
    "CREATE INDEX `asks_status` ON `asks` (`status`,`asked_at`);",
    "CREATE INDEX `asks_task` ON `asks` (`task_id`);",
    "CREATE INDEX `asks_session` ON `asks` (`session_id`);",
    "CREATE INDEX `permission_rules_scope` ON `permission_rules` (`scope`,`scope_id`);",
  ],
};
