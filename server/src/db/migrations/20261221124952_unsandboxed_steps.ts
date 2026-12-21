import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221124952_unsandboxed_steps',
  statements: [
    "ALTER TABLE `projects` ADD `unsandboxed` text DEFAULT 'off' NOT NULL;",
  ],
};
