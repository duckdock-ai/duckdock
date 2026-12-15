import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215143138_session_connection',
  statements: [
    "ALTER TABLE `conversations` ADD `session_connection` text DEFAULT '' NOT NULL;",
  ],
};
