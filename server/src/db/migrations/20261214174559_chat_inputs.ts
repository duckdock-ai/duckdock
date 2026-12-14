import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214174559_chat_inputs',
  statements: [
    "CREATE TABLE `chat_inputs` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`conversation_id` text NOT NULL,\n\t`request_id` text NOT NULL,\n\t`sender` text DEFAULT '' NOT NULL,\n\t`digest` text NOT NULL,\n\t`payload` text NOT NULL,\n\t`status` text NOT NULL,\n\t`seq` integer NOT NULL,\n\t`card` integer,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\tCONSTRAINT `fk_chat_inputs_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,\n\tCONSTRAINT `fk_chat_inputs_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE CASCADE\n);",
    "CREATE UNIQUE INDEX `chat_inputs_request` ON `chat_inputs` (`conversation_id`,`sender`,`request_id`);",
    "CREATE INDEX `chat_inputs_queue` ON `chat_inputs` (`project_id`,`status`,`seq`);",
  ],
};
