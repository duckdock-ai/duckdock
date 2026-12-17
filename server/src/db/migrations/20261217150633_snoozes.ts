import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217150633_snoozes',
  statements: [
    "CREATE TABLE `snoozes` (\n\t`person_id` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`item` text NOT NULL,\n\t`project_id` text DEFAULT '' NOT NULL,\n\t`until` integer NOT NULL,\n\t`created` integer NOT NULL,\n\tCONSTRAINT `snoozes_pk` PRIMARY KEY(`person_id`, `kind`, `item`)\n);",
  ],
};
