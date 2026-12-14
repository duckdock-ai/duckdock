import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213172240_task_conversation',
  statements: [
    "ALTER TABLE `tasks` ADD `conversation_id` text;",
    "ALTER TABLE `tasks` ADD `follow_up` text DEFAULT '' NOT NULL;",
  ],
};
