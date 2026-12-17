import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217061610_conversation_owner',
  statements: [
    "ALTER TABLE `conversations` ADD `person_id` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `conversations` ADD `shared` integer DEFAULT 0 NOT NULL;",
  ],
};
