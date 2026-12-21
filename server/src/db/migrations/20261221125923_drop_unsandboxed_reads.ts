import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221125923_drop_unsandboxed_reads',
  statements: [
    "ALTER TABLE `projects` DROP COLUMN `unsandboxed_reads`;",
  ],
};
