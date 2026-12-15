import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215041550_api_tokens',
  statements: [
    "CREATE TABLE `api_tokens` (\n\t`id` text PRIMARY KEY,\n\t`person_id` text,\n\t`name` text NOT NULL,\n\t`hash` text NOT NULL,\n\t`hint` text NOT NULL,\n\t`created` integer NOT NULL,\n\t`last_used` integer,\n\tCONSTRAINT `fk_api_tokens_person_id_people_id_fk` FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON DELETE CASCADE\n);",
    "CREATE UNIQUE INDEX `api_tokens_hash` ON `api_tokens` (`hash`);",
  ],
};
