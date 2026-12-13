import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213141736_notify_settings',
  statements: [
    "CREATE TABLE `notify_settings` (\n\t`person` text PRIMARY KEY,\n\t`kinds` text DEFAULT '{}' NOT NULL,\n\t`quiet` text DEFAULT '{}' NOT NULL,\n\t`chat` text DEFAULT '{}' NOT NULL,\n\t`digest` text DEFAULT '{}' NOT NULL,\n\t`digest_sent` integer,\n\t`chat_problem` text DEFAULT '' NOT NULL,\n\t`updated` integer NOT NULL\n);",
    "PRAGMA foreign_keys=OFF;",
    "CREATE TABLE `__new_notices` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`project_id` text NOT NULL,\n\t`task_id` text,\n\t`subject` text DEFAULT '' NOT NULL,\n\t`kind` text NOT NULL,\n\t`title` text NOT NULL,\n\t`text` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\t`read` integer,\n\t`closed` integer,\n\t`browser` integer DEFAULT 0 NOT NULL,\n\t`people` text DEFAULT '[]' NOT NULL\n);",
    "INSERT INTO `__new_notices`(`id`, `project_id`, `task_id`, `kind`, `title`, `text`, `created`, `read`, `closed`, `browser`, `people`) SELECT `id`, `project_id`, `task_id`, `kind`, `title`, `text`, `created`, `read`, `closed`, `browser`, `people` FROM `notices`;",
    "DROP TABLE `notices`;",
    "ALTER TABLE `__new_notices` RENAME TO `notices`;",
    "PRAGMA foreign_keys=ON;",
  ],
};
