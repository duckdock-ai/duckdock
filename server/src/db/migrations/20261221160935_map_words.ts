import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221160935_map_words',
  statements: [
    "ALTER TABLE `map_node` ADD `words` text DEFAULT '' NOT NULL;",
  ],
};
