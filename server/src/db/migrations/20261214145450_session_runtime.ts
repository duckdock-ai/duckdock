import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214145450_session_runtime',
  statements: [
    "ALTER TABLE `conversations` ADD `session_runtime` text DEFAULT '' NOT NULL;",
    "UPDATE `conversations` SET `session_runtime` = 'claude-code' WHERE `session_id` IS NOT NULL;",
  ],
};
