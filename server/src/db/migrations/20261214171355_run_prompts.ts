import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214171355_run_prompts',
  statements: [
    "CREATE TABLE `prompts` (\n\t`hash` text PRIMARY KEY,\n\t`text` text NOT NULL,\n\t`created` integer NOT NULL\n);",
    "ALTER TABLE `runs` ADD `prompt_hash` text DEFAULT '' NOT NULL;",
  ],
};
