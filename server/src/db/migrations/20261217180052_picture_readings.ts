import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261217180052_picture_readings',
  statements: [
    "CREATE TABLE `picture_readings` (\n\t`hash` text NOT NULL,\n\t`read` text NOT NULL,\n\t`model` text DEFAULT '' NOT NULL,\n\t`text` text DEFAULT '' NOT NULL,\n\t`at` integer NOT NULL,\n\tCONSTRAINT `picture_readings_pk` PRIMARY KEY(`hash`, `read`)\n);",
    "ALTER TABLE `knowledge_items` ADD `report` text DEFAULT '' NOT NULL;",
  ],
};
