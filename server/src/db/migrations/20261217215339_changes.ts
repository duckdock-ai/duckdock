import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217215339_changes',
  statements: [
    "CREATE TABLE `changes` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`created` integer NOT NULL,\n\t`command` text NOT NULL,\n\t`effect` text NOT NULL,\n\t`kind` text DEFAULT 'do' NOT NULL,\n\t`by` text NOT NULL,\n\t`by_name` text NOT NULL,\n\t`rows` text NOT NULL,\n\t`trash` integer DEFAULT 0 NOT NULL,\n\t`reverts` integer,\n\t`reverted_by` integer\n);",
    "CREATE INDEX `changes_by` ON `changes` (`by`,`id`);",
    "CREATE INDEX `changes_created` ON `changes` (`created`);",
    "CREATE INDEX `changes_trash` ON `changes` (`trash`);",
  ],
};
