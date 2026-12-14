import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214135917_rule_sets',
  statements: [
    "CREATE TABLE `decision_holds` (\n\t`id` text PRIMARY KEY,\n\t`task_id` text NOT NULL,\n\t`stage_id` text NOT NULL,\n\t`rule_id` text,\n\t`by` text NOT NULL,\n\t`why` text DEFAULT '' NOT NULL,\n\t`event` text DEFAULT '{}' NOT NULL,\n\t`ts` integer NOT NULL,\n\tCONSTRAINT `fk_decision_holds_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `rule_sets` (\n\t`id` text PRIMARY KEY,\n\t`shipped` text DEFAULT '' NOT NULL,\n\t`name` text DEFAULT '' NOT NULL,\n\t`about` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL\n);",
    "PRAGMA foreign_keys=OFF;",
    "CREATE TABLE `__new_evidence_kinds` (\n\t`id` text PRIMARY KEY,\n\t`key` text NOT NULL,\n\t`name` text DEFAULT '' NOT NULL,\n\t`shipped` text DEFAULT '' NOT NULL,\n\t`applies` text DEFAULT '[]' NOT NULL,\n\t`applies_combine` text DEFAULT 'all' NOT NULL,\n\t`shows` text DEFAULT '' NOT NULL,\n\t`counts` text DEFAULT '' NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`off` integer DEFAULT 0 NOT NULL,\n\t`created` integer NOT NULL\n);",
    "INSERT INTO `__new_evidence_kinds`(`id`, `key`, `name`, `shipped`, `applies`, `counts`, `position`, `off`, `created`) SELECT `id`, `key`, `name`, `shipped`, `applies`, `counts`, `position`, `off`, `created` FROM `evidence_kinds`;",
    "DROP TABLE `evidence_kinds`;",
    "ALTER TABLE `__new_evidence_kinds` RENAME TO `evidence_kinds`;",
    "PRAGMA foreign_keys=ON;",
    "PRAGMA foreign_keys=OFF;",
    "CREATE TABLE `__new_rules` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text,\n\t`set_id` text,\n\t`template` text DEFAULT '' NOT NULL,\n\t`from_set` text DEFAULT '' NOT NULL,\n\t`shipped` text DEFAULT '' NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`name` text DEFAULT '' NOT NULL,\n\t`event` text NOT NULL,\n\t`checks` text DEFAULT '[]' NOT NULL,\n\t`combine` text DEFAULT 'all' NOT NULL,\n\t`command` text DEFAULT '' NOT NULL,\n\t`input` text DEFAULT '{}' NOT NULL,\n\t`decides` integer DEFAULT 0 NOT NULL,\n\t`off` integer DEFAULT 0 NOT NULL,\n\t`turned_on_by` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `fk_rules_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_rules_set_id_rule_sets_id_fk` FOREIGN KEY (`set_id`) REFERENCES `rule_sets`(`id`) ON DELETE CASCADE\n);",
    "INSERT INTO `__new_rules`(`id`, `project_id`, `template`, `name`, `event`, `checks`, `combine`, `command`, `input`, `off`, `turned_on_by`, `created`) SELECT `id`, `project_id`, `template`, `name`, `event`, `checks`, `combine`, `command`, `input`, `off`, `turned_on_by`, `created` FROM `rules`;",
    "DROP TABLE `rules`;",
    "ALTER TABLE `__new_rules` RENAME TO `rules`;",
    "PRAGMA foreign_keys=ON;",
    "CREATE UNIQUE INDEX `evidence_kinds_key` ON `evidence_kinds` (`key`);",
    "CREATE INDEX `rules_project` ON `rules` (`project_id`,`event`);",
    "CREATE INDEX `rules_set` ON `rules` (`set_id`);",
    "CREATE INDEX `decision_holds_task` ON `decision_holds` (`task_id`);",
  ],
};
