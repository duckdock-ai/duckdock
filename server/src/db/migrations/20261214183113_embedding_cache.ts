import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214183113_embedding_cache',
  statements: [
    "CREATE TABLE `embedding_cache` (\n\t`embedder` text NOT NULL,\n\t`hash` text NOT NULL,\n\t`vector` blob NOT NULL,\n\t`used` integer NOT NULL,\n\tCONSTRAINT `embedding_cache_pk` PRIMARY KEY(`embedder`, `hash`)\n);",
    "CREATE INDEX `embedding_cache_used` ON `embedding_cache` (`used`);",
  ],
};
