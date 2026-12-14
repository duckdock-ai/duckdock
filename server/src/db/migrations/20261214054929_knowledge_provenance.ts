import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214054929_knowledge_provenance',
  statements: [
    "ALTER TABLE `memory_versions` ADD `origin` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `memory_versions` ADD `conversation_id` text;",
    "ALTER TABLE `memory_versions` ADD `message_id` integer;",
    "ALTER TABLE `memory_versions` ADD `confirmed` integer DEFAULT 0 NOT NULL;",
    "CREATE INDEX `memory_versions_conversation` ON `memory_versions` (`conversation_id`,`ts`);",
  ],
};
