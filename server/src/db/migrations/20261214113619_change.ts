import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214113619_change',
  statements: [
    "CREATE TABLE `here_lines` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`session_id` text NOT NULL,\n\t`ts` integer NOT NULL,\n\t`role` text NOT NULL,\n\t`text` text NOT NULL,\n\t`detail` text DEFAULT '' NOT NULL,\n\tCONSTRAINT `fk_here_lines_session_id_here_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `here_sessions`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `here_sessions` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`folder` text NOT NULL,\n\t`agent_id` text DEFAULT '' NOT NULL,\n\t`runtime` text NOT NULL,\n\t`connection_id` text,\n\t`model` text DEFAULT '' NOT NULL,\n\t`mode` text DEFAULT 'ask' NOT NULL,\n\t`session_id` text,\n\t`title` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\t`tokens_in` integer DEFAULT 0 NOT NULL,\n\t`tokens_out` integer DEFAULT 0 NOT NULL,\n\t`cache_read` integer DEFAULT 0 NOT NULL,\n\t`cache_write` integer DEFAULT 0 NOT NULL,\n\t`cache_write_hour` integer DEFAULT 0 NOT NULL,\n\tCONSTRAINT `fk_here_sessions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `here_lines_session` ON `here_lines` (`session_id`,`id`);",
    "CREATE INDEX `here_sessions_folder` ON `here_sessions` (`folder`,`updated`);",
  ],
};
