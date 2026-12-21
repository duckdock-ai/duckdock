import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221051924_unsandboxed_reads',
  statements: [
    "ALTER TABLE `projects` ADD `unsandboxed_reads` text DEFAULT 'off' NOT NULL;",
  ],
};
