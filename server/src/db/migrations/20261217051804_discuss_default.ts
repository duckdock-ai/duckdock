import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217051804_discuss_default',
  statements: [
    "PRAGMA foreign_keys=OFF;",
    "CREATE TABLE `__new_conversations` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`title` text DEFAULT '' NOT NULL,\n\t`session_id` text,\n\t`session_runtime` text DEFAULT '' NOT NULL,\n\t`session_connection` text DEFAULT '' NOT NULL,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\t`archived` integer DEFAULT 0 NOT NULL,\n\t`mode` text DEFAULT 'read' NOT NULL,\n\t`remembered` integer DEFAULT 0 NOT NULL,\n\t`rewound` integer DEFAULT 0 NOT NULL,\n\t`resume_at` text,\n\t`context` text DEFAULT '' NOT NULL,\n\t`ran_on` text DEFAULT '' NOT NULL,\n\tCONSTRAINT `fk_conversations_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "INSERT INTO `__new_conversations`(`id`, `project_id`, `title`, `session_id`, `session_runtime`, `session_connection`, `created`, `updated`, `archived`, `mode`, `remembered`, `rewound`, `resume_at`, `context`, `ran_on`) SELECT `id`, `project_id`, `title`, `session_id`, `session_runtime`, `session_connection`, `created`, `updated`, `archived`, `mode`, `remembered`, `rewound`, `resume_at`, `context`, `ran_on` FROM `conversations`;",
    "DROP TABLE `conversations`;",
    "ALTER TABLE `__new_conversations` RENAME TO `conversations`;",
    "PRAGMA foreign_keys=ON;",
  ],
};
