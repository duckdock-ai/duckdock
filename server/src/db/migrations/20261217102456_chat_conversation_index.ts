import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217102456_chat_conversation_index',
  statements: [
    "CREATE INDEX `chat_conversation` ON `chat` (`conversation_id`,`id`);",
  ],
};
