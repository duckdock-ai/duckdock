import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217140142_lead_goals',
  statements: [
    "CREATE TABLE `lead_goals` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`conversation_id` text NOT NULL,\n\t`person_id` text DEFAULT '' NOT NULL,\n\t`text` text NOT NULL,\n\t`epic_id` text,\n\t`until` integer,\n\t`budget` real DEFAULT 0 NOT NULL,\n\t`status` text NOT NULL,\n\t`started` integer NOT NULL,\n\t`ended` integer,\n\t`ended_by` text DEFAULT '' NOT NULL,\n\t`woke` integer,\n\tCONSTRAINT `fk_lead_goals_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_lead_goals_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `lead_goals_project` ON `lead_goals` (`project_id`,`status`);",
  ],
};
