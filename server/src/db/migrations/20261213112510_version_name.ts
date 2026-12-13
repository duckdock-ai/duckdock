import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213112510_version_name',
  statements: [
    "ALTER TABLE `flow_versions` ADD `name` text DEFAULT '' NOT NULL;",
  ],
};
