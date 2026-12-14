import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214132345_chat_step_outcome',
  statements: [
    "ALTER TABLE `chat` ADD `outcome` text DEFAULT '' NOT NULL;",
    "ALTER TABLE `conversations` ADD `ran_on` text DEFAULT '' NOT NULL;",
  ],
};
