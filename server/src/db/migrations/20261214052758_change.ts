import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214052758_change',
  statements: [
    "ALTER TABLE `projects` ADD `repo_settings` text DEFAULT 'off' NOT NULL;",
  ],
};
