import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215060012_browser_keys',
  statements: [
    "CREATE TABLE `browser_keys` (\n\t`hash` text PRIMARY KEY,\n\t`created` integer NOT NULL,\n\t`expires` integer NOT NULL\n);",
  ],
};
