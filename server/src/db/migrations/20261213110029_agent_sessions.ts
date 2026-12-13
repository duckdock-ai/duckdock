import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213110029_agent_sessions',
  statements: [
    "CREATE TABLE `agent_session_entries` (\n\t`session_id` text NOT NULL,\n\t`seq` integer NOT NULL,\n\t`kind` text NOT NULL,\n\t`body` text NOT NULL,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `agent_session_entries_pk` PRIMARY KEY(`session_id`, `seq`),\n\tCONSTRAINT `fk_agent_session_entries_session_id_agent_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `agent_sessions`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `agent_sessions` (\n\t`id` text PRIMARY KEY,\n\t`task_id` text,\n\t`system` text NOT NULL,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `fk_agent_sessions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
  ],
};
